import { describe, expect, it } from "vitest";
import { EventRegistry } from "../packages/simulation-engine/src/event-registry.js";
import { ingestAuthenticatedEvidence, ingestAuthenticatedEvidenceAsync, type EvidenceIngestionDependencies, type EvidenceDeliveryRequest } from "../packages/simulation-engine/src/evidence-ingestion.js";
const allowed = [{ eventType: "exchange.completed", eventVersion: 1 }];
function setup() {
  let generatedId = 0;
  const registry = new EventRegistry({ idFactory: () => "event-" + (++generatedId), clock: () => "2026-12-02T10:00:00.000Z" });
  const dependencies: EvidenceIngestionDependencies = {
    registry,
    authenticator: { authenticate: request => request.credential === "valid-secret" ? { sourceId: "provider-a", source: "provider", active: true, allowedEventTypes: allowed } : null },
    normalizerFor: () => ({ normalize: payload => {
      const row = payload as { externalId?: string; accountRef?: string; occurredAt?: string; amount?: number };
      if (!row || typeof row.externalId !== "string" || typeof row.accountRef !== "string" || typeof row.occurredAt !== "string" || typeof row.amount !== "number") throw new Error("Invalid provider payload");
      return { sourceRecordId: row.externalId, eventType: "exchange.completed", eventVersion: 1, occurredAt: row.occurredAt,
        subjectReference: row.accountRef, canonicalEvidence: { amount: row.amount, currency: "EUR" } };
    } }),
    subjectResolver: { resolve: (sourceId, reference) => ["provider-a", "provider-b"].includes(sourceId) && reference === "external-account-7" ? "account-7" : null },
  };
  return { registry, dependencies };
}
const payload = (amount = 25) => ({ externalId: "row-1", accountRef: "external-account-7", occurredAt: "2026-12-01T10:00:00.000Z", amount });
const request = (body: unknown = payload()): EvidenceDeliveryRequest => ({ credential: "valid-secret", deliveryId: "delivery-1", payload: body });
describe("trusted server-side evidence ingestion", () => {
  it("uses authenticated source and server-resolved subject, ignoring spoofed payload fields", () => {
    const { registry, dependencies } = setup();
    const result = ingestAuthenticatedEvidence(dependencies, request({ ...payload(), source: "moderator", subjectId: "attacker", verification: "provider_verified" }));
    expect(result.sourceId).toBe("provider-a");
    expect(result.result.event).toMatchObject({ source: "provider", subjectId: "account-7", sourceId: "provider-a", sourceRecordId: "row-1" });
    expect((result.result.event as unknown as Record<string, unknown>).verification).toBeUndefined();
    expect(registry.size).toBe(1);
  });
  it("rejects unauthenticated, inactive and disallowed sources", () => {
    const { dependencies } = setup();
    expect(() => ingestAuthenticatedEvidence(dependencies, { ...request(), credential: "bad" })).toThrow(/not authenticated/);
    const inactive = { ...dependencies, authenticator: { authenticate: () => ({ sourceId: "provider-a", source: "provider" as const, active: false, allowedEventTypes: allowed }) } };
    expect(() => ingestAuthenticatedEvidence(inactive, request())).toThrow(/not authenticated/);
    const denied = { ...dependencies, authenticator: { authenticate: () => ({ sourceId: "provider-a", source: "provider" as const, active: true, allowedEventTypes: [] }) } };
    expect(() => ingestAuthenticatedEvidence(denied, request())).toThrow(/not allowed/);
  });
  it("rejects unresolved subjects and malformed normalized evidence", () => {
    const { dependencies } = setup();
    expect(() => ingestAuthenticatedEvidence(dependencies, request({ ...payload(), accountRef: "unknown" }))).toThrow(/resolved subjectId/);
    const malformed = { ...dependencies, normalizerFor: () => ({ normalize: () => ({ sourceRecordId: "x", eventType: "exchange.completed", eventVersion: 1, occurredAt: "2026-12-01T10:00:00.000Z", subjectReference: "external-account-7", canonicalEvidence: { raw: {} } as unknown as Record<string, string | number | boolean | null> }) }) };
    expect(() => ingestAuthenticatedEvidence(malformed, request())).toThrow(/unsupported value/);
  });
  it("is idempotent and rejects changed content for the same delivery", () => {
    const { registry, dependencies } = setup();
    const first = ingestAuthenticatedEvidence(dependencies, request());
    const second = ingestAuthenticatedEvidence(dependencies, request());
    expect(first.result.event.eventId).toBe(second.result.event.eventId);
    expect(second.result.inserted).toBe(false);
    expect(() => ingestAuthenticatedEvidence(dependencies, request(payload(99)))).toThrow(/different event content/);
    expect(registry.size).toBe(1);
  });
  it("supports asynchronous provider subject resolution without trusting payload account IDs", async () => {
    const { registry, dependencies } = setup();
    const asyncDependencies = {
      ...dependencies,
      registry: { ingest: async (input: Parameters<typeof registry.ingest>[0]) => registry.ingest(input) },
      subjectResolver: { resolve: async (sourceId: string, reference: string) =>
        sourceId === "provider-a" && reference === "external-account-7" ? "account-7" : null },
    };
    const result = await ingestAuthenticatedEvidenceAsync(asyncDependencies, request({
      ...payload(), subjectId: "attacker-controlled", accountId: "attacker-controlled",
    }));
    expect(result.result.event.subjectId).toBe("account-7");
  });
  it("supports the durable asynchronous event store contract", async () => {
    const { registry, dependencies } = setup();
    const asyncDependencies = { ...dependencies, registry: { ingest: async (input: Parameters<typeof registry.ingest>[0]) => registry.ingest(input) } };
    const result = await ingestAuthenticatedEvidenceAsync(asyncDependencies, request());
    expect(result.result.inserted).toBe(true);
    expect(result.result.event.subjectId).toBe("account-7");
    expect(registry.size).toBe(1);
  });
  it("namespaces source record IDs across provider identities", () => {
    const { registry, dependencies } = setup();
    ingestAuthenticatedEvidence(dependencies, request());
    const other = { ...dependencies,
      authenticator: { authenticate: () => ({ sourceId: "provider-b", source: "provider" as const, active: true, allowedEventTypes: allowed }) },
      normalizerFor: () => ({ normalize: () => ({ sourceRecordId: "row-1", eventType: "exchange.completed", eventVersion: 1, occurredAt: "2026-12-01T10:00:00.000Z", subjectReference: "external-account-7", canonicalEvidence: { amount: 25 } }) }),
    };
    expect(ingestAuthenticatedEvidence(other, { ...request(), deliveryId: "delivery-2" }).sourceId).toBe("provider-b");
    expect(registry.size).toBe(2);
  });
});
