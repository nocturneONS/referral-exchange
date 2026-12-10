# PostgreSQL event ledger and durable ingestion

## Status

The repository now contains a PostgreSQL migration and a driver-agnostic TypeScript store that accepts a pg-compatible pool. This is a persistence implementation and executable contract, but it has **not** been applied to a live database. No connection string, secrets, production account schema or database environment was supplied. The HMAC/mTLS authenticator and outbox worker are still deployment tasks.

## Components

- `migrations/001_event_ledger.sql`: event type registry, append-only event ledger, lineage, outbox, trusted source registry and per-source event permissions.
- `PostgresEventStore`: transactionally inserts an event, validates and writes same-subject lineage, and creates one outbox row in the same transaction.
- `ingestAuthenticatedEvidenceAsync`: uses the same server-authenticated source/normalizer/subject-resolution boundary as the in-memory adapter, but awaits an asynchronous durable store.
- `docs/EVIDENCE_INGESTION_ADAPTER.md`: source authenticity and normalization contract.

## Transaction behavior

1. Validate basic input before acquiring a connection.
2. Begin a database transaction.
3. Insert only if the event type/version exists and is active in the database registry.
4. Let PostgreSQL unique constraints arbitrate concurrent deliveries.
5. On conflict, load the row matching the source-scoped idempotency key and/or source-record key under row lock. Return the original event only when its server-computed SHA-256 fingerprint matches. Conflicting reuse is rejected.
6. Verify all upstream event IDs exist and belong to the same subject; insert lineage edges.
7. Insert the `trust.event.recorded` outbox row in the same transaction.
8. Commit. Any failure rolls back the event, lineage and outbox together.

A replay through the source-record key may have a new delivery ID; it resolves to the original event if the canonical content is identical. A reused idempotency key with changed content is rejected. If the two unique keys resolve to different existing events, ingestion fails closed.

## Outbox contract

The migration creates a trusted source registry and per-source event permissions. The PostgreSQL store checks source ID, source type, active state and event permission again inside the database transaction, including on idempotent replays. Source records and allowed event types must be provisioned by an administrator before ingestion; secret material stays outside PostgreSQL.\n\nThe migration creates one outbox row per event. A separate worker still needs to claim pending rows with `FOR UPDATE SKIP LOCKED`, deliver idempotently, record attempts and mark successful delivery. Consumers should deduplicate by event ID. The worker must not hold a database transaction open while waiting on a remote service.

## Source registry and authentication

The migration includes a source registry with source type, active state, authentication method and a secret-manager reference, plus an event-type permission table. It intentionally stores no HMAC secret. The current adapter still receives an injected authenticator; the production implementation must:
- resolve source identity and permissions from this registry;
- verify HMAC-SHA256 over exact raw request bytes, with timestamp tolerance, nonce/replay protection and constant-time comparison, or use mTLS service identity;
- support key rotation/revocation and rate limiting;
- never accept source ID, subject ID, event domain or verification status from the caller payload.

## Operational requirements before production

- Apply migration to a disposable PostgreSQL instance and run real integration tests for concurrent duplicate requests, conflicting replays, transaction rollback, lineage ownership and outbox retry.
- Choose actual database roles and grant ingestion only SELECT/INSERT on ledger tables, with narrowly scoped registry access. Migration intentionally does not create role grants.
- Implement outbox worker and dead-letter/retry monitoring.
- Add source registry administration and secret rotation.
- Confirm subject ID type and tenancy isolation against the real account model.
- Define retention, erasure/anonymization, backup expiry and access audit policy. Append-only evidence must not become indefinite retention of unnecessary personal data.

## Abuse and fairness boundaries

Persistence makes evidence durable; it does not make the evidence truthful or the user dishonest. Provider authenticity, payload integrity and user integrity remain separate. This layer does not score, classify, KYC, restrict or ban accounts. Short early-account abuse windows can later consume trusted event timestamps, but account age, velocity and network context alone must not trigger adverse action.


See the migration at [migrations/001_event_ledger.sql](../migrations/001_event_ledger.sql) for the current executable DDL.
