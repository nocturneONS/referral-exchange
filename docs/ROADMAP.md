# Roadmap

## Milestone 0 — Specifications
- [x] Initial repository and project principles.
- [x] Architecture and domain specifications.
- [ ] Review specifications and record open design decisions.

## Milestone 1 — Simulation Foundation v1
- [x] TypeScript workspace and package boundaries.
- [x] Domain types and runtime validation.
- [x] Seeded PRNG and synthetic population generator.
- [x] Transaction/event generator, append-only event store and replay.
- [x] Scenario runner and JSON/Markdown exports.
- [x] Determinism and schema tests.
- [x] Reproducible attack scenario library and organic control.
- [x] Ground-truth/oracle separation from observable event data.
- [x] Graph metrics and multi-run experiment matrix.
- [x] Versioned account-level behavior feature extraction and regression tests.
- [x] Descriptive feature-separability baseline and graduated KYC/moderation policy prototype.
- [x] Explicit safeguard: shared-network context alone cannot trigger KYC, reputation penalties or moderation.
- [x] Scenario-only influence exposure stress test with bounded, non-transitive exchange-start snapshots.

## Milestone 1.9 — Short-term reputation-farming stress test
- [x] Account-age cohorts from 0–7 days through over 180 days.
- [x] 5/10/20/50 controlled-account campaigns and 1/2/7/14/30-day activity windows.
- [x] Reciprocal-ring, prepared-account ring (three prior exchanges), and established-active-hub attack patterns.
- [x] Single-partner and multi-partner organic controls.
- [x] Separate calendar age from prior completed-exchange history.
- [x] Deterministic tests and machine-readable/Markdown output.
- [x] Repeated-wave campaigns every 7/14/30/31 days across a 90-day horizon.
- [x] Compare fresh identity cohorts with repeated use of the same accounts and pairs.
- [x] Matched recurring organic controls at the same cadence, account counts and exchange volume.
- [x] Review full CI results and distribution overlap; document why no candidate policy is selected.
- [x] Add temporal context features for personal-baseline acceleration, return after inactivity and account-creation cohorts.
- [x] Test temporal-signal identifiability using exact matched attack/honest event histories; document the limits of temporal-only inference.
- [x] Compare temporal, counterparty-concentration and reciprocity feature families in matched pairs; include an honest repeated-pair counterexample and document feature correlation.
- [x] Extend combined-signal evaluation with matched honest small-community, seasonal-return and launch-promotion histories that exactly reproduce attack-labelled observable patterns.
- [x] Add account-creation cohort lifecycle features: first-exchange lag, 48-hour activation share, median activation lag and cohort lag dispersion (descriptive only).
- [x] Evaluate synchronized new-account activation against staggered onboarding, with exact-match promotion and prepared-cohort counterexamples.
- [x] Evaluate explicit inviter-to-invitee attribution graphs, branching, depth and cascade timing against matched campaign and organic-viral controls.
- [x] Add an isolated direct-activity reputation maturation experiment with exchange-start snapshots, recency requirements and referral attribution as report-only context.
- [x] Stress-test reciprocal exchange-history farming, matched honest repeated-pair histories, broad organic activity and non-transfer of inviter maturity.

## Milestone 1.10 — Admission pathways
- [x] Document recommendation and completed-referral admission alternatives.
- [x] Separate sender confirmation from provider-verifiable attribution.
- [x] Add deterministic evaluation fixture for honest access and colluding claims.
- [ ] Expand experiments for inviter capacity, compromised recommenders, provider coverage gaps, and waitlist fallback.
- [ ] Review honest-user exclusion before selecting any access policy.

### Admission pathway follow-up — recommender accountability
- [x] Compare direct-pair monitoring with a blanket recommender/invitee transaction prohibition.
- [x] Model recommender liability after independently confirmed invitee fraud at configurable thresholds.
- [x] Measure honest exchanges blocked and keep unresolved claims outside ban triggers.
- [ ] Expand from a single recommender fixture to multi-layer invitation rings, compromised recommenders, indirect routing, and appeal/fairness analysis.

