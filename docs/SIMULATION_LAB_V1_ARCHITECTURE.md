# Referral Exchange Simulation Lab v1

## Status and purpose

This document defines the first integration milestone for the existing Trust Laboratory and Marketplace test environment. It extends the existing deterministic simulation engine; it does not create a second reputation engine.

The goal is to exercise realistic marketplace journeys with synthetic identities, measure reputation and trust evidence over simulated time, and test abuse controls without affecting human beta users or external referral providers.

## Existing foundation (confirmed in repository)

- `packages/simulation-engine` contains deterministic population and scenario generation, event replay, network metrics, reputation evidence, reliability evidence, trust routing and report exports.
- Existing scenarios include organic control, trusted hub, closed ring, Sybil cluster, KYC collusion, repeated pairs and distributed networks.
- The current reputation evidence profile is descriptive; it does not calculate a points score, rank, tier or penalty.
- The maturity experiment is explicitly experimental and scenario-only. Its stage weights are not production policy.
- Trust Engine v0.1 routes ledger-backed evidence to normal, enhanced monitoring, verification request or human review. It does not automatically ban accounts.
- Marketplace HTTP API and PostgreSQL command services already support authenticated marketplace operations, including offer and exchange lifecycle commands.
- The Marketplace API derives account identity from a verified bearer token. It does not accept a client-supplied account ID.

These boundaries must remain intact while the simulation lab is integrated.

## Design principles

1. **Test-only identities:** every generated identity must carry an immutable synthetic-run marker in the simulation control plane and be distinguishable in reports.
2. **No production or human-beta contamination:** never target a production database, real beta accounts, real provider callbacks, real referral links, or real payouts.
3. **Normal business rules:** integration journeys must call the same application service/API commands used by the marketplace. Do not write offers, exchanges, reputation evidence or ledger events directly into application tables to simulate user behavior.
4. **Separate control plane from observed behavior:** scenario labels, attacker/controller membership, and expected outcomes belong only in the analyst oracle. They must never be passed into reputation/trust evaluation.
5. **Deterministic and replayable:** every run records seed, scenario version, engine/policy versions, population config, simulated clock and code revision.
6. **Safe by default:** dry-run first; explicit environment allow-list; bounded account/action/concurrency limits; run-level kill switch; idempotent commands; cleanup limited to records created by that run.
7. **No automatic adverse action:** test results may recommend policy changes, but synthetic observations cannot change real-user trust, trigger real KYC, or cause a real account restriction.
8. **Fairness alongside abuse resistance:** every report includes false positives on honest cohorts, newcomer usability, recovery, and uncertainty—not just attack detection.

## Proposed architecture

### A. Simulation control plane

Owns run creation, configuration validation, deterministic IDs, synthetic identity registry, simulated clock, run lifecycle, safety limits, and cleanup manifest.

Run states: `draft`, `validated`, `running`, `paused`, `completed`, `failed`, `cancelled`.

Every run has a unique `run_id`, immutable configuration snapshot, seed, scenario version, environment identifier, code revision and creation timestamp.

### B. Persona and population factory

Reuse the existing population generator. Add lifecycle personas only where needed:
- ordinary newcomer;
- gradual organic participant;
- active legitimate supplier;
- long-term returning user;
- legitimate recurring-counterparty user;
- moderator/reviewer fixture;
- adversarial synthetic persona (Sybil ring, reciprocal farm, burst actor, distributed low-and-slow group).

Persona labels are generator controls and oracle truth only; they are never exposed to the trust/reputation evaluator.

### C. Synthetic identity adapter

The current human authentication path requires verified Neon Managed Auth JWTs. Do not bypass this in the public API or accept a caller-supplied account ID.

For test integration, implement a separate test-only identity adapter with all of these conditions:
- enabled only in an explicitly named isolated test environment;
- inaccessible from the public browser route and normal user authentication;
- accepts short-lived, signed, run-scoped synthetic credentials minted by the controller;
- binds each credential to run ID, synthetic subject ID, permitted actions and expiry;
- rejects non-synthetic subjects and cross-run access;
- cannot impersonate human beta accounts or marketplace admins;
- has a global disable switch and auditable issuance/revocation.

If these conditions cannot be enforced at the Worker boundary, use a local/in-memory API harness first and defer Neon-backed synthetic accounts.

### D. Journey executor

The executor drives user journeys through the normal Marketplace API/service boundary:
1. register/provision synthetic account through the isolated adapter;
2. create and publish offer;
3. discover offer;
4. request, accept and start exchange;
5. complete through the ordinary allowed confirmation/evidence pathway;
6. dispute, cancel, reverse or moderate where scenario requires;
7. query the resulting account-facing state and event history.

The executor must not fabricate provider-verified referral attribution. Provider confirmation tests use clearly marked fixtures or authenticated provider test adapters, never real provider endpoints.

### E. Evidence and reputation evaluation

At fixed simulated evaluation timestamps, construct trusted evidence from the same authoritative event/normalization boundary intended for the application. Compare:
- descriptive reputation evidence;
- reliability evidence and provenance;
- trust-engine routing;
- experimental maturity variants (kept separate from policy).

Do not create a production points score until a separate specification defines score semantics, caps, reversals, decay, transparency, appeals and fairness requirements.

### F. Analyst and reporting layer

