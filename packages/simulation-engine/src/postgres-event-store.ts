import { createHash } from "node:crypto";
import type { EventDomain, EventIngestionInput, EventSource, IngestResult, LedgerEvent } from "./event-registry.js";
export interface PgQueryResult<Row> { rows: Row[]; rowCount?: number | null }
export interface PgClient {
  query<Row = Record<string, unknown>>(sql: string, values?: unknown[]): Promise<PgQueryResult<Row>>;
  release(): void;
}
export interface PgPool { connect(): Promise<PgClient> }
interface StoredEventRow {
  event_id: string; subject_id: string; actor_id: string | null; event_type: string;
  event_version: number; evidence_domain: EventDomain; source: EventSource; source_id: string;
  source_record_id: string; idempotency_key: string; payload_digest: string;
  occurred_at: Date | string; recorded_at: Date | string; corrects_event_id: string | null;
  schema_version: number; content_fingerprint?: Buffer;
}
const nonblank: (value: unknown, field: string) => asserts value is string = (value, field) => {
  if (typeof value !== "string" || !value.trim()) throw new Error(field + " is required");
};
const validTime = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}T/.test(value) || !Number.isFinite(Date.parse(value))) throw new Error("Invalid occurredAt");
};
function canonicalInput(input: EventIngestionInput): string {
  return JSON.stringify({
    subjectId: input.subjectId, actorId: input.actorId ?? null, eventType: input.eventType,
    eventVersion: input.eventVersion, occurredAt: new Date(input.occurredAt).toISOString(),
    source: input.source, sourceId: input.sourceId, sourceRecordId: input.sourceRecordId,
    derivedFromEventIds: [...(input.derivedFromEventIds ?? [])].sort(),
    correctsEventId: input.correctsEventId ?? null, payloadDigest: input.payloadDigest,
  });
}
function fingerprint(input: EventIngestionInput): Buffer {
  return createHash("sha256").update(canonicalInput(input)).digest();
}
function toEvent(row: StoredEventRow, dependencies: string[]): LedgerEvent {
  return {
    eventId: row.event_id, subjectId: row.subject_id, ...(row.actor_id ? { actorId: row.actor_id } : {}),
    eventType: row.event_type, eventVersion: Number(row.event_version), domain: row.evidence_domain,
    source: row.source, sourceId: row.source_id, sourceRecordId: row.source_record_id,
    idempotencyKey: row.idempotency_key, payloadDigest: row.payload_digest,
    occurredAt: new Date(row.occurred_at).toISOString(), recordedAt: new Date(row.recorded_at).toISOString(),
    ...(row.corrects_event_id ? { correctsEventId: row.corrects_event_id } : {}),
    derivedFromEventIds: dependencies, schemaVersion: "1.0.0",
  };
}
/** PostgreSQL-backed EventRegistry-compatible store. Source identity and event permissions
 * are checked again inside the database transaction, independently of the HTTP authenticator. */
