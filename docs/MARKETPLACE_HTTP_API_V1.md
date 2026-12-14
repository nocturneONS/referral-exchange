# Marketplace HTTP API v1

## Scope and status

The repository includes a framework-neutral HTTP command handler in
`packages/simulation-engine/src/marketplace-http-api.ts` and a Neon Managed Better Auth
JWT verifier in `packages/simulation-engine/src/neon-better-authenticator.ts`. The handler
is mounted in the isolated test Cloudflare Worker:

`https://referral-exchange-api-test.psz3ola4.workers.dev`

The live test flow has been verified from the browser: Neon Auth issues a short-lived JWT,
the Worker validates it using the E2E branch JWKS, provisions/resolves the internal account
and returns the authenticated account's exchange data. The Worker connects through
Cloudflare Hyperdrive to the isolated Neon E2E branch using the dedicated
`referral_exchange_app_test` login role. This is a test deployment, not a production launch.

The Neon adapter accepts JWT bearer tokens only; Better Auth session cookies and opaque
tokens are not accepted. The client obtains a short-lived JWT from the Neon SDK and sends
it as a bearer token. See [Neon Managed Auth](NEON_MANAGED_AUTH.md) for branch configuration
and wiring. The handler never accepts an account ID, provider name or subject ID from
request JSON. A caller-provided identity field is rejected as an unsupported field.

## Security boundary

- Authentication happens before any account is provisioned.
- The internal account is resolved from the verified `(authProvider, subjectId)` pair.
- The account ID used by every marketplace command comes from that server-side mapping.
- Every command requires an `Idempotency-Key` header (8–200 characters).
- JSON bodies are capped at 32 KiB by default; configurable maximum is 1 KiB–256 KiB.
- Referral URLs and codes are accepted only as base64-encoded ciphertext plus a key reference.
  Plaintext referral secrets are never accepted by this API.
- Provider secrets, SQL diagnostics and token-validation details are not returned to callers.
- The API does not expose database tables or accept actor/account IDs from clients.
- Offer lifecycle commands include publish, pause and close. The API does not implement payments, settlement or KYC.
- Provider callbacks use a separate signed ingress route; callback identity and subject mapping are server-controlled.
- The deployed test Worker uses a dedicated non-owner application login, not the database owner.

The authenticator is a security-critical adapter, not a placeholder that may accept unsigned
claims. Deployment must fail closed if no real verifier is configured.

## Routes

Command routes use `POST` or `PATCH`, bearer authentication, `Content-Type: application/json`
and an `Idempotency-Key` header. Read routes use `GET`. Discovery is public: anonymous requests receive the full active set; when a valid optional bearer token is supplied, the backend excludes providers already present in the viewer's My Referrals. Exchange history remains scoped to the verified account.

| Route | Purpose | Body |
|---|---|---|
| `GET /v1/offers?programId=&limit=&offset=` | Browse active offers; optional bearer identity enables My Referrals exclusion | Query parameters; default limit 20, maximum 50; invalid supplied bearer token returns 401 |
| `GET /v1/directory/referrals?q=&country=&provider=&category=&limit=&offset=` | Browse published catalog referrals; optional bearer identity applies the same provider exclusion | Query parameters; default limit 20, maximum 50 |
| `GET /v1/directory/referrals/:referralId` | Read a published catalog referral; the same My Referrals exclusion applies to direct detail requests | Optional bearer identity; excluded providers return 404 |
| `GET /v1/me/exchanges?limit=&offset=` | Read the authenticated account’s exchanges | Bearer authentication; default limit 20, maximum 50 |
| `GET /v1/me/exchanges/:exchangeId/referral` | Reveal decrypted referral data to either exchange participant after the exchange is accepted, in progress or completed | Bearer authentication; exchange must belong to the authenticated owner or requester; `Cache-Control: no-store` |\n| `POST /v1/me/encrypt-referral` | Encrypt a referral URL and/or code using the Worker-held AES-GCM key | `referralUrl` (HTTPS only), `referralCode`; authenticated; returns ciphertext and key reference |
| `POST /v1/offers` | Create a draft offer | `programId`, `title`, optional `description`, `rewardSummary`, `referralUrlCiphertext`, `referralCodeCiphertext`, `encryptionKeyRef` |
| `PATCH /v1/offers/:offerId` | Edit owned offer title, description or reward summary | At least one of `title`, `description`, `rewardSummary` |
| `POST /v1/offers/:offerId/publish` | Publish an owned draft/paused offer | `{}` |
| `POST /v1/offers/:offerId/pause` | Pause an owned active offer | `{}` |
| `POST /v1/offers/:offerId/close` | Permanently close an owned draft/active/paused offer | `{}` |
| `POST /v1/offers/:offerId/exchanges` | Request an exchange for an active offer | `{}` |
| `POST /v1/exchanges/:exchangeId/accept` | Offer owner accepts request | `{}` |
| `POST /v1/exchanges/:exchangeId/start` | Participant starts accepted exchange | `{}` |
| `POST /v1/exchanges/:exchangeId/cancel` | Participant cancels an allowed open state | `{}` |
| `POST /v1/exchanges/:exchangeId/dispute` | Participant disputes an in-progress/completed exchange | `{}` |

