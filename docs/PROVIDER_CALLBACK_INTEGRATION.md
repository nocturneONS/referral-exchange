# Provider callback integration — readiness and activation gates

## Current state

The repository contains a framework-neutral callback handler
(`packages/simulation-engine/src/provider-callback-http-api.ts`), an HMAC-SHA256
authenticator (`hmac-authenticator.ts`), PostgreSQL nonce storage
(`postgres-evidence-nonce-store.ts`), and the asynchronous evidence-ingestion
pipeline (`evidence-ingestion.ts`). The handler is deliberately **not mounted**
in the Cloudflare Worker.

Do not expose a generic callback route until a provider has been selected and
its identity mapping, secret resolution, and payload normalizer are configured.
A valid HMAC proves possession of a provider secret; it does not prove that a
provider account reference belongs to a particular Referral Exchange account,
nor that a provider payload means an exchange was completed.

## Required server-side adapters

For each provider, implement and review all of the following:

1. **Source registry** — resolve `x-provider-source` to an active
   `evidence_source_registry` row, require `source_type = 'provider'` and
   `auth_method = 'hmac_sha256'`, and load only that source's explicit
   `evidence_source_event_permissions`. Unknown, inactive, or disallowed
   sources fail closed.
2. **Secret resolver** — resolve the registry's `secret_ref` using a dedicated
   Cloudflare secret binding or a managed secret store. Raw key material must
   never be stored in PostgreSQL, repository files, logs, or callback responses.
   A database row containing a secret reference is not itself a secret manager.
3. **Subject resolver** — map the provider's external account/customer reference
   to one internal account using the asynchronous
   `PostgresProviderSubjectResolver`. Migration
   `010_provider_subject_mappings.sql` stores only a provider-scoped HMAC-SHA256
   digest of the external reference, not the raw identifier. The resolver also
   requires an active provider source, active mapping and active internal account.
   Unknown, revoked, locked, closed or ambiguous mappings fail closed. Mapping
   creation/revocation is intentionally not exposed to callbacks or the runtime
   role; it must be an operator-controlled workflow. Do not accept `subjectId`,
   `accountId`, `actorId`, or verification flags from callback payloads.
4. **Provider normalizer** — validate the provider's actual documented payload
   schema and map only verified facts into the allow-listed event type/version.
   Do not infer `exchange.completed` from a generic status string without
   provider-specific semantics, finality rules, reversal handling, and a stable
   provider record ID.
5. **Normalizer registry** — register an explicit normalizer for each configured
   source ID using `ProviderNormalizerRegistry`. There is no default/fallback
   normalizer; an authenticated source without a dedicated adapter is rejected.
   Each normalizer must validate the provider's actual documented schema.
6. **Durable ingestion** — use the existing PostgreSQL event store and nonce
   store. The database independently rechecks source status and event
   permissions. Keep event insertion and outbox creation in the same
   transaction. The async ingestion path now supports database-backed subject
   resolution without changing the synchronous in-memory reference API.

## Callback wire protocol currently implemented

The current handler accepts only `POST /v1/provider-callbacks` with
`Content-Type: application/json`. Required headers:

- `x-provider-source`: configured provider source ID
- `x-provider-timestamp`: Unix timestamp in seconds (10 digits)
- `x-provider-nonce`: unique nonce
- `x-provider-delivery`: stable delivery ID
- `x-provider-signature`: `sha256=<64 hex characters>`

The signature is HMAC-SHA256 over the exact UTF-8 request body and the
following newline-delimited prefix:

```text
timestamp + "\\n" + nonce + "\\n" + deliveryId + "\\n" + rawBody
```

The authenticator enforces a five-minute timestamp tolerance by default,
compares signatures in constant time, checks the parsed payload against the
signed raw body, and claims the nonce in PostgreSQL. Exact retries may proceed
to event-store idempotency; a nonce reused with different content is rejected.
The HTTP handler enforces JSON content type and a bounded request body.

## Before mounting a provider route

- Choose the first provider and obtain its official webhook documentation.
- Confirm signature canonicalization, timestamp semantics, retry policy,
  delivery-ID stability, event finality, and reversal/refund behavior.
- Provision a separate random mapping key (at least 32 bytes) as a Worker secret.
  It must be different from all provider HMAC secrets and the referral-encryption
  key. Never store it in source control or the database.
