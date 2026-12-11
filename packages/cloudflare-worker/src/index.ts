import { Pool } from "pg";
import type { MarketplaceAuthenticator } from "../../simulation-engine/src/marketplace-authenticator.js";
import type { PgClient, PgPool } from "../../simulation-engine/src/postgres-event-store.js";
import { createMarketplaceApiHandler } from "../../simulation-engine/src/marketplace-http-api.js";
import { createNeonBetterAuthAuthenticator } from "../../simulation-engine/src/neon-better-authenticator.js";
import { PostgresMarketplaceService } from "../../simulation-engine/src/postgres-marketplace-service.js";

interface HyperdriveBinding {
  connectionString: string;
}

export interface ReferralExchangeWorkerEnv {
  REFERRAL_EXCHANGE_DB: HyperdriveBinding;
  NEON_AUTH_BASE_URL: string;
  NEON_AUTH_JWKS_URL: string;
  MARKETPLACE_PLATFORM_SOURCE_ID: string;
}

function required(value: string | undefined, name: string): string {
  if (!value?.trim()) throw new Error(`Missing required Worker setting: ${name}`);
  return value.trim();
}

/**
 * A request-scoped pg Pool. Hyperdrive owns the upstream connection pool;
 * this small client pool exists only for the lifetime of one HTTP request.
 */
function createRequestPool(connectionString: string): { pool: PgPool; close: () => Promise<void> } {
  const driverPool = new Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 1_000,
    allowExitOnIdle: true,
  });

  const pool: PgPool = {
    async connect(): Promise<PgClient> {
      const client = await driverPool.connect();
      return {
        async query<Row = Record<string, unknown>>(sql: string, values?: unknown[]) {
          const result = await client.query(sql, values as (string | number | boolean | Buffer | Date | null)[] | undefined);
          return { rows: result.rows as Row[], rowCount: result.rowCount };
        },
        release() {
          client.release();
        },
      };
    },
  };
  return { pool, close: () => driverPool.end() };
}

function createAuthenticator(env: ReferralExchangeWorkerEnv): MarketplaceAuthenticator {
  const baseUrl = required(env.NEON_AUTH_BASE_URL, "NEON_AUTH_BASE_URL");
  const issuer = new URL(baseUrl).origin;
  return createNeonBetterAuthAuthenticator({
    jwksUrl: required(env.NEON_AUTH_JWKS_URL, "NEON_AUTH_JWKS_URL"),
    issuer,
    audience: issuer,
  });
}

export default {
  async fetch(request: Request, env: ReferralExchangeWorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/healthz") {
      return Response.json({ status: "ok", service: "referral-exchange-api-test" }, {
        headers: { "cache-control": "no-store" },
      });
    }

    let requestPool: ReturnType<typeof createRequestPool> | undefined;
    try {
      const connectionString = required(env.REFERRAL_EXCHANGE_DB?.connectionString, "REFERRAL_EXCHANGE_DB");
      const platformSourceId = required(env.MARKETPLACE_PLATFORM_SOURCE_ID, "MARKETPLACE_PLATFORM_SOURCE_ID");
      requestPool = createRequestPool(connectionString);
      const service = new PostgresMarketplaceService({
        pool: requestPool.pool,
        platformSourceId,
      });
      const handler = createMarketplaceApiHandler({
        service,
        authenticator: createAuthenticator(env),
      });
      return await handler(request);
    } catch {
      // Do not log request data, credentials, JWTs, ciphertext or SQL errors.
      return Response.json({ error: "Marketplace service is temporarily unavailable" }, {
        status: 503,
        headers: { "cache-control": "no-store" },
      });
    } finally {
      if (requestPool) {
        try {
          await requestPool.close();
        } catch {
          // The response must not expose driver or connection details.
        }
      }
    }
  },
};