export class PostgresEventStore {
  constructor(private readonly pool: PgPool) {}
  async ingest(input: EventIngestionInput): Promise<IngestResult> {
    if (!input || typeof input !== "object") throw new Error("Event input is required");
    nonblank(input.subjectId, "subjectId"); nonblank(input.sourceId, "sourceId");
    nonblank(input.eventType, "eventType"); nonblank(input.sourceRecordId, "sourceRecordId");
    nonblank(input.idempotencyKey, "idempotencyKey"); nonblank(input.payloadDigest, "payloadDigest");
    validTime(input.occurredAt);
    if (input.actorId !== undefined) nonblank(input.actorId, "actorId");
    if (!Number.isInteger(input.eventVersion) || input.eventVersion < 1) throw new Error("eventVersion must be a positive integer");
    if (!["platform", "provider", "moderator", "migration"].includes(input.source)) throw new Error("Unknown event source");
    const upstreamIds = input.derivedFromEventIds ?? [];
    if (!Array.isArray(upstreamIds) || upstreamIds.some(id => typeof id !== "string" || !id.trim()) || new Set(upstreamIds).size !== upstreamIds.length) {
      throw new Error("derivedFromEventIds must contain unique nonblank event IDs");
    }
    const occurredAt = new Date(input.occurredAt).toISOString();
    const contentFingerprint = fingerprint({ ...input, occurredAt });
    const client = await this.pool.connect();
    let inTransaction = false;
    try {
      await client.query("BEGIN"); inTransaction = true;
      const permission = await client.query<{ allowed: boolean }>(
        `SELECT true AS allowed
         FROM evidence_source_registry es
         JOIN evidence_source_event_permissions perm ON perm.source_id = es.source_id
         JOIN event_type_registry et ON et.event_type = perm.event_type AND et.event_version = perm.event_version
         WHERE es.source_id = $1 AND es.source_type = $2 AND es.active = true
           AND perm.event_type = $3 AND perm.event_version = $4 AND et.active = true`,
        [input.sourceId, input.source, input.eventType, input.eventVersion],
      );
      if (permission.rows.length !== 1) throw new Error("Authenticated source is inactive or not permitted to emit this event type/version");
      // The INSERT...SELECT below rechecks source and permission state in its own
      // statement snapshot. Avoid SELECT FOR SHARE here so runtime needs no UPDATE
      // privilege on administrative registries merely to authenticate a source.
      const inserted = await client.query<StoredEventRow>(
        `INSERT INTO event_ledger
          (subject_id, actor_id, event_type, event_version, evidence_domain, source, source_id,
           source_record_id, idempotency_key, content_fingerprint, payload_digest,
           occurred_at, corrects_event_id, schema_version)
         SELECT $1, $2, et.event_type, et.event_version, et.evidence_domain, $6, $5,
                $7, $8, $9, $10, $11::timestamptz, $12::uuid, 1
         FROM event_type_registry et
         JOIN evidence_source_registry es ON es.source_id = $5 AND es.source_type = $6 AND es.active = true
         JOIN evidence_source_event_permissions perm
           ON perm.source_id = es.source_id AND perm.event_type = et.event_type AND perm.event_version = et.event_version
         WHERE et.event_type = $3 AND et.event_version = $4 AND et.active = true
         ON CONFLICT DO NOTHING
         RETURNING event_id, subject_id, actor_id, event_type, event_version, evidence_domain,
                   source, source_id, source_record_id, idempotency_key, payload_digest,
                   occurred_at, recorded_at, corrects_event_id, schema_version`,
        [input.subjectId, input.actorId ?? null, input.eventType, input.eventVersion,
         input.sourceId, input.source, input.sourceRecordId, input.idempotencyKey,
         contentFingerprint, input.payloadDigest, occurredAt, input.correctsEventId ?? null],
      );
      let row: StoredEventRow;
      const wasInserted = inserted.rows.length === 1;
      if (wasInserted) {
        row = inserted.rows[0]!;
        if (upstreamIds.length) {
          const upstream = await client.query<{ event_id: string }>(
            "SELECT event_id FROM event_ledger WHERE event_id = ANY($1::uuid[]) AND subject_id = $2",
            [upstreamIds, input.subjectId],
          );
          if (upstream.rows.length !== upstreamIds.length) throw new Error("Unknown or cross-subject event lineage dependency");
          for (const upstreamId of upstreamIds) {
            await client.query("INSERT INTO event_lineage (event_id, upstream_event_id) VALUES ($1::uuid, $2::uuid)", [row.event_id, upstreamId]);
          }
        }
        await client.query(
          "INSERT INTO event_outbox (event_id, topic, payload) VALUES ($1::uuid, $2, $3::jsonb)",
          [row.event_id, "trust.event.recorded", JSON.stringify({ eventId: row.event_id, subjectId: row.subject_id, sourceId: row.source_id, eventType: row.event_type, eventVersion: row.event_version })],
        );
      } else {
        const existing = await client.query<StoredEventRow & { content_fingerprint: Buffer }>(
          `SELECT e.event_id, e.subject_id, e.actor_id, e.event_type, e.event_version, e.evidence_domain,
                  e.source, e.source_id, e.source_record_id, e.idempotency_key, e.payload_digest,
                  e.occurred_at, e.recorded_at, e.corrects_event_id, e.schema_version, e.content_fingerprint
           FROM event_ledger e
           WHERE (e.source_id = $1 AND e.idempotency_key = $2)
              OR (e.source_id = $1 AND e.source_record_id = $3)
           FOR UPDATE`,
          [input.sourceId, input.idempotencyKey, input.sourceRecordId],
        );
        if (existing.rows.length !== 1) throw new Error("Source registry permission missing or event uniqueness conflict could not be resolved safely");
        row = existing.rows[0]!;
        if (!row.content_fingerprint || !Buffer.from(row.content_fingerprint).equals(contentFingerprint)) {
          throw new Error("Idempotency key or source record reused with different event content");
        }
      }
      const lineage = await client.query<{ upstream_event_id: string }>(
        "SELECT upstream_event_id FROM event_lineage WHERE event_id = $1::uuid ORDER BY upstream_event_id",
        [row.event_id],
      );
      await client.query("COMMIT"); inTransaction = false;
      return { event: toEvent(row, lineage.rows.map(item => item.upstream_event_id)), inserted: wasInserted };
    } catch (error) {
      if (inTransaction) {
        try { await client.query("ROLLBACK"); } catch { /* preserve original failure */ }
      }
      throw error;
    } finally {
      client.release();
    }
  }
}
