# PostgreSQL event ledger and durable ingestion

## Status

The repository now contains a PostgreSQL migration and a driver-agnostic TypeScript store that accepts a pg-compatible pool. This is a persistence implementation and executable contract. CI applies both migrations to an ephemeral PostgreSQL 17 service and runs real SQL/concurrency integration tests. A separate CI job targets the dedicated Neon test project through the repository Actions secret `DATABASE_URL`. The first successful Neon run passed migrations 001–003 and nine PostgreSQL integration tests. It has **not** been applied to a live application database. No production connection string, provider secrets, production account schema or deployment database was supplied. HMAC-SHA256 authentication, PostgreSQL nonce claims and an Outbox worker now exist as reference implementations. The nonce store, event store and worker are exercised against PostgreSQL 17 in CI; they have not been connected to a live HTTP ingress, secret manager, production PostgreSQL deployment or downstream consumer.

## Components

- `migrations/001_event_ledger.sql`: event type registry, append-only event ledger, lineage, outbox, trusted source registry and per-source event permissions.
- `migrations/003_marketplace_domain.sql`: account, referral program, offer, exchange lifecycle, provider attribution and exchange-event link tables with relational integrity triggers. See [Marketplace Domain](MARKETPLACE_DOMAIN.md).
- `migrations/006_marketplace_runtime_support.sql`: additive generated flag that lets the marketplace runtime check referral-secret presence without SELECT access to ciphertext.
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

The migration creates a trusted source registry and per-source event permissions. The PostgreSQL store checks source ID, source type, active state and event permission again inside the database transaction, including on idempotent replays. Source records and allowed event types must be provisioned by an administrator before ingestion; secret material stays outside PostgreSQL.

The migration creates one outbox row per event. The worker claims pending rows with `FOR UPDATE SKIP LOCKED`, commits its lease before remote delivery, and acknowledges only when the lease token still matches. Failed deliveries use capped exponential backoff; exhausted attempts become dead letters. A worker identifier is stored with each active lease, and persisted error text contains only a safe error class (not arbitrary handler messages or payload fragments). Expired leases can be reclaimed. Delivery is at-least-once, so consumers must deduplicate by event ID. The worker never holds a database transaction open while waiting on a remote service.

## Source registry and authentication

The migration includes a source registry with source type, active state, authentication method and a secret-manager reference, plus an event-type permission table. It intentionally stores no HMAC secret. The HMAC reference implementation resolves source configuration and secret material through injected interfaces. The HTTP ingress must:
- resolve source identity and permissions from this registry;
- preserve exact raw request bytes and pass them with source ID, timestamp, nonce, delivery ID and signature to the HMAC authenticator;
- provide a secret-manager-backed resolver and apply `002_hmac_and_outbox_worker.sql`;
- support key rotation/revocation and rate limiting;
- never accept source ID, subject ID, event domain or verification status from the caller payload.

## Operational requirements before production

- [x] Apply migrations 001–003 in CI to ephemeral PostgreSQL 17 and test concurrent duplicate ingestion, nonce conflicts, cross-subject lineage rollback, competing outbox workers, lease expiry, retry, dead-letter and marketplace constraints.
- [x] Apply migrations 001–003 against the dedicated Neon test project; nine integration tests pass.
- [ ] Repeat the integration suite against the selected deployment's PostgreSQL version and configuration.
- Choose actual database roles and apply least-privilege grants. CI verifies the event store, nonce store and worker using a non-owner role: registries and ledger are read-only except INSERT; outbox updates are limited to lease/retry/delivery columns; nonce updates are limited to replay-claim fields. Negative tests also verify that this role cannot mutate ledger records, disable sources or rewrite outbox topics.
- **Marketplace command access is not yet covered by this role.** `PostgresMarketplaceService` currently uses the same injected pool for account provisioning, offer/exchange commands and ledger writes. Its full SQL access matrix must be derived and tested before creating a marketplace runtime role; do not reuse the grants below as a complete marketplace API role.

The following is the tested minimum grant shape for the **event ingestion + nonce + outbox worker** integration role only (replace the role name; production deployments should split ingestion and worker roles where operationally practical):

```sql
GRANT USAGE ON SCHEMA public TO referral_exchange_runtime;
GRANT SELECT ON event_type_registry, evidence_source_registry, evidence_source_event_permissions TO referral_exchange_runtime;
GRANT SELECT, INSERT ON event_ledger, event_lineage TO referral_exchange_runtime;
GRANT SELECT, INSERT ON event_outbox TO referral_exchange_runtime;
GRANT UPDATE (available_at, attempts, locked_at, locked_by, lease_token, delivered_at, last_error, dead_lettered_at)
  ON event_outbox TO referral_exchange_runtime;
GRANT USAGE, SELECT ON SEQUENCE event_outbox_outbox_id_seq TO referral_exchange_runtime;
GRANT SELECT, INSERT, UPDATE (delivery_id, request_fingerprint, first_seen_at, expires_at)
  ON evidence_delivery_nonces TO referral_exchange_runtime;
```

The event-store adapter deliberately avoids row-locking immutable ledger rows or administrative registries, so those tables need no UPDATE grant. Nonce conflict resolution and Outbox claiming still use row locks, but only on the narrowly updateable operational columns.
- Wire the Outbox worker to a real idempotent consumer and monitor retry/dead-letter rates.
- Add source registry administration and secret rotation.
- Confirm subject ID type and tenancy isolation against the real account model.
- Define retention, erasure/anonymization, backup expiry and access audit policy. Append-only evidence must not become indefinite retention of unnecessary personal data.

## Abuse and fairness boundaries

Persistence makes evidence durable; it does not make the evidence truthful or the user dishonest. Provider authenticity, payload integrity and user integrity remain separate. This layer does not score, classify, KYC, restrict or ban accounts. Short early-account abuse windows can later consume trusted event timestamps, but account age, velocity and network context alone must not trigger adverse action.


See [migrations/001_event_ledger.sql](../migrations/001_event_ledger.sql), [migrations/002_hmac_and_outbox_worker.sql](../migrations/002_hmac_and_outbox_worker.sql), [migrations/003_marketplace_domain.sql](../migrations/003_marketplace_domain.sql), and [migrations/006_marketplace_runtime_support.sql](../migrations/006_marketplace_runtime_support.sql) for the current executable DDL.
