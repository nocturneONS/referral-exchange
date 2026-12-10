# Marketplace domain foundation

## Status

Migration `003_marketplace_domain.sql` defines the first relational marketplace model. It has been applied by the Neon integration CI job together with migrations 001 and 002. The integration suite currently verifies account/offer/exchange creation, ownership consistency, participant separation, duplicate open-request prevention, lifecycle timestamps, invalid transitions, and provider-attribution beneficiary matching.

This is a schema foundation, not a deployed marketplace. There is no public API, end-user authentication integration, UI, payment processing, settlement, or live provider callback ingress.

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

The database stamps lifecycle timestamps when a transition is accepted. Invalid state transitions are rejected. The event ledger remains the append-only audit record; domain tables are mutable projections and must be updated atomically with the corresponding event by a future application service.

## Important boundaries

- A user confirmation is not provider verification. Attribution is initially `received`; a trusted provider event is required for verification by the future service.
- A valid provider attribution proves only the attribution claim described by that provider. It does not prove that the account is honest or that the exchange was high quality.
- No reputation score, trust transfer, KYC decision, automatic moderation or ban is derived by this schema.
- The schema intentionally does not store raw authentication credentials, KYC artifacts, plaintext referral URLs/codes, IP addresses or device fingerprints.
- Account closure, privacy retention, erasure/anonymization and legal retention policy still require a dedicated design.
- Database roles and API authorization are not yet provisioned for application use. Never expose these tables directly to untrusted clients.

## Next implementation steps

1. Add server-side account provisioning from a verified authentication-provider subject.
2. Add offer create/update/publish/pause/close services with ownership checks and safe referral-secret encryption.
3. Add exchange request/accept/start/complete/dispute/cancel services that write event-ledger records and domain projections in one transaction.
4. Add provider callback ingestion that authenticates raw payloads, resolves the provider source and writes attribution events before updating attribution projections.
5. Add policy audit records, retention controls, API authorization and abuse/fairness tests before any public rollout.
