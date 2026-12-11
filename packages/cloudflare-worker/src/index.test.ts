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
  });
});
