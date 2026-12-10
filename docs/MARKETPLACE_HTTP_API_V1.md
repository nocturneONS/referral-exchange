# Marketplace HTTP API v1

## Scope and status

The repository includes a framework-neutral HTTP command handler in
`packages/simulation-engine/src/marketplace-http-api.ts` and a Neon Managed Better Auth
JWT verifier in `packages/simulation-engine/src/neon-better-authenticator.ts`. The verifier
uses the branch-scoped JWKS and validates signature, issuer, audience, expiry, required
claims and JWT purpose. The API is not yet mounted or deployed as a public endpoint.

The API requires an injected `MarketplaceAuthenticator`. The Neon adapter accepts JWT
bearer tokens only; Better Auth session cookies and opaque tokens are not accepted. The
client must obtain a short-lived JWT using the Managed Better Auth SDK's `authClient.token()` method and send it as a bearer
token. See [Neon Managed Auth](NEON_MANAGED_AUTH.md) for branch configuration and wiring.
The handler never accepts an account ID, provider name or subject ID from request JSON.
A caller-provided identity field is ignored.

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

The authenticator is a security-critical adapter, not a placeholder that may accept unsigned
claims. Production deployment must fail closed if no real verifier is configured.

## Routes

Command routes use `POST` or `PATCH`, bearer authentication, `Content-Type: application/json` and an
`Idempotency-Key` header. Read routes use `GET`; public offer discovery needs no login, while
exchange history is scoped to the verified account.

| Route | Purpose | Body |
|---|---|---|
| `GET /v1/offers?programId=&limit=&offset=` | Browse active offers (public fields only) | Query parameters; default limit 20, maximum 50 |
| `GET /v1/me/exchanges?limit=&offset=` | Read the authenticated account’s exchanges | Bearer authentication; default limit 20, maximum 50 |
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
The application encryption layer and KMS/envelope-encryption integration remain outside this
handler; the API does not encrypt plaintext on behalf of callers.

## Response and error behavior

Successful responses use `{ "data": ... }` and `Cache-Control: no-store`.
Authentication failures return 401. Invalid JSON/input returns 400, unsupported content
type 415, oversized bodies 413, unknown routes 404 and unsupported methods 405. Marketplace
command failures return a generic 409 response so SQL/provider internals are not disclosed.
Operational logging and correlation IDs must be added by the hosting adapter without logging
authorization headers, request secrets or ciphertext.

## Provider callback ingress

`POST /v1/provider-callbacks` accepts JSON callbacks using these headers:

- `X-Provider-Source`: server-registered source identifier.
- `X-Provider-Timestamp`: Unix seconds; checked against the configured HMAC tolerance.
- `X-Provider-Nonce`: one-time nonce, persisted by the PostgreSQL nonce store.
- `X-Provider-Delivery`: stable provider delivery identifier for downstream idempotency.
- `X-Provider-Signature`: `sha256=` followed by the HMAC-SHA256 hex digest.

The signature covers the exact UTF-8 body bytes as `timestamp + newline + nonce + newline + deliveryId + newline + rawBody`. The handler bounds the body before parsing, rejects invalid UTF-8/JSON, authenticates before normalization, and only accepts active provider sources whose registered event allow-list permits the normalized event. The normalizer and subject resolver are injected server-side; payload fields cannot choose an internal account or event source. Exact retries are passed to the ledger idempotency check; nonce reuse with changed content is rejected. Responses are `202` with an event ID and contain no provider payload or secret.

The handler is framework-neutral and is not mounted or publicly deployed. Production still requires a secret-manager-backed resolver, PostgreSQL nonce store, configured provider registry/normalizers, rate limiting, TLS, monitoring and key rotation/revocation operations.

## Remaining integration work

1. Complete a live Neon Auth sign-in/token smoke test and verify the actual token issuer,
   audience, protected-header type and JWKS key rotation against the test branch.
2. Mount the handler in the chosen hosting runtime with TLS, request timeouts, rate limits,
   origin policy and structured redacted logs.
3. Create a dedicated application LOGIN principal, grant it membership in
   `referral_exchange_marketplace_runtime`, and verify the hosted application connects
   using that non-owner principal. The NOLOGIN group role and its column-scoped grants
   are already provisioned in the dedicated test Neon project and were exercised on an
   isolated branch with a disposable non-owner login.
4. Add envelope-encryption/KMS integration and encrypted-secret rotation; implement
   cursor pagination if marketplace scale requires it.
5. Mount the existing provider callback handler with a secret-manager-backed resolver,
   PostgreSQL nonce store, provider registry/normalizers, monitoring, key rotation and
   revocation. The framework-neutral ingress and its replay/authentication tests already exist.
6. Add deployment, integration, abuse and privacy/retention reviews before public exposure.
