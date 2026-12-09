# Simulation Specification

## Initial population

Default first fixture: 500 synthetic accounts:
- 25 founding/trusted profiles with varied account ages (roughly 6 months to 2 years), activity, histories, partner diversity, and optional identity-verification states;
- 475 newcomer profiles with deliberately varied maturity and behavior.

The fixture is a starting point for laboratory coverage, not a production assumption. Trusted histories must be generated from plausible independent relationships rather than a single mutually boosting clique.

## User archetypes

Include distributions for:
- newly created and low-activity newcomers;
- old but inactive accounts;
- gradual organic participants;
- highly active but legitimate participants;
- users with one long-term counterparty;
- users with many independent counterparties;
- returning users after inactivity;
- optional verified and unverified users;
- suspicious burst-activity profiles for testing.

Do not encode archetypes as permanent truth labels in the trust engine. They are scenario-generation controls and evaluation ground truth only.

## Simulation time and events

Use simulated timestamps and a deterministic scheduler. Model account creation, profile changes, verification, exchange proposal, acceptance, start, completion, confirmation, dispute, cancellation, moderation/review, and security events.

Events are append-only and carry schema version, event ID, run ID, timestamp, actor, subject, and structured payload.

## Determinism

Every run must accept a seed and record:
- seed and PRNG implementation/version;
- scenario and scenario version;
- population configuration;
- event-generation configuration;
- simulated duration;
- code and policy versions.

A rerun with the same inputs must produce identical logical events and metrics.

## Transaction generation

Support configurable:
- daily/weekly activity rates;
- number and diversity of counterparties;
- exchange success, cancellation, and dispute rates;
- inter-event timing and bursts;
- repeated-pair frequency;
- network structures (organic, hub-and-spoke, ring, clusters, distributed);
- delayed confirmations and reversals.

## Scenarios

Initial scenario catalog:
1. Organic slow growth.
2. Newcomer onboarding.
3. Trusted hub interacting with many newcomers.
4. Closed reciprocal ring.
5. Coordinated group with genuine identity verification.
6. Repeated exchanges between the same pair.
7. Reputation recycling through multi-hop relationships.
8. Account aging without meaningful activity.
9. High-velocity burst.
10. Distributed low-and-slow collusion.
11. Legitimate family/friend/community overlap.
12. Account takeover after a long legitimate history.

## Outputs

Each run exports:
- run metadata and configuration;
- generated accounts and behavior ground truth;
- ordered event stream;
- relationship edges;
- time-series reputation/risk outputs once implemented;
- metric summary;
- machine-readable JSON and human-readable Markdown report.

## Acceptance criteria for Foundation v1

- 500-account baseline can be generated with deterministic seed.
- Population distribution and histories pass schema validation.
- Event log is append-only and replayable.
- Same seed/config/version yields identical logical output.
- Scenarios are independently executable.
- No production database, real identity data, or external user accounts are required.
