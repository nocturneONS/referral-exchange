# PostgreSQL event ledger — proposed production schema

## Status

Design proposal only. The current `EventRegistry` is an in-memory reference model. This SQL is not applied to any database and must be reviewed against the eventual account model, provider contracts, privacy policy and operational workload before migration.

## Design goals

- Durable append-only event history with server-generated UUIDs.
- Unique idempotency and source-record constraints enforced by PostgreSQL, not only application code.
- Versioned allow-list for event types and registry-assigned evidence domains.
- Explicit lineage and correction links without rewriting historical rows.
- Minimal event data: identifiers, timestamps, source references and digests rather than unnecessary personal payloads.

## Proposed DDL

```sql
CREATE TABLE event_type_registry (
  event_type text NOT NULL,
  event_version integer NOT NULL CHECK (event_version > 0),
  evidence_domain text NOT NULL CHECK (evidence_domain IN (
    'exchange_behavior', 'exchange_integrity', 'referral_integrity',
    'account_lifecycle', 'account_integrity'
  )),
  correction_allowed boolean NOT NULL DEFAULT true,
  active boolean NOT NULL DEFAULT true,
  PRIMARY KEY (event_type, event_version),
  UNIQUE (event_type, event_version, evidence_domain)
);

CREATE TABLE event_ledger (
  event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_id text NOT NULL,
  actor_id text,
  event_type text NOT NULL,
  event_version integer NOT NULL,
  evidence_domain text NOT NULL,
  source text NOT NULL CHECK (source IN ('platform', 'provider', 'moderator', 'migration')),
  source_record_id text NOT NULL,
  idempotency_key text NOT NULL,
  content_fingerprint bytea NOT NULL,
  payload_digest text NOT NULL,
  payload_ref text,
  occurred_at timestamptz NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  corrects_event_id uuid REFERENCES event_ledger(event_id) ON DELETE RESTRICT,
  schema_version integer NOT NULL DEFAULT 1 CHECK (schema_version > 0),
  FOREIGN KEY (event_type, event_version, evidence_domain)
    REFERENCES event_type_registry(event_type, event_version, evidence_domain),
  UNIQUE (source, idempotency_key),
  UNIQUE (source, source_record_id),
  CHECK (corrects_event_id IS NULL OR corrects_event_id <> event_id)
);

CREATE INDEX event_ledger_subject_time_idx
  ON event_ledger (subject_id, occurred_at DESC, event_id);
CREATE INDEX event_ledger_type_time_idx
  ON event_ledger (event_type, occurred_at DESC);

CREATE TABLE event_lineage (
  event_id uuid NOT NULL REFERENCES event_ledger(event_id) ON DELETE RESTRICT,
  upstream_event_id uuid NOT NULL REFERENCES event_ledger(event_id) ON DELETE RESTRICT,
  PRIMARY KEY (event_id, upstream_event_id),
  CHECK (event_id <> upstream_event_id)
);
CREATE INDEX event_lineage_upstream_idx ON event_lineage (upstream_event_id);
```

The registry table should be seeded through reviewed migrations. Runtime ingestion roles should have read access to active definitions but no permission to change registry rows. Historical definitions must remain available after deactivation.

## Required transactional ingestion algorithm

1. Authenticate the source adapter and validate its event type/version against the registry.
2. Canonicalize the accepted envelope server-side and compute a cryptographic content fingerprint. Do not trust a caller-provided fingerprint.
3. Begin a transaction. Attempt the insert with the source-scoped idempotency key.
4. On unique conflict, fetch the existing row under the relevant unique key. If the canonical fingerprint matches, return that existing event. If not, reject and emit an operational integrity alert.
5. Apply the same compare-and-return rule for `(source, source_record_id)`; the source record cannot silently be rebound to a different subject or content.
6. Insert lineage rows only after verifying that all upstream events exist and belong to the same evaluated subject unless a separately reviewed cross-subject event type explicitly permits otherwise.
7. Commit the event and lineage rows together. Publish downstream work through a transactional outbox written in the same transaction.

Concurrent deliveries must rely on database unique constraints and transaction retry/lookup logic; an in-memory pre-check is not sufficient.

## Append-only enforcement

Use a database trigger to reject UPDATE and DELETE on `event_ledger`, `event_lineage` and historical registry definitions. Grant the application ingestion role INSERT and SELECT only on ledger tables. A narrowly scoped migration/retention role may have separately audited privileges.

Corrections, reversals and provider retractions are new events linked to the prior record. A correction does not erase or mutate the original evidence. Enforce correction eligibility in the trusted ingestion service and add a database-side validation trigger if the threat model requires defense in depth.

## Trust boundaries and privacy

- The client cannot choose `event_id`, `recorded_at`, `evidence_domain`, `content_fingerprint` or verified campaign correlation IDs.
- Provider adapters must validate signatures or authenticated API responses where supported and record source identity.
- Do not use shared IP, device, household or geography as proof of campaign membership.
- Keep sensitive referral/account details outside the ledger where possible; use opaque references and digests.
- Define retention and deletion workflows before production. Append-only does not mean retaining personal data forever: minimize, segregate, expire or irreversibly anonymize personal payloads under an approved policy while preserving only legally justified audit metadata.
- Restrict raw ledger access, encrypt backups, audit reads of sensitive references and test restore/replay.

## Operational risks to test

- Concurrent duplicate deliveries and unique-conflict retries.
- Provider replays with changed payloads.
- Source record IDs reused across provider tenants or event types.
- Out-of-order events and late corrections.
- Missing upstream events, lineage cycles and cross-subject dependencies.
- Registry version deactivation and historical replay.
- Retention, subject erasure/anonymization and backup expiry.
- Outbox retry without duplicate downstream feature generation.

## Relationship to early-account abuse controls

This ledger supplies reliable facts and event timing; it does not itself classify abuse or impose penalties. The first operational cohort to evaluate should cover the short period after account creation, because a fast abuse loop can realize value before long-term reputation signals mature. Account age and raw activity volume must not independently trigger adverse action.
