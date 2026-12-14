import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { EventRegistry } from "../packages/simulation-engine/src/event-registry.js";
import { HmacEvidenceSourceAuthenticator } from "../packages/simulation-engine/src/hmac-authenticator.js";
import { createProviderCallbackHandler } from "../packages/simulation-engine/src/provider-callback-http-api.js";
import type { AsyncEvidenceIngestionDependencies } from "../packages/simulation-engine/src/evidence-ingestion.js";

const secret = "provider-secret-".padEnd(48, "x");
const timestamp = "1798900000";
const payload = { externalId: "provider-row-1", accountRef: "external-account-1", occurredAt: "2026-12-10T10:00:00.000Z" };
const rawBody = JSON.stringify(payload);

function setup(maxBodyBytes?: number) {
  let nonceClaims = 0;
  const nonceRecords = new Map<string, { deliveryId: string; fingerprint: string }>();
  let eventId = 0;
  const registry = new EventRegistry({ idFactory: () => "provider-event-" + (++eventId) });
  const authenticator = new HmacEvidenceSourceAuthenticator({
    now: () => Number(timestamp) * 1000,
    registry: { resolve: sourceId => sourceId === "provider-a" ? {
      sourceId, source: "provider", active: true,
      allowedEventTypes: [{ eventType: "exchange.completed", eventVersion: 1 }],
      authMethod: "hmac_sha256", secretRef: "secret/provider-a",
    } : null },
    secrets: { resolve: ref => ref === "secret/provider-a" ? secret : null },
    nonces: { claim: async input => {
      nonceClaims++;
      const key = input.sourceId + ":" + input.nonce;
      const previous = nonceRecords.get(key);
      if (previous) return previous.deliveryId === input.deliveryId && previous.fingerprint === input.requestFingerprint
        ? "same_delivery" : "conflict";
      nonceRecords.set(key, { deliveryId: input.deliveryId, fingerprint: input.requestFingerprint });
      return "claimed";
    } },
  });
  const ingestion: AsyncEvidenceIngestionDependencies = {
    registry: { ingest: async input => registry.ingest(input) },
    authenticator,
    normalizerFor: () => ({ normalize: value => {
      const row = value as typeof payload;
      return {
        sourceRecordId: row.externalId, eventType: "exchange.completed", eventVersion: 1,
        occurredAt: row.occurredAt, subjectReference: row.accountRef,
        canonicalEvidence: { provider: "provider-a" },
      };
    } }),
    subjectResolver: { resolve: (_sourceId, reference) => reference === "external-account-1" ? "account-1" : null },
  };
  return { handler: createProviderCallbackHandler({ ingestion, maxBodyBytes }), registry, getNonceClaims: () => nonceClaims };
}

function request(body = rawBody, nonce = "nonce-0001", deliveryId = "delivery-0001", signedBody = body) {
  const signature = createHmac("sha256", secret)
    .update(timestamp + "\n" + nonce + "\n" + deliveryId + "\n" + signedBody).digest("hex");
  return new Request("https://example.test/v1/provider-callbacks", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-provider-source": "provider-a",
      "x-provider-timestamp": timestamp,
      "x-provider-nonce": nonce,
      "x-provider-delivery": deliveryId,
      "x-provider-signature": "sha256=" + signature,
    },
    body,
  });
}

describe("provider callback HTTP ingress", () => {
  it("authenticates exact raw body and ingests using a server-resolved subject", async () => {
    const { handler, registry, getNonceClaims } = setup();
    const response = await handler(request());
    expect(response.status).toBe(202);
    expect(await response.json()).toMatchObject({ data: { sourceId: "provider-a", inserted: true } });
    expect(registry.size).toBe(1);
    expect(getNonceClaims()).toBe(1);
  });

  it("accepts an exact retry idempotently without creating a second event", async () => {
    const { handler, registry } = setup();
    const first = await handler(request());
    const retry = await handler(request());
    expect(first.status).toBe(202);
    expect(retry.status).toBe(202);
    expect((await retry.json()).data.inserted).toBe(false);
    expect(registry.size).toBe(1);
  });

  it("rejects nonce reuse with changed content", async () => {
    const { handler, registry } = setup();
    expect((await handler(request())).status).toBe(202);
    const changed = { ...payload, externalId: "provider-row-attacker" };
    const response = await handler(request(JSON.stringify(changed)));
    expect(response.status).toBe(401);
    expect(registry.size).toBe(1);
  });

  it("rejects altered body before ingestion", async () => {
    const { handler, registry, getNonceClaims } = setup();
    const response = await handler(request(rawBody + " ", "nonce-0001", "delivery-0001", rawBody));
    expect(response.status).toBe(401);
    expect(registry.size).toBe(0);
    expect(getNonceClaims()).toBe(0);
  });

  it("rejects malformed JSON, missing headers, unsupported methods and oversized bodies", async () => {
    const { handler } = setup();
    expect((await handler(request("{"))).status).toBe(400);
    const missing = request();
    missing.headers.delete("x-provider-signature");
    expect((await handler(missing)).status).toBe(400);
    expect((await handler(new Request("https://example.test/v1/provider-callbacks", { method: "GET" }))).status).toBe(405);
    const limited = setup(1024);
    expect((await limited.handler(request(" " + rawBody.repeat(100)))).status).toBe(413);
  });

  it("does not disclose signature or internal authentication details", async () => {
    const { handler } = setup();
    const response = await handler(request());
    const body = await response.text();
    expect(body).not.toContain(secret);
    expect(body).not.toContain("sha256=");
  });
});
