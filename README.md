# Referral Exchange — Trust Laboratory

Synthetic-data laboratory for developing and red-teaming a reputation and trust system before marketplace integration.

## Current milestones

### Milestone 1.1 — Simulation foundation
- TypeScript npm workspace, validated synthetic account model and deterministic population generator.
- Default population: 500 accounts (25 founding cohort + 475 newcomers).

### Milestone 1.2 — Simulation runner and event replay
- Deterministic baseline exchange generator, append-only event store, replay integrity checks and JSON/Markdown exports.
- CLI and GitHub Actions execution with downloadable experiment artifacts.

### Milestone 1.3 — Attack scenario library
- Seven reproducible scenarios: trusted hub, closed ring, Sybil cluster, KYC collusion, repeated pair, distributed network and organic control.
- Hidden controller/campaign truth is isolated in an analyst-only oracle object; observable events do not contain scenario labels or controller metadata.

### Milestone 1.4 — Network metrics and experiment matrix
- Undirected relationship graph with isolated nodes, degrees, connected components, clustering, repeat-pair share and account activity concentration.
- Seven-scenario matrix with identical population, seed and exchange count for comparable outputs.
- Separate analyst-only oracle summary; metrics receive only accounts and exchanges.

### Milestone 1.5 — Feature extraction contract
- Versioned account-level features for maturity, velocity, outcomes, counterparty concentration, reciprocity and graph structure.
- Directional initiator data for newly generated synthetic exchanges; legacy data explicitly reports missing direction coverage.
- Oracle, cohort and archetype labels excluded from feature extraction.
- Trust influence and independent identity count deferred until their source systems exist.

### Milestone 1.6 — Detection baseline and graduated enforcement
- Descriptive per-group feature distributions, standardized mean differences, Cliff's delta and histogram overlap.
- Evaluation-only labels are isolated from feature extraction; no classifier, guessed threshold, reputation score or automatic ban.
- Repeated independent behavioral signals may request KYC; persistent signals after verification or recurrence may go to human moderation.
- Shared counterparties and small networks are informational context only and never trigger enforcement alone.
- The project does not infer family, friendship, household or workplace relationships.
- KYC verifies identity, not honesty. Failed KYC alone is not proof of fraud.
- Human decisions are auditable; bans require a written reason and an appeal path.

### Milestone 1.10 — Admission pathway study
- Compare open access with recommendation/referral admission paths.
- Separate sender attestation from provider-verifiable referral attribution.
- Keep evaluation labels out of admission decisions; no production gate selected.

See [Admission Pathways](docs/ADMISSION_PATHWAYS.md).

### Milestone 2 — Trust Engine v0.1
- Deterministic evidence-routing API resolves behavioral observations from ledger event IDs and enforces subject ownership.
- Correlated evidence is conservatively deduplicated; network and activity velocity remain context-only.
- Routes cases to normal, enhanced monitoring, verification request or human review; no fraud probability, reputation score or automatic ban.
- See [Trust Engine v0.1](docs/TRUST_ENGINE_V0_1.md).
- A separate descriptive reputation evidence profile reports verified/mutual completions, disputes, reversals, recency and partner concentration without calculating a score or applying penalties; see [Reputation Evidence Profile](docs/REPUTATION_EVIDENCE_PROFILE.md).
- An independent reliability evidence profile reports provenance, confirmation consistency, source completeness, dispute outcomes, reversals, ingestion delay and corrections with explicit denominators; it does not calculate a score or impose penalties. See [Reliability Evidence Profile](docs/RELIABILITY_EVIDENCE_PROFILE.md).
- A Trust Evidence Report presents reputation and reliability side by side for the same subject and evaluation time, preserving separate denominators and explicitly producing no combined score, rank or enforcement decision. See [Trust Evidence Report](docs/TRUST_EVIDENCE_REPORT.md).
- A server-side evidence ingestion adapter separates source authentication, allow-listed normalization and internal subject mapping. Its async path can feed the PostgreSQL EventStore. See [Evidence Ingestion Adapter](docs/EVIDENCE_INGESTION_ADAPTER.md) and [PostgreSQL Event Ledger](docs/POSTGRES_EVENT_LEDGER_SCHEMA.md).

### Marketplace domain foundation

