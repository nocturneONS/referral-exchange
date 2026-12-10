import { describe, expect, it, vi } from "vitest";
import { PostgresOutboxWorker, type OutboxMessage } from "../packages/simulation-engine/src/postgres-outbox-worker.js";
import type { PgClient, PgPool, PgQueryResult } from "../packages/simulation-engine/src/postgres-event-store.js";

function fakePool(handler: (sql: string, values?: unknown[]) => PgQueryResult<any> | Promise<PgQueryResult<any>>) {
  const calls: string[] = [];
  const client: PgClient = {
    query: vi.fn(async (sql: string, values?: unknown[]) => { calls.push(sql.trim()); return handler(sql, values); }),
    release: vi.fn(),
  };
  return { pool: { connect: async () => client } as PgPool, client, calls };
}
const row = { outbox_id: 7, event_id: "event-7", topic: "trust.event.recorded", payload: { eventId: "event-7" }, attempts: 1, lease_token: "lease-7" };
const message: OutboxMessage = { outboxId: "7", eventId: "event-7", topic: row.topic, payload: row.payload, attempts: 1, leaseToken: "lease-7" };

describe("PostgresOutboxWorker", () => {
  it("claims with SKIP LOCKED, commits the lease before delivery and acknowledges by lease token", async () => {
    const fake = fakePool(sql => sql.includes("RETURNING o.outbox_id") ? { rows: [row], rowCount: 1 } : sql.includes("SET delivered_at") ? { rows: [{ outbox_id: "7" }], rowCount: 1 } : { rows: [], rowCount: 0 });
    let delivered = false;
    const worker = new PostgresOutboxWorker(fake.pool, { deliver: async item => { delivered = true; expect(item.eventId).toBe("event-7"); } });
    const result = await worker.runOnce();
    expect(result).toEqual({ claimed: 1, delivered: 1, retried: 0, deadLettered: 0, leaseLost: 0 });
    expect(fake.calls.some(sql => sql.includes("FOR UPDATE SKIP LOCKED"))).toBe(true);
    expect(fake.calls.indexOf("COMMIT")).toBeLessThan(fake.calls.findIndex(sql => sql.includes("SET delivered_at")));
    expect(fake.calls.some(sql => sql.includes("SET delivered_at"))).toBe(true);
    expect(delivered).toBe(true);
  });
  it("schedules capped retry with backoff and dead-letters the final failed attempt", async () => {
    const fake = fakePool(() => ({ rows: [{ outbox_id: "7" }], rowCount: 1 }));
    const worker = new PostgresOutboxWorker(fake.pool, { deliver: async () => { throw new Error("temporary outage"); } }, { maxAttempts: 2, baseBackoffSeconds: 5, maxBackoffSeconds: 20 });
    await expect(worker.reject(message, new Error("temporary outage"))).resolves.toBe("retry_scheduled");
    await expect(worker.reject({ ...message, attempts: 2 }, new Error("still down"))).resolves.toBe("dead_lettered");
    expect(fake.calls[0]).toContain("dead_lettered_at");
  });
  it("does not acknowledge or retry a message after its lease has been replaced", async () => {
    const fake = fakePool(() => ({ rows: [], rowCount: 0 }));
    const worker = new PostgresOutboxWorker(fake.pool, { deliver: async () => undefined });
    await expect(worker.acknowledge(message)).resolves.toBe(false);
    await expect(worker.reject(message, "stale")).resolves.toBe("lease_lost");
  });
  it("keeps delivery outside a database transaction", async () => {
    const fake = fakePool(sql => sql.includes("RETURNING o.outbox_id") ? { rows: [row], rowCount: 1 } : { rows: [{ outbox_id: "7" }], rowCount: 1 });
    const worker = new PostgresOutboxWorker(fake.pool, { deliver: async () => { expect(fake.calls.at(-1)).toBe("COMMIT"); } });
    await worker.runOnce();
  });
});
