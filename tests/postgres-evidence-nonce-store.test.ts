import { describe, expect, it } from "vitest";
import { PostgresEvidenceNonceStore } from "../packages/simulation-engine/src/postgres-evidence-nonce-store.js";
import type { PgClient, PgPool, PgQueryResult } from "../packages/simulation-engine/src/postgres-event-store.js";

function pool(handler: (sql: string, values?: unknown[]) => PgQueryResult<any>) {
  const calls: string[] = [];
  const client: PgClient = { query: async (sql, values) => { calls.push(sql); return handler(sql, values); }, release: () => undefined };
  return { pool: { connect: async () => client } as PgPool, calls };
}
const claim = { sourceId: "provider-a", nonce: "n-1", deliveryId: "d-1", requestFingerprint: "a".repeat(64), expiresAt: new Date("2026-12-10T12:00:00Z") };
describe("PostgresEvidenceNonceStore", () => {
  it("inserts a first nonce atomically", async () => {
    const fake = pool(sql => sql.includes("RETURNING source_id") ? { rows: [{ source_id: "provider-a" }], rowCount: 1 } : { rows: [], rowCount: 0 });
    await expect(new PostgresEvidenceNonceStore(fake.pool).claim(claim)).resolves.toBe("claimed");
    expect(fake.calls[0]).toBe("BEGIN");
    expect(fake.calls.at(-1)).toBe("COMMIT");
  });
  it("allows only an exact delivery retry on nonce conflict", async () => {
    const fake = pool(sql => sql.includes("RETURNING source_id") ? { rows: [], rowCount: 0 } : { rows: [{ delivery_id: "d-1", request_fingerprint: Buffer.from("a".repeat(64), "hex") }], rowCount: 1 });
    await expect(new PostgresEvidenceNonceStore(fake.pool).claim(claim)).resolves.toBe("same_delivery");
  });
  it("rejects a nonce collision with different delivery or body", async () => {
    const fake = pool(sql => sql.includes("RETURNING source_id") ? { rows: [], rowCount: 0 } : { rows: [{ delivery_id: "other", request_fingerprint: Buffer.from("b".repeat(64), "hex") }], rowCount: 1 });
    await expect(new PostgresEvidenceNonceStore(fake.pool).claim(claim)).resolves.toBe("conflict");
  });
});