Export JSON and Markdown with:
- run/config/version metadata;
- cohort denominators and outcomes;
- event counts and lifecycle transition failures;
- reputation/reliability distributions over time;
- counterpart concentration and repeat-pair contribution;
- abuse scenario detection and missed cases;
- honest-cohort false positives and newcomer friction;
- time to useful participation and recovery after inactivity/dispute;
- API latency/error rates and retry/idempotency outcomes;
- oracle truth in a separate analyst-only section.

## Reputation test programme

The first campaign must include matched comparisons:
1. honest organic cohort vs coordinated cohort with clearly distinguishable observable evidence;
2. honest and adversarial cohorts with identical observable histories, to demonstrate the limits of inference;
3. newcomers with no trusted counterparties;
4. long-term users with recurring legitimate counterparties;
5. provider-verified vs mutually confirmed completion evidence;
6. unresolved dispute, resolved dispute, reversal and correction;
7. repeated-pair farming and multi-hop reputation recycling;
8. inactivity, return and reputation maturity;
9. high-volume legitimate users vs burst activity;
10. account takeover after a legitimate history.

Important: when observable evidence is identical, the engine must not pretend it can infer intent. Report this as an identifiability limitation, not a model failure that can be solved by arbitrary hidden labels.

## Initial safe campaign

Start with a local/in-memory dry run of 100 synthetic personas and a bounded number of marketplace journeys. Do not write to Neon in this milestone.

After local tests pass, prepare a separate disposable Neon branch/database and a test-only API adapter. The existing E2E branch contains human test data and must not be used for destructive or bulk synthetic runs. The integration CI suite truncates tables and must remain pointed at a dedicated disposable database.

## Environment and data isolation

Before any Neon-backed run:
- provision a separate disposable branch/database, not the existing E2E branch and not the default branch;
- create dedicated database credentials with minimum required privileges;
- use a separate Worker environment and secret namespace;
- verify the Worker is not routed from the public browser origin;
- tag all synthetic control-plane records with run ID;
- prove synthetic events cannot be mixed into human beta reports;
- test cleanup against a dry-run manifest and restrict deletion to exact run-owned IDs;
- set strict concurrency, event-count and wall-clock budgets.

No migration or database write is authorized by this architecture document.

## Implementation milestones

### SL1 — Architecture and safety contract
- This document.
- Confirm branch/environment boundaries and public API exposure.
- Define run manifest and synthetic identity threat model.

### SL2 — Local simulation orchestration
- Run controller, run manifest schema, lifecycle state machine, deterministic clock.
- Reuse existing population/scenario modules.
- Local-only dry-run and report output.

### SL3 — Marketplace journey adapter
- Exercise normal domain commands in an in-memory/local harness.
- Add contract tests proving no direct application-table writes.
- Add idempotency, retries, failure injection and lifecycle coverage.

### SL4 — Reputation and trust evaluation harness
- Evaluate reputation/reliability/trust snapshots at simulated times.
- Compare candidate experimental models without changing live policy.
- Add matched-cohort fairness and identifiability reports.

### SL5 — Isolated Neon integration
- Only after a dedicated disposable environment and test-only identity boundary are verified.
- No access to human beta accounts or real provider systems.
- Run a small 10-account canary before scaling.

### SL6 — Scheduled long-running campaigns
- Add bounded schedules, pause/resume, kill switch, resource budgets and report retention.
- Start with 100 accounts; scale only after reviewed results.

## Acceptance criteria for v1

- Same seed/config/code revision yields the same logical simulation output.
- Every run has an auditable immutable manifest and exact synthetic identity inventory.
- Synthetic identities cannot authenticate against the public Marketplace API.
- No synthetic account can access another run's data or any human account.
- Journey execution uses normal application command paths.
- No test run invokes real provider callbacks, real referrals, payouts or external messages.
- Reputation/trust evaluators receive observed evidence only, never oracle labels.
- Every report includes fairness, newcomer and uncertainty metrics.
- Kill switch stops new actions promptly and leaves a recoverable run manifest.
- Cleanup can affect only explicitly enumerated run-owned records.
- No change to human-user reputation or enforcement policy is introduced by the lab.

## Explicit non-goals

- No production deployment.
- No public admin UI in this milestone.
- No real external referral conversion or payout.
- No automatic reputation penalties, KYC requests or bans.
- No changes to the current human authentication contract.
- No bulk synthetic writes to the existing E2E or default Neon branch.


### SL4 — Reputation and trust evaluation harness (implementation scope)
- The first SL4 module is `packages/simulation-engine/src/sl4-trust-evaluation.ts`.
- It consumes already-derived observable profiles and a separate analyst-only cohort oracle.
- Oracle labels are used only after profile derivation to stratify aggregate summaries; they are never passed to reputation or reliability evaluators.
- It reports cohort sample sizes, average eligible completions, counterparty concentration, provider-verified share, conflicts and missing-source coverage.
- It groups identical observable fingerprints and explicitly reports when the same visible history appears in organic and coordinated-abuse cohorts.
- It deliberately emits no combined score, ranking, fraud probability, KYC trigger, restriction or ban.
- Required controls include newcomers, legitimate recurring pairs, high-volume legitimate users and missing/conflicting evidence cohorts.
- Fingerprints must be derived from canonical serialization of exactly the fields visible to the evaluator; analyst-only truth must never be included.