### Graduated anomaly escalation
- [x] Separate short-window multi-signal detection from persistent anomalies.
- [x] Add an explicit enhanced-monitoring stage before KYC request.
- [x] Keep KYC failure non-punitive by itself and reserve enforcement for human review.
- [x] Add deterministic policy-pathway calibration fixtures for high-activity organic controls and coordinated-abuse stress cases.
- [x] Add provenance-aware evidence clustering so correlated features and shared source events count once.
- [x] Add trusted correlation-group deduplication for split event IDs, without treating network proximity as proof or transferring liability across accounts.
- [x] Surface verified cross-account campaign context for human review with zero individual risk contribution and no automatic enforcement.
- [x] Add an in-memory Event Registry reference model with generated IDs, idempotent ingestion, source-record deduplication, event lineage and append-only corrections.
- [x] Adversarially enforce same-subject event lineage/corrections and reject malformed runtime provenance and duplicate lineage references.
- [x] Add a server-side evidence ingestion reference contract with injected source authentication, allow-listed normalization, subject mapping, SHA-256 digesting and source-scoped idempotency tests (reference only; no real authentication/DB adapter).
- [x] Add a PostgreSQL EventStore adapter with transaction, unique-conflict replay checks, same-subject lineage and transactional outbox (driver-agnostic contract; no live database attached).
- [x] Add HMAC-SHA256 request authentication over exact raw body bytes, timestamp/nonce/delivery binding, constant-time signature comparison and PostgreSQL-backed replay claims (reference implementation; secret manager and live DB still required).
- [x] Add a PostgreSQL Outbox worker with SKIP LOCKED leases, at-least-once delivery, exponential retry and dead-letter state (reference implementation; live DB and consumer still required).
- [x] Run SQL/concurrency integration tests against ephemeral PostgreSQL 17 in CI (concurrent event replay, nonce claims, rollback, SKIP LOCKED, lease expiry, retries and dead-letter).
- [x] Verify event ingestion, idempotent replay, nonce claims and Outbox delivery under a non-owner PostgreSQL role with restricted column-level UPDATE grants.
- [x] Configure a dedicated Neon test-database CI job using the repository `DATABASE_URL` secret, Neon-host/TLS validation and no pull-request secret exposure.
- [x] Validate the first Neon CI run against the dedicated disposable test project (migrations 001–004; ten integration tests).
- [x] Apply and verify migrations 005–006 on the dedicated Neon test project, including existing platform-source permission for `referral_offer.updated` and generated referral-secret presence.
- [ ] Complete production key rotation/revocation operations and validate deployment-specific roles later.
- [x] Specify a PostgreSQL ledger schema, transactional idempotency contract, append-only enforcement and privacy boundaries.
- [x] Add versioned migrations for ledger, source registry, event permissions, lineage validation and outbox.
- [x] Add marketplace domain migrations for accounts, referral programs, offers, exchange lifecycle, provider attribution, command idempotency and event links.
- [x] Add transactional marketplace service for offer publication, exchange request/accept/start/cancel/dispute and provider-confirmed completion; validated by ten PostgreSQL integration tests on Neon and the local PostgreSQL CI service.
- [ ] Integrate trusted source-event lineage from server-side ingestion and validate the domain taxonomy against empirical/matched high-activity organic cohorts.

