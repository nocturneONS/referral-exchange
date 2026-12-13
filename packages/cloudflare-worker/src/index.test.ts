import { describe, expect, it } from "vitest";
import worker from "./index.js";

describe("Referral Exchange Cloudflare Worker", () => {
  it("exposes a non-database health endpoint", async () => {
    const response = await worker.fetch(
      new Request("https://referral-exchange-api-test.example/healthz"),
      {} as never,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: "ok",
      service: "referral-exchange-api-test",
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("x-frame-options")).toBe("DENY");
    expect(response.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(response.headers.get("strict-transport-security")).toContain("max-age=31536000");
  });

  it("fails closed when the isolated database binding is missing", async () => {
    const response = await worker.fetch(
      new Request("https://referral-exchange-api-test.example/v1/offers"),
      {} as never,
    );
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: "Marketplace service is temporarily unavailable",
    });
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("x-frame-options")).toBe("DENY");
  });

  it("rejects unauthenticated marketplace commands before touching PostgreSQL", async () => {
    const response = await worker.fetch(
      new Request("https://referral-exchange-api-test.example/v1/offers", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": "worker-test-0001",
        },
        body: JSON.stringify({
          programId: "44444444-4444-4444-8444-444444444444",
          title: "Unauthenticated offer",
        }),
      }),
      {
        REFERRAL_EXCHANGE_DB: {
          connectionString: "postgres://test:test@127.0.0.1:5432/referral_exchange_test",
        },
        NEON_AUTH_BASE_URL: "https://auth.example.test",
        NEON_AUTH_JWKS_URL: "https://auth.example.test/.well-known/jwks.json",
        MARKETPLACE_PLATFORM_SOURCE_ID: "market-platform-test",
      },
    );
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Bearer authentication is required" });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("rejects unauthenticated private exchange history without opening a database session", async () => {
    const response = await worker.fetch(
      new Request("https://referral-exchange-api-test.example/v1/me/exchanges"),
      {
        REFERRAL_EXCHANGE_DB: {
          connectionString: "postgres://test:test@127.0.0.1:5432/referral_exchange_test",
        },
        NEON_AUTH_BASE_URL: "https://auth.example.test",
        NEON_AUTH_JWKS_URL: "https://auth.example.test/.well-known/jwks.json",
        MARKETPLACE_PLATFORM_SOURCE_ID: "market-platform-test",
      },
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
