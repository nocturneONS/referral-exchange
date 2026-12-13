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
   to one internal account using a reviewed, provider-scoped mapping. Do not
   accept `subjectId`, `accountId`, `actorId`, or verification flags from the
   callback payload as authoritative identity. Unknown or ambiguous mappings
   must be rejected.
4. **Provider normalizer** — validate the provider's actual documented payload
   schema and map only verified facts into the allow-listed event type/version.
   Do not infer `exchange.completed` from a generic status string without
   provider-specific semantics, finality rules, reversal handling, and a stable
   provider record ID.
5. **Durable ingestion** — use the existing PostgreSQL event store and nonce
   store. The database independently rechecks source status and event
   permissions. Keep event insertion and outbox creation in the same
   transaction.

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
- Design a provider-scoped external-identity mapping with unique constraints
  and a controlled account-linking workflow.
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
