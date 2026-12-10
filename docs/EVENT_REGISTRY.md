# Event Registry reference model

## Purpose and status
An in-memory TypeScript reference model for trusted ingestion invariants. It is not a production database, API, authentication boundary or durable event store.

## Event envelope
Each event carries a server-generated immutable eventId, subject and optional actor, versioned event type and registry-assigned domain, source and external sourceRecordId, source occurredAt and server recordedAt, payload digest, idempotency key, explicit upstream event IDs, and optional correctsEventId. Event type/version is allow-listed; domain labels are derived from the registry, not accepted from clients.

## Ingestion invariants
1. Event IDs are generated inside trusted ingestion.
2. Same source-scoped idempotency key and identical canonical content returns the original event.
3. Reusing an idempotency key with changed content is rejected.
4. Re-importing a source record under another delivery key is deduplicated; conflicting content is rejected.
5. Derived lineage must reference events already in the ledger and belong to the same subject.
6. Corrections append a new event, retain the original, target the same subject, and only correct correctable event types.
7. Returned values are defensive copies.
8. Runtime validation rejects malformed lineage arrays and duplicate dependencies; event type registry entries are frozen against accidental runtime mutation.\n9. Correlation-group IDs are absent from ingestion input. A future trusted attribution service must assign them from attributable underlying actions, never client claims or network/device/household proximity.

## Production design requirements
- Durable append-only table with unique constraints on event_id, (source, idempotency_key), and (source, source_record_id).
- Store canonical content fingerprints to detect idempotency collisions with changed payload.
- Generate UUIDv7/ULID IDs and server timestamps; do not trust client time for recordedAt.
- Enforce event type/version/domain registry in server code and database constraints.
- Corrections and reversals are new linked records; never rewrite prior evidence.
- Minimize payloads; prefer digests and references to separately protected business data. Apply encryption, least privilege, retention/deletion rules and access audit.
- Use transactional outbox or equivalent for downstream feature extraction.
- Do not assume hash chains are necessary initially; first evaluate database permissions, immutable audit logs, backups and append-only application contracts.

## Relationship to anti-abuse evidence
Stable event IDs and lineage let provenance aggregation deduplicate features derived from one action; they do not prove fraud. Cross-account campaign correlation remains separate investigative context and contributes zero individual risk by itself. Each account needs its own attributable evidence and human review.

## Limitations and next work
The in-memory implementation has no concurrency safety, persistence, cryptographic payload verification, authorization or privacy enforcement. Production requires transactional constraints, authenticated source adapters, source-specific signature validation where available, retention policy and migration/replay tests. Reliable ingestion should cover short early-account windows where abuse can realize value quickly, without making account age or activity volume a standalone adverse signal.
