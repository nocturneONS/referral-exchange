# Marketplace domain foundation

## Status

Migration `003_marketplace_domain.sql` defines the first relational marketplace model. It has been applied by the Neon integration CI job together with migrations 001 and 002. The integration suite currently verifies account/offer/exchange creation, ownership consistency, participant separation, duplicate open-request prevention, lifecycle timestamps, invalid transitions, and provider-attribution beneficiary matching.

This is a schema foundation, not a deployed marketplace. A framework-neutral authenticated HTTP command handler and route tests now exist; there is no deployed public endpoint, real end-user identity-provider verifier, UI, payment processing, settlement, or live provider callback ingress. See [Marketplace HTTP API v1](MARKETPLACE_HTTP_API_V1.md).

## Core entities

- **Account** — internal UUID mapped to a unique external authentication subject. The schema stores a public handle and display name, not email, phone, legal name or KYC documents.
- **Referral program** — canonical provider/program key pair and lifecycle status.
- **Referral offer** — an account-owned offer within a program. Referral URL/code fields are ciphertext only; the application must envelope-encrypt them and store a key reference. No plaintext referral secret should be persisted.
- **Exchange** — request between two distinct accounts for a specific offer. Owner identity must match the offer owner. A partial unique index prevents one requester from opening multiple simultaneous requests against the same offer.
- **Referral attribution** — provider-sourced attribution evidence attached to one exchange and its requester. It references a provider evidence source and a referral-integrity event in the append-only ledger.
- **Exchange event link** — joins event-ledger evidence to the account participant and role in an exchange, validating that the event subject matches that participant.

## Exchange lifecycle

`requested → accepted → in_progress → completed`

Alternative paths:
- `requested → cancelled`
- `accepted → cancelled`
- `in_progress → disputed`
- `in_progress → cancelled`
- `completed → disputed → completed`
- `completed → disputed → reversed`
- `completed → reversed`

The database stamps lifecycle timestamps when a transition is accepted. Invalid state transitions are rejected. The event ledger remains the append-only audit record. `PostgresMarketplaceService` updates the domain projection, appends the corresponding ledger event and creates the outbox record in one database transaction.

## Important boundaries

- A user confirmation is not provider verification. `verifyProviderAttribution` requires a matching event of type `referral.attribution_verified`, from the same active provider source, for the exchange requester.
- The service supports command idempotency keyed by actor and caller-supplied idempotency key. Reusing a key with different command content is rejected.
- Offer publication requires an active program and at least one encrypted referral URL/code plus an encryption-key reference. The service never accepts plaintext referral secrets.
- A valid provider attribution proves only the attribution claim described by that provider. It does not prove that the account is honest or that the exchange was high quality.
- No reputation score, trust transfer, KYC decision, automatic moderation or ban is derived by this schema.
- The schema intentionally does not store raw authentication credentials, KYC artifacts, plaintext referral URLs/codes, IP addresses or device fingerprints.
- Account closure, privacy retention, erasure/anonymization and legal retention policy still require a dedicated design.
- Database roles and API authorization are not yet provisioned for application use. Never expose these tables directly to untrusted clients.

## Implementation status

- `migrations/004_marketplace_commands.sql` adds per-actor command idempotency and tightens provider attribution evidence checks, including source-ID and event-type matching plus allowed attribution status transitions.
- `PostgresMarketplaceService` implements idempotent account provisioning from a verified provider subject, transactional offer creation/publication and exchange request/accept/start/cancel/dispute actions. A provider verification event is required to complete an exchange; a self-reported completion is not enough.
- Each successful command writes its domain projection, append-only ledger event and outbox record in the same transaction. Failed commands roll back all three.
- Referral URLs/codes are supplied to the service only as ciphertext (`Buffer`) plus a key reference. Encryption and key management remain the responsibility of an application-side KMS/envelope-encryption adapter.

## Remaining implementation steps

1. Integrate the HTTP handler with a real authentication provider and ensure only verified server-side claims can call it; add marketplace application authorization roles.
2. Add offer edit/pause/close and encrypted-secret rotation services.
3. Implement authenticated provider callback ingress, source secret management and replay-protected mapping to provider evidence events.
4. Add outbox consumer, retry monitoring and dead-letter operations.
5. Add policy audit records, retention/erasure controls, public API and abuse/fairness tests before any public rollout.
