import { describe, expect, it, vi } from "vitest";
import worker, {
  applyMarketplaceRateLimits,
  type RateLimitBinding,
  type ReferralExchangeWorkerEnv,
} from "./index.js";
import type { MarketplaceAuthenticator } from "../../simulation-engine/src/marketplace-authenticator.js";

const identity = {
  authProvider: "neon-managed-better-auth:testissuer",
  subjectId: "verified-subject-123",
  handle: "trusted_handle",
  displayName: "Verified Profile",
};

function limiter(success = true): RateLimitBinding {
  return { limit: vi.fn().mockResolvedValue({ success }) };
}

function rateLimitEnv(): ReferralExchangeWorkerEnv {
  return {
    REFERRAL_EXCHANGE_IP_LIMITER: limiter(),
    REFERRAL_EXCHANGE_IP_MUTATION_LIMITER: limiter(),
    REFERRAL_EXCHANGE_ACCOUNT_LIMITER: limiter(),
    REFERRAL_EXCHANGE_ACCOUNT_MUTATION_LIMITER: limiter(),
    NEON_AUTH_BASE_URL: "https://auth.example.test",
    NEON_AUTH_JWKS_URL: "https://auth.example.test/.well-known/jwks.json",
    MARKETPLACE_PLATFORM_SOURCE_ID: "market-platform-test",
    REFERRAL_EXCHANGE_DB: {
      connectionString: "postgres://test:test@127.0.0.1:5432/referral_exchange_test",
    },
  };
}

function request(method = "GET", authorization?: string): Request {
  return new Request("https://marketplace.test/v1/offers", {
    method,
    headers: {
      "cf-connecting-ip": "203.0.113.10",
      ...(authorization ? { authorization } : {}),
    },
  });
}

describe("Referral Exchange Cloudflare Worker", () => {
  it("exposes a non-database health endpoint without requiring rate-limit bindings", async () => {
    const response = await worker.fetch(
      new Request("https://referral-exchange-api-test.example/healthz"),
      { WORKER_SERVICE_NAME: "referral-exchange-sandbox-api" } as never,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: "ok",
      service: "referral-exchange-sandbox-api",
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("x-frame-options")).toBe("DENY");
    expect(response.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(response.headers.get("strict-transport-security")).toContain("max-age=31536000");
  });

  it("fails closed when the isolated database binding is missing", async () => {
    const env = rateLimitEnv();
    delete (env as Partial<ReferralExchangeWorkerEnv>).REFERRAL_EXCHANGE_DB;
    const response = await worker.fetch(
      new Request("https://referral-exchange-api-test.example/v1/offers"),
      env,
    );
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: "Marketplace service is temporarily unavailable",
    });
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("x-frame-options")).toBe("DENY");
  });

  it("rejects unauthenticated marketplace commands before database queries", async () => {
    const env = rateLimitEnv();
    const response = await worker.fetch(
      new Request("https://referral-exchange-api-test.example/v1/offers", {
        method: "POST",
        headers: {
          "cf-connecting-ip": "203.0.113.10",
          "content-type": "application/json",
          "idempotency-key": "worker-test-0001",
        },
        body: JSON.stringify({
          programId: "44444444-4444-4444-8444-444444444444",
          title: "Unauthenticated offer",
        }),
      }),
      env,
    );
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Bearer authentication is required" });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("rejects unauthenticated private exchange history", async () => {
    const env = rateLimitEnv();
    const response = await worker.fetch(
      new Request("https://referral-exchange-api-test.example/v1/me/exchanges", {
        headers: { "cf-connecting-ip": "203.0.113.10" },
      }),
      env,
    );
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Bearer authentication is required" });
  });

  it("does not enable HSTS includeSubDomains on the shared workers.dev hostname", async () => {
    const response = await worker.fetch(
      new Request("https://referral-exchange-api-test.example/healthz"),
      {} as never,
    );
    expect(response.headers.get("strict-transport-security")).toBe("max-age=31536000");
  });

  it("adds security headers to rejected-origin and rejected-preflight responses", async () => {
    const rejectedOrigin = await worker.fetch(
      new Request("https://referral-exchange-api-test.example/healthz", {
        headers: { origin: "https://attacker.example" },
      }),
      {} as never,
    );
    expect(rejectedOrigin.status).toBe(403);
    expect(rejectedOrigin.headers.get("x-content-type-options")).toBe("nosniff");
    expect(rejectedOrigin.headers.get("content-security-policy")).toContain("default-src 'none'");

    const rejectedPreflight = await worker.fetch(
      new Request("https://referral-exchange-api-test.example/v1/offers", {
        method: "OPTIONS",
        headers: {
          origin: "https://nocturneons.github.io",
          "access-control-request-headers": "authorization, x-unapproved-header",
        },
      }),
      {} as never,
    );
    expect(rejectedPreflight.status).toBe(403);
    expect(rejectedPreflight.headers.get("x-content-type-options")).toBe("nosniff");
  });
});

