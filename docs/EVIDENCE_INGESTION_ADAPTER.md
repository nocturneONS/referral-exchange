# Server-side Evidence Ingestion Adapter v0.1

## Purpose and status

This is a typed reference contract between authenticated source adapters and the in-memory Event Registry. It is not a production authentication implementation, database adapter, or provider integration. No credentials or real user data are included.

The adapter separates three questions:

1. **Source authenticity:** did this delivery come from an approved platform/provider/moderator integration?
2. **Claim integrity:** was the received payload normalized, deduplicated and preserved without silent mutation?
3. **User integrity:** does the underlying activity indicate honest or abusive conduct?

A positive answer to the first two does not establish the third. A valid provider response can faithfully report a disputed, collusive or otherwise undesirable action.

## Trust boundaries

- `EvidenceSourceAuthenticator` is a server-owned dependency. It must authenticate transport credentials (for example HMAC signatures with replay protection, mTLS identity, or an internal platform identity) and return source identity/configuration from a trusted source registry. It must not copy source ID, source type, active state or event permissions from the payload.
- `EvidenceSourceNormalizer` is source-specific and server-owned. It must parse untrusted payloads and construct a fresh allow-listed `NormalizedSourceEvidence`. Never spread arbitrary provider/client objects into normalized records.
- `EvidenceSubjectResolver` maps a source-scoped external subject reference to an internal account ID. The sender cannot choose `subjectId` directly.
- Event type/version is checked against the authenticated source allow-list before Event Registry ingestion.
- The payload digest is calculated server-side from canonical normalized evidence using SHA-256. Caller-supplied digest, verification flags, source labels and subject IDs are ignored.
- Authenticated `sourceId` is carried as a first-class field. The in-memory reference model and PostgreSQL constraints scope idempotency and source-record uniqueness to that source identity, not merely the broad `EventSource` category.
- Raw credentials and arbitrary raw payload fields are not written to the ledger.

## API

`ingestAuthenticatedEvidence(dependencies, request)` performs:

1. authenticate delivery;
2. resolve source-specific normalizer;
3. normalize into a strict allow-listed envelope;
4. validate event type/version permission;
5. resolve subject identity server-side;
6. calculate canonical SHA-256 digest;
7. namespace idempotency/source-record keys;
8. append through Event Registry.

The adapter deliberately does not assign `provider_verified`, `mutual_confirmation`, reputation, trust, fraud labels or moderation outcomes. Those require separate, explicit domain-specific evidence and review.

## Required production implementation

Before production use, replace the injected reference callbacks with concrete, audited services:

- source registry with tenant/source IDs, status, permitted event versions, key rotation and revocation;
- signature verification over the exact raw request bytes, timestamp tolerance, nonce/replay protection and constant-time MAC comparison, or mTLS/service identity;
- per-provider schema validation and allow-list normalization;
- authenticated subject-reference mapping with tenant isolation;
- durable PostgreSQL transaction using unique constraints for source-scoped idempotency and source record identity;
- transactional outbox, retry policy, rate limits, monitoring and integrity alerts;
- secret storage/rotation, audit access controls, retention and deletion/anonymization workflows.

The repository now includes an HMAC-SHA256 authenticator reference implementation in `hmac-authenticator.ts`. The request signature format is `sha256=<hex>`; the MAC covers `timestamp + newline + nonce + newline + deliveryId + newline + rawBody`. It binds the parsed payload to those raw bytes; enforces timestamp tolerance; compares MACs with `timingSafeEqual`; and delegates nonce claims to a durable store. The asynchronous authenticator is supported by `ingestAuthenticatedEvidenceAsync`; the synchronous in-memory ingestion API intentionally remains synchronous. `PostgresEvidenceNonceStore` allows only an identical retry (same source, nonce, delivery ID and body fingerprint) to pass through to downstream idempotency; reusing a nonce with different content is rejected.

This is still not a turnkey production deployment: the HTTP adapter must preserve exact raw request bytes, source configuration and secrets must be provisioned, the secret resolver must use a real secret manager, and migration `002_hmac_and_outbox_worker.sql` must be applied and integration-tested. Do not log signatures, secrets or raw payloads.

## Abuse and fairness safeguards

- Activity volume, acceleration, IP/device/network proximity and KYC status are not converted into positive or negative reputation here.
- Cross-account correlation IDs must be generated only by a separate trusted correlation process; this adapter never accepts them from payloads.
- A provider-authenticated event is not proof that the subject acted honestly or that two identities are independent.
- Corrections and reversals remain append-only events; the original event is not rewritten.
- This module does not request KYC, restrict accounts, rank users or ban anyone.
- Short early-account abuse windows should be evaluated with authenticated event timing, but raw activity volume or account age alone must not trigger adverse action.

## Test coverage

The regression tests cover unauthenticated/inactive sources, event allow-list enforcement, spoofed source/subject/verification fields, unresolved identity mapping, malformed normalized evidence, idempotent delivery, conflicting replay and source-ID namespacing.

These are contract tests over injected trusted callbacks, not a penetration test of a real HMAC/mTLS implementation.
