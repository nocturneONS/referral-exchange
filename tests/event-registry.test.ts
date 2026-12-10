import { describe, expect, it } from "vitest";
import { EventRegistry, type EventIngestionInput } from "../packages/simulation-engine/src/event-registry.js";
const input = (overrides: Partial<EventIngestionInput> = {}): EventIngestionInput => ({
  subjectId: "account-1", eventType: "exchange.created", eventVersion: 1, occurredAt: "2026-12-01T10:00:00.000Z",
  source: "provider", sourceRecordId: "provider-row-1", idempotencyKey: "delivery-1", payloadDigest: "sha256:abc", ...overrides,
});
const registry = () => { let id = 0; return new EventRegistry({ idFactory: () => "event-" + (++id), clock: () => "2026-12-02T10:00:00.000Z" }); };
describe("append-only event registry reference model", () => {
  it("generates IDs and records occurred and recorded times", () => {
    const result = registry().ingest(input());
    expect(result.inserted).toBe(true);
    expect(result.event).toMatchObject({ eventId: "event-1", occurredAt: "2026-12-01T10:00:00.000Z", recordedAt: "2026-12-02T10:00:00.000Z", domain: "exchange_behavior" });
  });
  it("is idempotent for repeated delivery", () => {
    const store = registry(); const first = store.ingest(input()); const second = store.ingest(input());
    expect(second.inserted).toBe(false); expect(second.event.eventId).toBe(first.event.eventId); expect(store.size).toBe(1);
  });
  it("rejects idempotency key reuse with changed content", () => {
    const store = registry(); store.ingest(input());
    expect(() => store.ingest(input({ payloadDigest: "sha256:changed" }))).toThrow(/different event content/);
  });
  it("deduplicates a source record delivered with another key", () => {
    const store = registry(); const first = store.ingest(input());
    const second = store.ingest(input({ idempotencyKey: "other-worker-key" }));
    expect(second.inserted).toBe(false); expect(second.event.eventId).toBe(first.event.eventId); expect(store.size).toBe(1);
  });
  it("rejects conflicting content for an already ingested source record", () => {
    const store = registry(); store.ingest(input());
    expect(() => store.ingest(input({ idempotencyKey: "new-key", payloadDigest: "sha256:other" }))).toThrow(/conflicting content/);
  });
  it("scopes deduplication to authenticated source identity, not only source category", () => {
    const store = registry();
    const first = store.ingest(input({ sourceId: "provider-a" }));
    const second = store.ingest(input({ sourceId: "provider-b" }));
    expect(first.inserted).toBe(true);
    expect(second.inserted).toBe(true);
    expect(store.size).toBe(2);
  });
  it("rejects unknown event versions and unknown lineage references", () => {
    const store = registry();
    expect(() => store.ingest(input({ eventType: "exchange.completed", eventVersion: 9 }))).toThrow(/Unknown event type/);
    expect(() => store.ingest(input({ derivedFromEventIds: ["fake-event"] }))).toThrow(/Unknown source event dependency/);
  });
  it("appends corrections without rewriting original events", () => {
    const store = registry(); const original = store.ingest(input()).event;
    store.ingest(input({ eventType: "exchange.completed", sourceRecordId: "provider-row-2", idempotencyKey: "delivery-2", derivedFromEventIds: [original.eventId], correctsEventId: original.eventId }));
    expect(store.size).toBe(2); expect(store.get(original.eventId)?.eventType).toBe("exchange.created");
  });
  it("rejects cross-account event lineage", () => {
    const store = registry();
    const upstream = store.ingest(input()).event;
    expect(() => store.ingest(input({
      subjectId: "account-2", sourceRecordId: "provider-row-2", idempotencyKey: "delivery-2",
      derivedFromEventIds: [upstream.eventId],
    }))).toThrow(/belongs to another subject/);
    expect(store.size).toBe(1);
  });
  it("rejects corrections targeting another account", () => {
    const store = registry();
    const original = store.ingest(input()).event;
    expect(() => store.ingest(input({
      subjectId: "account-2", eventType: "exchange.completed", sourceRecordId: "provider-row-2",
      idempotencyKey: "delivery-2", correctsEventId: original.eventId,
    }))).toThrow(/Correction target belongs to another subject/);
    expect(store.size).toBe(1);
  });
  it("rejects duplicate or malformed lineage arrays before ingestion", () => {
    const store = registry();
    const upstream = store.ingest(input()).event;
    expect(() => store.ingest(input({
      sourceRecordId: "provider-row-2", idempotencyKey: "delivery-2",
      derivedFromEventIds: [upstream.eventId, upstream.eventId],
    }))).toThrow(/Duplicate source event dependency/);
    expect(() => store.ingest(input({
      sourceRecordId: "provider-row-3", idempotencyKey: "delivery-3",
      derivedFromEventIds: "not-an-array" as unknown as string[],
    }))).toThrow(/must be an array/);
    expect(store.size).toBe(1);
  });
  it("does not accept caller-supplied event or trusted correlation IDs", () => {
    const value = input() as EventIngestionInput & { eventId?: string; verifiedCorrelationGroupId?: string };
    value.eventId = "attacker-controlled"; value.verifiedCorrelationGroupId = "fake-campaign";
    const event = registry().ingest(value).event as typeof value & { eventId: string; verifiedCorrelationGroupId?: string };
    expect(event.eventId).not.toBe("attacker-controlled"); expect(event.verifiedCorrelationGroupId).toBeUndefined();
  });
  it("returns defensive copies", () => {
    const store = registry(); const event = store.ingest(input()).event; event.subjectId = "tampered";
    store.list()[0]!.subjectId = "also-tampered";
    expect(store.get("event-1")?.subjectId).toBe("account-1");
  });
  it("validates timestamps, identifiers and integer versions", () => {
    const store = registry();
    expect(() => store.ingest(input({ occurredAt: "yesterday" }))).toThrow(/occurredAt/);
    expect(() => store.ingest(input({ eventVersion: 1.5 }))).toThrow(/positive integer/);
    expect(() => store.ingest(input({ subjectId: " " }))).toThrow(/subjectId/);
  });
});