- Build a controlled operator workflow to insert/revoke mappings. Provisioning
  tooling must calculate `providerSubjectReferenceDigest(mappingKey, sourceId,
  subjectReference)` and insert only the resulting digest, source ID and internal
  account UUID. Never expose this write capability to provider callbacks.
- Design and audit account-linking, duplicate-account conflict and unlink/revoke
  procedures before mapping real users.
- Define how each provider secret is provisioned, rotated, and revoked without
  putting raw values in the database.
- Add a provider-specific normalizer and fixtures from documented sample
  payloads; include malformed, duplicate, stale, reversed, and unknown-account
  cases.
- Add database grants for the exact adapter queries and tests proving the
  runtime role cannot alter provider configuration or mappings.
- Test the full signed callback through the Worker against a dedicated test
  database, including replay and cross-account isolation.
- Only then mount a route and separately approve any public deployment.

## Security boundary

The current generic handler returns a generic authentication error and does
not disclose HMAC material. The Worker currently mounts only the Marketplace
API; this is intentional. Do not change that boundary by accepting arbitrary
provider callbacks before the provider-specific adapters and database controls
above exist.

No provider has been selected in this project yet. Consequently, this document
does not invent a vendor schema, secret name, callback URL, or event mapping.


## Provider subject mapping implementation

The repository now includes `ProviderNormalizerRegistry`,
`PostgresProviderSubjectResolver` and migration
`010_provider_subject_mappings.sql`. The table has a provider-scoped primary
key over `(source_id, external_subject_digest)`; the runtime role receives
SELECT only. Raw provider account references are converted to a keyed
HMAC-SHA256 digest using a dedicated mapping key. The resolver joins the active
provider registry and active platform account, rejects ambiguous results, and
returns no match for revoked or inactive records.

The resolver is implemented and unit-tested but is not yet wired into the
Cloudflare Worker. Migration 010 is committed to the feature branch only and
has **not** been applied to Neon. Applying it requires separate explicit
approval. A future provisioning utility and provider-specific normalizers are
still required before a provider can be activated.


## Trusted mapping provisioning utility

The repository includes `scripts/provision-provider-subject-mapping.ts` for
controlled operator provisioning. It reads a single JSON object from stdin
(`sourceId`, `subjectReference`, `accountId`), computes the same
source-scoped HMAC digest as the resolver, verifies that both the provider
source and target account are active, and inserts only the digest. The raw
subject reference is never written to PostgreSQL or printed.

Set `DATABASE_URL` to a trusted operator connection and
`PROVIDER_SUBJECT_MAPPING_KEY` to the dedicated mapping key (at least 32
UTF-8 bytes). This key must match the Worker's resolver key and must not be a
provider HMAC secret or the referral-encryption key. Do not put either value in
source control, command arguments, or chat. Apply migration 010 first through
the separately approved database migration process.

The command is dry-run by default and rolls back after validation. Only an
explicit `--apply` commits the mapping. Use a secure input pipe rather than
typing a real provider subject into shell history. Example shape (with values
supplied from a protected local source):

```sh
npm run provision:provider-mapping < /secure/path/mapping-input.json
npm run provision:provider-mapping -- --apply < /secure/path/mapping-input.json
```

The input file contains a raw provider reference and must be protected and
deleted according to the operator's data-handling policy after use. The tool
does not support overwriting, reassigning, or revoking an existing mapping;
those actions require a separately reviewed workflow. The provisioner has not
been run against Neon, and migration 010 remains unapplied.


## Mapping revocation

Use `scripts/revoke-provider-subject-mapping.ts` to revoke a mapping without
deleting its digest or exposing the raw provider reference. It accepts
`sourceId` and `subjectReference` through stdin, calculates the same keyed
digest, locks the matching row, and changes only an active mapping to
`revoked` while updating `updated_at`. Missing mappings fail closed;
already-revoked mappings are a no-op. The default is dry-run; commit requires
`npm run revoke:provider-mapping -- --apply`.

Both provisioning and revocation require a trusted operator database
connection with write privileges. The application runtime role is deliberately
read-only for this table. Run these tools only after migration 010 has been
approved and applied, and keep the raw subject input in a protected local
channel rather than shell history. Revocation is a status transition, not a
hard delete, preserving the mapping record for audit and preventing accidental
reuse of the same provider subject.