describe("Cloudflare Marketplace rate limits", () => {
  it("applies the IP bucket to anonymous reads without invoking authentication", async () => {
    const env = rateLimitEnv();
    const authenticator: MarketplaceAuthenticator = {
      verifyAuthorizationHeader: vi.fn(),
    };
    const response = await applyMarketplaceRateLimits(request(), env, authenticator);
    expect(response).toBeUndefined();
    expect(env.REFERRAL_EXCHANGE_IP_LIMITER.limit).toHaveBeenCalledOnce();
    expect(env.REFERRAL_EXCHANGE_IP_MUTATION_LIMITER.limit).not.toHaveBeenCalled();
    expect(authenticator.verifyAuthorizationHeader).not.toHaveBeenCalled();
  });

  it("applies both IP and verified-account buckets to authenticated mutations", async () => {
    const env = rateLimitEnv();
    const authenticator: MarketplaceAuthenticator = {
      verifyAuthorizationHeader: vi.fn().mockResolvedValue(identity),
    };
    const response = await applyMarketplaceRateLimits(request("POST", "Bearer signed-token"), env, authenticator);
    expect(response).toBeUndefined();
    expect(env.REFERRAL_EXCHANGE_IP_LIMITER.limit).toHaveBeenCalledOnce();
    expect(env.REFERRAL_EXCHANGE_IP_MUTATION_LIMITER.limit).toHaveBeenCalledOnce();
    expect(env.REFERRAL_EXCHANGE_ACCOUNT_LIMITER.limit).toHaveBeenCalledOnce();
    expect(env.REFERRAL_EXCHANGE_ACCOUNT_MUTATION_LIMITER.limit).toHaveBeenCalledOnce();
    expect(authenticator.verifyAuthorizationHeader).toHaveBeenCalledWith("Bearer signed-token");
    const keys = [
      (env.REFERRAL_EXCHANGE_IP_LIMITER.limit as ReturnType<typeof vi.fn>).mock.calls[0][0].key,
      (env.REFERRAL_EXCHANGE_ACCOUNT_LIMITER.limit as ReturnType<typeof vi.fn>).mock.calls[0][0].key,
    ];
    expect(keys[0]).toMatch(/^[a-f0-9]{64}$/);
    expect(keys[1]).toMatch(/^[a-f0-9]{64}$/);
    expect(keys[0]).not.toContain("203.0.113.10");
    expect(keys[1]).not.toContain(identity.subjectId);
  });

  it("returns 429 before database access when the IP request bucket is exhausted", async () => {
    const env = rateLimitEnv();
    env.REFERRAL_EXCHANGE_IP_LIMITER = limiter(false);
    const authenticator: MarketplaceAuthenticator = {
      verifyAuthorizationHeader: vi.fn(),
    };
    const response = await applyMarketplaceRateLimits(request("POST"), env, authenticator);
    expect(response?.status).toBe(429);
    expect(response?.headers.get("retry-after")).toBe("60");
    expect(await response?.json()).toEqual({
      error: "Too many requests. Please try again shortly.",
    });
    expect(authenticator.verifyAuthorizationHeader).not.toHaveBeenCalled();
    expect(env.REFERRAL_EXCHANGE_IP_MUTATION_LIMITER.limit).not.toHaveBeenCalled();
  });

  it("returns 429 when the account mutation bucket is exhausted", async () => {
    const env = rateLimitEnv();
    env.REFERRAL_EXCHANGE_ACCOUNT_MUTATION_LIMITER = limiter(false);
    const authenticator: MarketplaceAuthenticator = {
      verifyAuthorizationHeader: vi.fn().mockResolvedValue(identity),
    };
    const response = await applyMarketplaceRateLimits(request("PATCH", "Bearer signed-token"), env, authenticator);
    expect(response?.status).toBe(429);
    expect(env.REFERRAL_EXCHANGE_ACCOUNT_MUTATION_LIMITER.limit).toHaveBeenCalledOnce();
  });

  it("does not use an invalid token as an account rate-limit key", async () => {
    const env = rateLimitEnv();
    const authenticator: MarketplaceAuthenticator = {
      verifyAuthorizationHeader: vi.fn().mockRejectedValue(new Error("invalid token")),
    };
    const response = await applyMarketplaceRateLimits(request("POST", "Bearer invalid-token"), env, authenticator);
    expect(response).toBeUndefined();
    expect(env.REFERRAL_EXCHANGE_IP_MUTATION_LIMITER.limit).toHaveBeenCalledOnce();
    expect(env.REFERRAL_EXCHANGE_ACCOUNT_LIMITER.limit).not.toHaveBeenCalled();
  });
});
