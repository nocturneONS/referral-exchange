import { Pool } from "pg";
import type { MarketplaceAuthenticator, VerifiedMarketplaceIdentity } from "../../simulation-engine/src/marketplace-authenticator.js";
import type { PgClient, PgPool } from "../../simulation-engine/src/postgres-event-store.js";
import { createMarketplaceApiHandler } from "../../simulation-engine/src/marketplace-http-api.js";
import { handlePublicReferralDirectory } from "../../simulation-engine/src/public-referral-directory-api.js";
import { createNeonBetterAuthAuthenticator } from "../../simulation-engine/src/neon-better-authenticator.js";
import { PostgresMarketplaceService } from "../../simulation-engine/src/postgres-marketplace-service.js";
import { PostgresProviderCatalogService } from "../../simulation-engine/src/postgres-provider-catalog-service.js";
import { decryptReferralSecrets, encryptReferralSecrets } from "./referral-encryption.js";

interface HyperdriveBinding {
  connectionString: string;
}

export interface RateLimitBinding {
  limit(input: { key: string }): Promise<{ success: boolean }>;
}

export interface ReferralExchangeWorkerEnv {
  REFERRAL_EXCHANGE_DB: HyperdriveBinding;
  NEON_AUTH_BASE_URL: string;
  NEON_AUTH_JWKS_URL: string;
  MARKETPLACE_PLATFORM_SOURCE_ID: string;
  REFERRAL_EXCHANGE_IP_LIMITER: RateLimitBinding;
  REFERRAL_EXCHANGE_IP_MUTATION_LIMITER: RateLimitBinding;
  REFERRAL_EXCHANGE_ACCOUNT_LIMITER: RateLimitBinding;
  REFERRAL_EXCHANGE_ACCOUNT_MUTATION_LIMITER: RateLimitBinding;
  REFERRAL_EXCHANGE_ENCRYPTION_KEY?: CryptoKey;
  /** Optional HMAC pepper; raw IP addresses are never persisted. */
  ABUSE_SIGNAL_HMAC_SECRET?: string;
  WORKER_SERVICE_NAME?: string;
}

const ALLOWED_BROWSER_ORIGIN = "https://nocturneons.github.io";
const ALLOWED_CORS_METHODS = "GET, POST, PATCH, OPTIONS";
const ALLOWED_CORS_HEADERS = new Set(["authorization", "content-type", "idempotency-key"]);
const MUTATING_METHODS = new Set(["POST", "PATCH", "PUT", "DELETE"]);

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  headers.set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  headers.set("Strict-Transport-Security", "max-age=31536000");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function withCors(response: Response, origin: string | null): Response {
  if (origin !== ALLOWED_BROWSER_ORIGIN) return withSecurityHeaders(response);
  const headers = new Headers(withSecurityHeaders(response).headers);
  headers.set("Access-Control-Allow-Origin", ALLOWED_BROWSER_ORIGIN);
  headers.set("Access-Control-Allow-Methods", ALLOWED_CORS_METHODS);
  headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type, Idempotency-Key");
  headers.set("Access-Control-Max-Age", "86400");
  headers.set("Vary", "Origin");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function createPreflightResponse(request: Request): Response {
  const origin = request.headers.get("origin");
  if (origin !== ALLOWED_BROWSER_ORIGIN) {
    return withSecurityHeaders(Response.json({ error: "Origin not allowed" }, { status: 403 }));
  }

  const requestedHeaders = (request.headers.get("access-control-request-headers") ?? "")
    .split(",")
    .map((header) => header.trim().toLowerCase())
    .filter(Boolean);
  if (requestedHeaders.some((header) => !ALLOWED_CORS_HEADERS.has(header))) {
    return withSecurityHeaders(Response.json({ error: "CORS request headers not allowed" }, { status: 403 }));
  }

  return withSecurityHeaders(new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": ALLOWED_BROWSER_ORIGIN,
      "Access-Control-Allow-Methods": ALLOWED_CORS_METHODS,
      "Access-Control-Allow-Headers": "Authorization, Content-Type, Idempotency-Key",
      "Access-Control-Max-Age": "86400",
      "Vary": "Origin",
      "Cache-Control": "no-store",
    },
  }));
}

async function fingerprintIp(ipAddress: string, secret: string): Promise<Buffer> {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(ipAddress));
  return Buffer.from(new Uint8Array(digest));
}

async function rateLimitKey(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function rateLimitedResponse(): Response {
  return Response.json(
    { error: "Too many requests. Please try again shortly." },
    { status: 429, headers: { "cache-control": "no-store", "retry-after": "60" } },
  );
}

/**
 * Apply a coarse edge limit before opening a database connection, then a
 * verified-account limit for authenticated callers. Cloudflare's built-in
 * counters are approximate and local to each Cloudflare location; they are
 * an abuse-control layer, not a strict global quota or authorization control.
 */
export async function applyMarketplaceRateLimits(
  request: Request,
  env: ReferralExchangeWorkerEnv,
  authenticator: MarketplaceAuthenticator,
): Promise<Response | undefined> {
  const ipAddress = request.headers.get("cf-connecting-ip")?.trim() || "unavailable";
  const ipKey = await rateLimitKey(`ip:${ipAddress}`);
  const ipResult = await env.REFERRAL_EXCHANGE_IP_LIMITER.limit({ key: ipKey });
  if (!ipResult.success) return rateLimitedResponse();

  const isMutation = MUTATING_METHODS.has(request.method.toUpperCase());
  if (isMutation) {
    const mutationResult = await env.REFERRAL_EXCHANGE_IP_MUTATION_LIMITER.limit({ key: ipKey });
    if (!mutationResult.success) return rateLimitedResponse();
  }

  const authorization = request.headers.get("authorization");
  if (!authorization) return undefined;

  // Verify the identity before using it as a rate-limit key. Invalid tokens
  // are still constrained by the IP bucket and are rejected by the API handler.
  let identity: VerifiedMarketplaceIdentity;
  try {
    identity = await authenticator.verifyAuthorizationHeader(authorization);
  } catch {
    return undefined;
  }

  const accountKey = await rateLimitKey(
    `account:${identity.authProvider}:${identity.subjectId}`,
  );
  const accountResult = await env.REFERRAL_EXCHANGE_ACCOUNT_LIMITER.limit({ key: accountKey });
  if (!accountResult.success) return rateLimitedResponse();

  if (isMutation) {
    const accountMutationResult = await env.REFERRAL_EXCHANGE_ACCOUNT_MUTATION_LIMITER.limit({
      key: accountKey,
    });
    if (!accountMutationResult.success) return rateLimitedResponse();
  }

  return undefined;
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
  });
}

