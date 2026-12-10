import type { EvidenceNonceStore, NonceClaim } from "./hmac-authenticator.js";
import type { PgPool } from "./postgres-event-store.js";

/** PostgreSQL-backed atomic nonce registry. Identical retries are allowed to reach
 * the event store's idempotency check; a nonce reused for different content is rejected. */
export class PostgresEvidenceNonceStore implements EvidenceNonceStore {
  constructor(private readonly pool: PgPool) {}

  async claim(input: { sourceId: string; nonce: string; deliveryId: string; requestFingerprint: string; expiresAt: Date }): Promise<NonceClaim> {
    if (!input.sourceId.trim() || !input.nonce.trim() || !input.deliveryId.trim()) throw new Error("Nonce claim identifiers are required");
    if (!/^[a-f0-9]{64}$/.test(input.requestFingerprint)) throw new Error("requestFingerprint must be a SHA-256 hex digest");
    if (!Number.isFinite(input.expiresAt.getTime())) throw new Error("expiresAt must be a valid date");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const inserted = await client.query<{ source_id: string }>(
        `INSERT INTO evidence_delivery_nonces
          (source_id, nonce, delivery_id, request_fingerprint, expires_at)
         VALUES ($1, $2, $3, decode($4, 'hex'), $5)
         ON CONFLICT (source_id, nonce) DO UPDATE
         SET delivery_id = EXCLUDED.delivery_id,
             request_fingerprint = EXCLUDED.request_fingerprint,
             first_seen_at = clock_timestamp(),
             expires_at = EXCLUDED.expires_at
         WHERE evidence_delivery_nonces.expires_at <= clock_timestamp()
         RETURNING source_id`,
        [input.sourceId, input.nonce, input.deliveryId, input.requestFingerprint, input.expiresAt],
      );
      if (inserted.rows.length === 1) {
        await client.query("COMMIT");
        return "claimed";
      }
      const existing = await client.query<{ delivery_id: string; request_fingerprint: Buffer }>(
        `SELECT delivery_id, request_fingerprint
         FROM evidence_delivery_nonces
         WHERE source_id = $1 AND nonce = $2
         FOR UPDATE`,
        [input.sourceId, input.nonce],
      );
      if (existing.rows.length !== 1) throw new Error("Nonce conflict could not be resolved");
      const row = existing.rows[0]!;
      const same = row.delivery_id === input.deliveryId &&
        Buffer.from(row.request_fingerprint).toString("hex") === input.requestFingerprint;
      await client.query("COMMIT");
      return same ? "same_delivery" : "conflict";
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch { /* preserve original error */ }
      throw error;
    } finally {
      client.release();
    }
  }
}