Migrations `003_marketplace_domain.sql` and `004_marketplace_commands.sql` add the marketplace schema and transactional command service: offer creation/publication, exchange request/accept/start/cancel/dispute and provider-confirmed completion. Commands use database idempotency records and append Event Ledger events plus outbox messages in the same transaction. Referral secrets are accepted only as ciphertext with a key reference. This is a backend reference service, not a deployed public API or production marketplace. See [Marketplace Domain](docs/MARKETPLACE_DOMAIN.md), [Marketplace HTTP API v1](docs/MARKETPLACE_HTTP_API_V1.md) and [PostgreSQL Marketplace Runtime Role](docs/POSTGRES_MARKETPLACE_RUNTIME_ROLE.md). A framework-neutral authenticated command handler and route tests exist; a Neon Managed Better Auth JWKS-backed JWT verifier is implemented and cryptographically tested. The test Worker is deployed behind Cloudflare Workers with Hyperdrive, and a browser smoke-test panel is published on GitHub Pages. The dedicated E2E account successfully completed browser-side sign-in and JWT acquisition; Worker-side acceptance and a two-account exchange lifecycle still require end-to-end verification. A column-scoped NOLOGIN marketplace role and a dedicated application login principal have been provisioned for the test environment.

## Requirements

- Node.js 24+
- npm 10+

## Run tests

```bash
npm install
npm test
npm run typecheck
npm run build
```

## Run experiments

Single scenario:

```bash
npm run simulate -- --seed=20261209 --users=500 --founding=25 --exchanges=1200 --scenario=trusted_hub --run-id=hub-001
```

Full experiment matrix (includes descriptive feature-separability analysis):

```bash
npm run simulate -- --seed=20261209 --users=500 --founding=25 --exchanges=1200 --matrix --run-id=matrix-001
```

Reports are written to `reports/`. On GitHub, use Actions → Trust Laboratory CI & Simulation → Run workflow and select matrix mode. The JSON report includes a separate analyst-only oracle summary; never pass it to the Trust Engine.

No production user data, credentials, or production database are used. No production reputation or fraud-detection classifier is implemented yet.

## Policy and limitations

See [Detection Baseline](docs/DETECTION_BASELINE.md) and [Enforcement & Moderation](docs/ENFORCEMENT_AND_MODERATION.md). A topology or feature anomaly is not proof of abuse. Shared-network context alone cannot trigger KYC, reduce reputation or cause moderation.


## Authentication test environment

A temporary React/Vite browser smoke test is available in `packages/auth-smoke-test`; see [Neon Managed Auth](docs/NEON_MANAGED_AUTH.md) for its scope and GitHub Pages deployment instructions.

Neon Managed Better Auth is enabled on the dedicated `referral-exchange-test` project. Email/password sign-up requires email verification; the branch currently uses Neon's shared test email sender and shared Google OAuth credentials (development/pre-production only). The JWKS-backed verifier is implemented and cryptographically tested with Ed25519 test keys. The browser sign-in/token smoke test is available at the published E2E panel. The panel validates browser-side token acquisition and provides synthetic API checks; it is not the finished marketplace frontend. Worker-side authenticated API verification, the two-account exchange flow, production origins and the production hosting setup remain pending. See [Neon Managed Auth](docs/NEON_MANAGED_AUTH.md).

## PostgreSQL integration test environment

The CI workflow keeps its fast, isolated PostgreSQL 17 service tests and also has a separate Neon integration job for pushes and manual runs (pull-request runs do not receive repository secrets). Configure the repository Actions secret `DATABASE_URL` with the connection string for the dedicated `referral-exchange-test` Neon project. The job validates that the host is Neon and that TLS is required before connecting.

**Important:** this integration suite applies migrations and truncates the ledger/outbox/source tables before testing. The Neon project/branch referenced by `DATABASE_URL` must remain a disposable test environment with no data to preserve. Never use a production connection string. A Neon integration run previously passed migrations 001–004 and ten PostgreSQL integration tests. Migrations 005 and 006 have now also been applied to the dedicated test project: existing platform sources are granted the new `referral_offer.updated` event permission, and `referral_offers.has_referral_secret` is generated from ciphertext presence. The `referral_exchange_marketplace_runtime` NOLOGIN role and its column-scoped grants are provisioned there. The exact grant set was exercised on an isolated Neon branch using a disposable non-owner login: offer create/update/publish, exchange request/accept/start, provider-backed completion and scoped reads succeeded; ciphertext reads, ledger/source/outbox mutations and offer deletion were denied. The temporary branch was discarded. Pull-request CI run #361 passed its `verify` job; the Neon CI job was skipped because PR workflows do not receive repository secrets. No application login role or deployment has been created.