export default {
  async fetch(request: Request, env: ReferralExchangeWorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    const origin = request.headers.get("origin");
    if (origin && origin !== ALLOWED_BROWSER_ORIGIN) {
      return withSecurityHeaders(Response.json({ error: "Origin not allowed" }, { status: 403, headers: { "cache-control": "no-store" } }));
    }
    if (request.method === "OPTIONS") {
      return createPreflightResponse(request);
    }
    if (request.method === "GET" && url.pathname === "/healthz") {
      return withSecurityHeaders(Response.json({ status: "ok", service: env.WORKER_SERVICE_NAME?.trim() || "referral-exchange-api" }, {
        headers: { "cache-control": "no-store" },
      }));
    }

    let requestPool: ReturnType<typeof createRequestPool> | undefined;
    try {
      const authenticator = createAuthenticator(env);
      const rateLimitResponse = await applyMarketplaceRateLimits(request, env, authenticator);
      if (rateLimitResponse) return withCors(rateLimitResponse, origin);

      const connectionString = required(env.REFERRAL_EXCHANGE_DB?.connectionString, "REFERRAL_EXCHANGE_DB");
      const platformSourceId = required(env.MARKETPLACE_PLATFORM_SOURCE_ID, "MARKETPLACE_PLATFORM_SOURCE_ID");
      requestPool = createRequestPool(connectionString);
      const service = new PostgresMarketplaceService({
        pool: requestPool.pool,
        platformSourceId,
      });
      const directoryResponse = await handlePublicReferralDirectory(request, {
        db: {
          async query<Row = Record<string, unknown>>(sql: string, values?: unknown[]) {
            const client = await requestPool!.pool.connect();
            try { return await client.query<Row>(sql, values); }
            finally { client.release(); }
          },
        },
        authenticator,
        marketplace: service,
        encryptReferral: (input) => {
          if (!env.REFERRAL_EXCHANGE_ENCRYPTION_KEY) throw new Error("Encryption key binding is unavailable");
          return encryptReferralSecrets(env.REFERRAL_EXCHANGE_ENCRYPTION_KEY, input);
        },
        decryptReferral: (input) => {
          if (!env.REFERRAL_EXCHANGE_ENCRYPTION_KEY) throw new Error("Encryption key binding is unavailable");
          return decryptReferralSecrets(env.REFERRAL_EXCHANGE_ENCRYPTION_KEY, input);
        },
      });
      if (directoryResponse) return withCors(directoryResponse, origin);
      const handler = createMarketplaceApiHandler({
        service,
        providerCatalog: new PostgresProviderCatalogService(requestPool.pool),
        authenticator,
        encryptReferral: (input) => {
          if (!env.REFERRAL_EXCHANGE_ENCRYPTION_KEY) throw new Error("Encryption key binding is unavailable");
          return encryptReferralSecrets(env.REFERRAL_EXCHANGE_ENCRYPTION_KEY, input);
        },
        observeAccountAccess: async ({ accountId, ipAddress }) => {
          const secret = env.ABUSE_SIGNAL_HMAC_SECRET;
          if (!secret || !ipAddress || ipAddress.length > 64 || /[\\s,]/.test(ipAddress)) return;
          const ipFingerprint = await fingerprintIp(ipAddress, secret);
          await service.recordAccountIpObservation({ accountId, ipFingerprint });
        },
        decryptReferral: (input) => {
          if (!env.REFERRAL_EXCHANGE_ENCRYPTION_KEY) throw new Error("Encryption key binding is unavailable");
          return decryptReferralSecrets(env.REFERRAL_EXCHANGE_ENCRYPTION_KEY, input);
        },
      });
      return withCors(await handler(request), origin);
    } catch (error) {
      const runtimeError = error && typeof error === "object"
        ? error as { name?: unknown; code?: unknown; cause?: { code?: unknown } }
        : {};
      // Log only a safe error class and infrastructure code. Never log request
      // headers, JWTs, SQL text, connection strings, user data or raw messages.
      console.error("marketplace_worker_runtime_error", {
        errorName: typeof runtimeError.name === "string" ? runtimeError.name : "Error",
        errorCode: typeof runtimeError.code === "string" ? runtimeError.code : undefined,
        causeCode: typeof runtimeError.cause?.code === "string" ? runtimeError.cause.code : undefined,
      });
      return withCors(Response.json({ error: "Marketplace service is temporarily unavailable" }, {
        status: 503,
        headers: { "cache-control": "no-store" },
      }), request.headers.get("origin"));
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
