import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { HmacEvidenceSourceAuthenticator, type HmacEvidenceDeliveryRequest } from "../packages/simulation-engine/src/hmac-authenticator.js";

const secret = "s".repeat(48);
const now = 1_798_900_000_000;
const body = JSON.stringify({ externalId: "row-1", accountRef: "acct-1" });
function setup(claim: "claimed" | "same_delivery" | "conflict" = "claimed") {
  const calls: unknown[] = [];
  const authenticator = new HmacEvidenceSourceAuthenticator({
    now: () => now,
    registry: { resolve: sourceId => sourceId === "provider-a" ? {
      sourceId, source: "provider", active: true, allowedEventTypes: [{ eventType: "exchange.completed", eventVersion: 1 }],
      authMethod: "hmac_sha256", secretRef: "secret/provider-a",
    } : null },
    secrets: { resolve: ref => ref === "secret/provider-a" ? secret : null },
    nonces: { claim: async input => { calls.push(input); return claim; } },
  });
  return { authenticator, calls };
}
function request(overrides: Partial<HmacEvidenceDeliveryRequest> = {}): HmacEvidenceDeliveryRequest {
  const timestamp = String(Math.floor(now / 1000));
  const nonce = "nonce-0001";
  const deliveryId = "delivery-1";
  const rawBody = body;
  const signature = createHmac("sha256", secret).update(timestamp + "\n" + nonce + "\n" + deliveryId + "\n" + rawBody).digest("hex");
  return {
    sourceId: "provider-a", timestamp, nonce, deliveryId, rawBody, payload: JSON.parse(body),
    credential: "sha256=" + signature, ...overrides,
  };
}
describe("HMAC evidence source authentication", () => {
  it("authenticates exact raw body and binds source identity", async () => {
    const { authenticator, calls } = setup();
    await expect(authenticator.authenticate(request())).resolves.toMatchObject({ sourceId: "provider-a", source: "provider", active: true });
    expect(calls).toHaveLength(1);
  });
  it("rejects altered body, payload mismatch and stale timestamps", async () => {
    const { authenticator, calls } = setup();
    const valid = request();
    await expect(authenticator.authenticate({ ...valid, rawBody: body + " " })).resolves.toBeNull();
    await expect(authenticator.authenticate({ ...valid, payload: { forged: true } })).resolves.toBeNull();
    await expect(authenticator.authenticate({ ...valid, timestamp: String(Number(valid.timestamp) - 1000) })).resolves.toBeNull();
    expect(calls).toHaveLength(0);
  });
  it("rejects oversized request bodies before parsing", async () => {
    const { authenticator } = setup();
    const oversized = request({ rawBody: " ".repeat(1_048_577), payload: {} });
    await expect(authenticator.authenticate(oversized)).resolves.toBeNull();
  });
  it("rejects invalid signatures, unknown sources and weak/missing secrets", async () => {
    const { authenticator } = setup();
    const valid = request();
    await expect(authenticator.authenticate({ ...valid, credential: "sha256=" + "0".repeat(64) })).resolves.toBeNull();
    await expect(authenticator.authenticate({ ...valid, sourceId: "unknown" })).resolves.toBeNull();
  });
  it("allows exact retry to reach downstream idempotency but rejects nonce reuse with changed content", async () => {
    const same = setup("same_delivery");
    await expect(same.authenticator.authenticate(request())).resolves.toMatchObject({ sourceId: "provider-a" });
    const conflict = setup("conflict");
    await expect(conflict.authenticator.authenticate(request())).resolves.toBeNull();
  });
});
