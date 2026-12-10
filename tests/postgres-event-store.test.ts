import { describe, expect, it, vi } from "vitest";
import { PostgresEventStore, type PgClient, type PgPool, type PgQueryResult } from "../packages/simulation-engine/src/postgres-event-store.js";
import type { EventIngestionInput } from "../packages/simulation-engine/src/event-registry.js";

const input: EventIngestionInput = {
  subjectId: "account-1", eventType: "exchange.completed", eventVersion: 1,
  occurredAt: "2026-12-01T10:00:00.000Z", source: "provider", sourceId: "provider-a",
  sourceRecordId: "row-1", idempotencyKey: "delivery-1",
  payloadDigest: "sha256:abc",
};
function row(overrides: Record<string, unknown> = {}) {
  return {
    event_id: "00000000-0000-4000-8000-000000000001", subject_id: "account-1", actor_id: null,
    event_type: "exchange.completed", event_version: 1, evidence_domain: "exchange_integrity",
    source: "provider", source_id: "provider-a", source_record_id: input.sourceRecordId, idempotency_key: input.idempotencyKey,
    payload_digest: input.payloadDigest, occurred_at: new Date(input.occurredAt),
    recorded_at: new Date("2026-12-01T10:00:01.000Z"), corrects_event_id: null, schema_version: 1,
    ...overrides,
  };
}
function fakePool(handler: (sql: string, values?: unknown[]) => PgQueryResult<any> | Promise<PgQueryResult<any>>, allowSource = true) {
  const calls: string[] = [];
  const client: PgClient = {
    query: vi.fn(async (sql: string, values?: unknown[]) => { calls.push(sql.trim()); if (sql.includes("SELECT true AS allowed") && allowSource) return { rows: [{ allowed: true }], rowCount: 1 }; return handler(sql, values); }),
    release: vi.fn(),
  };
  const pool: PgPool = { connect: async () => client };
  return { pool, client, calls };
}
describe("PostgresEventStore", () => {
  it("fails closed when source registry permission is missing", async () => {
    const fake = fakePool(sql => ({ rows: [], rowCount: 0 }), false);
    await expect(new PostgresEventStore(fake.pool).ingest(input)).rejects.toThrow(/not permitted/);
    expect(fake.calls).toContain("ROLLBACK");
    expect(fake.calls.some(sql => sql.includes("INSERT INTO event_ledger"))).toBe(false);
  });

  it("writes event, lineage and outbox atomically and commits", async () => {
    const fake = fakePool(sql => {
      if (sql.includes("INSERT INTO event_ledger")) return { rows: [row()], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    });
    const store = new PostgresEventStore(fake.pool);
    const result = await store.ingest(input);
    expect(result.inserted).toBe(true);
    expect(result.event.subjectId).toBe("account-1");
    expect(fake.calls[0]).toBe("BEGIN");
    expect(fake.calls.some(sql => sql.includes("INSERT INTO event_outbox"))).toBe(true);
    expect(fake.calls.some(sql => sql.includes("evidence_source_event_permissions"))).toBe(true);
    expect(fake.calls.at(-1)).toBe("COMMIT");
    expect(fake.client.release).toHaveBeenCalledOnce();
  });

  it("does not duplicate outbox publication for an idempotent replay", async () => {
    const existing = row();
    const fake = fakePool(sql => {
      if (sql.includes("INSERT INTO event_ledger")) return { rows: [], rowCount: 0 };
      if (sql.includes("SELECT e.event_id")) return { rows: [{ ...existing, content_fingerprint: createFingerprint(input) }], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    });
    const result = await new PostgresEventStore(fake.pool).ingest(input);
    expect(result.inserted).toBe(false);
    expect(fake.calls.some(sql => sql.includes("INSERT INTO event_outbox"))).toBe(false);
    expect(fake.calls.at(-1)).toBe("COMMIT");
  });

  it("rolls back conflicting replay content", async () => {
    const fake = fakePool(sql => {
      if (sql.includes("INSERT INTO event_ledger")) return { rows: [], rowCount: 0 };
      if (sql.includes("SELECT e.event_id")) return { rows: [{ ...row(), content_fingerprint: Buffer.alloc(32, 1) }], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    });
    await expect(new PostgresEventStore(fake.pool).ingest(input)).rejects.toThrow(/different event content/);
    expect(fake.calls.at(-1)).toBe("ROLLBACK");
  });

  it("rolls back if a lineage dependency is absent or belongs to another subject", async () => {
    const fake = fakePool(sql => {
      if (sql.includes("INSERT INTO event_ledger")) return { rows: [row()], rowCount: 1 };
      if (sql.includes("SELECT event_id FROM event_ledger")) return { rows: [], rowCount: 0 };
      return { rows: [], rowCount: 0 };
    });
    await expect(new PostgresEventStore(fake.pool).ingest({ ...input, derivedFromEventIds: ["00000000-0000-4000-8000-000000000002"] })).rejects.toThrow(/lineage dependency/);
    expect(fake.calls.at(-1)).toBe("ROLLBACK");
    expect(fake.calls.some(sql => sql.includes("INSERT INTO event_outbox"))).toBe(false);
  });

  it("rejects malformed identifiers before opening a transaction", async () => {
    const fake = fakePool(() => ({ rows: [], rowCount: 0 }));
    await expect(new PostgresEventStore(fake.pool).ingest({ ...input, subjectId: " " })).rejects.toThrow(/subjectId/);
    expect(fake.calls).toHaveLength(0);
  });
});
function createFingerprint(value: EventIngestionInput): Buffer {
  // Mirrors the adapter's canonical SHA-256 fingerprint for the fixture.
  const canonical = JSON.stringify({
    subjectId: value.subjectId, actorId: null, eventType: value.eventType,
    eventVersion: value.eventVersion, occurredAt: new Date(value.occurredAt).toISOString(),
    source: value.source, sourceId: value.sourceId, sourceRecordId: value.sourceRecordId,
    derivedFromEventIds: [], correctsEventId: null, payloadDigest: value.payloadDigest,
  });
  return requireHash(canonical);
}
import { createHash } from "node:crypto";
function requireHash(value: string): Buffer { return createHash("sha256").update(value).digest(); }