## Milestone 2 — Trust Engine v0.x
- [x] Initial deterministic evidence-routing engine with ledger-backed subject validation and explainable moderation states (v0.1; no score or automatic sanctions).
- [x] Expose separate 24-hour, 72-hour and 7-day evidence windows; use only the 7-day window in the current policy router, with no production thresholds selected.
- [x] Add a descriptive direct-exchange reputation evidence profile (verification source, disputes, reversals, recency and counterparty concentration); no score or sanctions.
- [x] Add an independent reliability evidence profile for provenance, confirmation consistency, source completeness, dispute outcomes, reversals, ingestion delay and corrections; rates expose denominators and no reliability score is produced.
- [x] Add a versioned descriptive Trust Evidence Report that combines reputation and reliability side by side while preserving separate axes, denominators and no-score/no-decision safeguards.
- [x] Define and test the server-side authenticated evidence adapter contract (reference only).
- [ ] Add versioned policy audit records and productionize source authentication, deploy the migration and wire the outbox worker.
- [x] Add an auth-provider-neutral account provisioning method that accepts only a verified external subject (actual authentication-provider integration remains pending).
- [x] Add a framework-neutral authenticated marketplace HTTP command API with account identity resolved only from an injected verified identity (provider verifier and deployment remain pending).
- [x] Select and enable Neon Managed Better Auth on the dedicated test project; require verified email for email/password sign-in.
- [x] Implement a JWKS-backed JWT verifier with issuer, audience, expiry, required-claim and token-purpose checks plus cryptographic regression tests.
- [x] Complete a live sign-in/token smoke test against Neon Auth and confirm actual issuer/audience/header claims (dedicated test branch; browser flow verified).
- [x] Mount the API in the isolated Cloudflare test Worker and verify it through the browser E2E panel (not a production deployment).
- [x] Provision the column-scoped `referral_exchange_marketplace_runtime` NOLOGIN role in the dedicated Neon test project; validate the same grants with a disposable login on an isolated Neon branch.
- [x] Create the application login principal, grant it membership in the marketplace runtime role, and verify the app connects using that non-owner principal on the dedicated E2E branch.
- [x] Add owner-authorized offer pause/close commands with transactional event-ledger records.
- [x] Add public active-offer discovery and authenticated account-scoped exchange reads with bounded pagination.
- [x] Add owner-authorized offer metadata editing with idempotent commands and event-ledger records.
- [x] Add framework-neutral provider callback HTTP ingress with exact raw-body HMAC verification, replay protection, provider allow-lists and idempotent event ingestion.
- [ ] Add richer cursor pagination.
- [ ] Identity and network feature extraction.
- [ ] Risk engine and decision explanations.
- [ ] Versioned policy configuration and audit records.

## Marketplace frontend (next implementation milestone)\n- [ ] Replace the temporary auth/E2E smoke panel with a user-facing marketplace shell.\n- [ ] Add offer discovery, filters, offer detail and authenticated account navigation.\n- [ ] Add seller offer creation/editing and publish/pause/close lifecycle UI.\n- [ ] Add buyer exchange request, status tracking, accept/start/cancel/dispute actions.\n- [ ] Add requester-only referral reveal with explicit no-store handling and no secret persistence in browser storage.\n- [ ] Add loading, empty, validation and recoverable error states; responsive accessibility pass.\n- [ ] Add component/API contract tests and browser E2E coverage using isolated synthetic accounts.\n\n## Milestone 3 — Red Team
- [x] Initial attack scenario templates.
- [x] Deterministic scenario-only parameter sweep across strict, baseline, permissive and time-window variants.
- [ ] Exploit-to-regression-test workflow.
- [ ] Security/fairness report generation.

## Milestone 4 — Honest-user calibration
- [ ] Calibrate ordinary behavior profiles without inferring personal relationships.
- [x] Add temporal context features for personal-baseline acceleration, return after inactivity, and account-creation cohorts (descriptive only).
- [ ] Verify that shared-network context alone never escalates a user.
- [ ] Review false positives for independent behavioral signals.

## Milestone 5 — Cold-start experiments
- [ ] Zero-reputation initial population.
- [ ] Founding-member influence experiments.
- [x] 90/180/365-day scenario-only simulations with 30/90/180/365-day rolling-window profiles.
- [ ] Validate long-horizon results with expanded seeds and organic churn models.

## Milestone 6 — Production readiness
- [x] API and integration contracts for the current test implementation. Production contract review remains open.
- [ ] Privacy, security, and abuse-operation review.
- [ ] KYC provider due diligence and data-retention design.
- [ ] Human moderation workflow, evidence log and appeal process.
- [x] Derive and test a column-scoped Marketplace API runtime grant matrix with a non-owner PostgreSQL role, including denial of referral ciphertext reads/updates and administrative/ledger mutations.
- [ ] Migration and rollout plan.
- [ ] Documented limitations and residual risks.