Ciphertext fields must contain canonical base64 encoding of non-empty ciphertext bytes.
The Worker exposes an authenticated encryption endpoint and holds the AES-GCM key as a
non-exportable secret binding. Encryption uses a random 96-bit IV and field-specific
additional authenticated data. The key is not returned to clients. Key rotation and
envelope-encryption/KMS integration remain future hardening work. A referral offer with
encrypted referral data is required before it can be published.

## My Referrals discovery rule

Both `/v1/offers` and `/v1/directory/referrals` resolve an optional bearer token on the server.
The client never supplies an account ID. If no Authorization header is present, discovery is
anonymous and returns all otherwise eligible active/published entries. If a bearer token is
present, it must verify successfully; an invalid token returns 401 rather than silently falling
back to anonymous access.

For an authenticated viewer, SQL excludes every provider represented in
`account_referral_provider_memberships`. The projection currently unions owner/provider
membership from `referral_offers` and `public_referrals`, including draft, paused and
moderation states. Exclusion is provider-wide, so all programs and market variants of that
provider are omitted. The predicate is applied before ordering and pagination, and direct
catalog detail reads apply the same predicate to prevent URL-based bypasses.

Migrations `019_my_referrals_provider_memberships.sql` and `020_canonical_my_referrals.sql`
are additive and were applied on the dedicated E2E Neon branch `referral-exchange-e2e-20261211`
on 2026-12-14. Migration 020 creates the canonical `referral_entries` model, optional
`marketplace_listings`, legacy-source mappings, provider URL-rule registry and validation audit
tables. It backfilled 8 legacy entries, 8 source mappings and 8 Exchange listings with 0 unresolved
mapping issues. All 6 existing exchanges still join to their original `referral_offers.offer_id`
through `marketplace_listings.legacy_offer_id`. Existing ciphertext was copied byte-for-byte;
no plaintext was read. The E2E Worker is deployed and anonymous HTTP smoke tests pass. The API
handlers still use the legacy write/read paths; canonical-entry commands and automated URL
validation are the next backend implementation stage. Production was not changed.

## Response and error behavior

Successful responses use `{ "data": ... }` and `Cache-Control: no-store`.
Authentication failures return 401. Invalid JSON/input returns 400, unsupported content
type 415, oversized bodies 413, unknown routes 404 and unsupported methods 405. Marketplace
command failures return a generic 409 response so SQL/provider internals are not disclosed.
The hosting adapter must not log authorization headers, request secrets or ciphertext.

## Provider callback ingress

`POST /v1/provider-callbacks` is specified and implemented as a framework-neutral handler,
but it is not mounted in the test Worker yet. It accepts JSON callbacks using these headers:

- `X-Provider-Source`: server-registered source identifier.
- `X-Provider-Timestamp`: Unix seconds; checked against the configured HMAC tolerance.
- `X-Provider-Nonce`: one-time nonce, persisted by the PostgreSQL nonce store.
- `X-Provider-Delivery`: stable provider delivery identifier for downstream idempotency.
- `X-Provider-Signature`: `sha256=` followed by the HMAC-SHA256 hex digest.

The signature covers the exact UTF-8 body bytes as
`timestamp + newline + nonce + newline + deliveryId + newline + rawBody`. The handler
bounds the body before parsing, rejects invalid UTF-8/JSON, authenticates before normalization,
and only accepts active provider sources whose registered event allow-list permits the
normalized event. The normalizer and subject resolver are injected server-side; payload
fields cannot choose an internal account or event source. Exact retries are passed to the
ledger idempotency check; nonce reuse with changed content is rejected. Responses are
`202` with an event ID and contain no provider payload or secret.

Mounting this route still requires a secret-manager-backed resolver, PostgreSQL nonce store,
configured provider registry/normalizers, rate limiting, monitoring and key rotation/revocation
operations.

## Remaining integration work

1. Add the application-side envelope-encryption/KMS integration and encrypted-secret
   rotation. Until then, the API accepts ciphertext but does not create it.
2. Add request timeouts, rate limiting, structured redacted logs, correlation IDs and
   operational monitoring to the Worker adapter.
3. Mount and configure the provider callback handler with its secret resolver, PostgreSQL
   nonce store, provider registry and normalizers.
4. Add cursor pagination if marketplace scale requires it.
5. Complete adversarial and privacy/retention reviews before any production exposure.
6. Keep the current Neon branch and Cloudflare Worker isolated for testing; production
   resources and migration are a separate future milestone.
