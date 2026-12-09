# Referral Exchange — Trust Laboratory

Referral Exchange is a trust-aware marketplace concept for reciprocal referral tasks. This repository starts with the **Trust Laboratory**: a reproducible environment for building, measuring, and adversarially testing the trust system before it is connected to a production marketplace.

## Project principles

- **Trust before marketplace features.** The first milestone is simulation infrastructure, not user registration, listings, payments, or a production marketplace.
- **Synthetic data only.** Laboratory identities, transactions, and histories must be generated. Never import real user data or production credentials.
- **Reproducibility.** Every simulation records its seed, scenario, configuration, engine version, and outputs.
- **Explainability.** Trust-related outcomes must eventually be traceable to input events and versioned rules.
- **Separate reputation from risk.** Reputation is a slow-moving historical signal; risk is dynamic and may change independently.
- **Privacy and fairness.** Shared networks, family relationships, or small communities are signals for investigation—not proof of abuse and never an automatic reason to punish users.

## Current status

The repository is being initialized. The first implementation milestone is **Simulation Foundation v1**:

1. Define domain and event contracts.
2. Generate a synthetic population (initial target: 500 accounts, including 25 varied founding/trusted profiles and 475 newcomers).
3. Generate realistic histories and transaction networks.
4. Persist immutable simulation events and run metadata.
5. Provide deterministic scenario execution and exportable metrics.
6. Build a dashboard only after the simulation contracts are stable.

The initial population is a test fixture, not a proposed production launch distribution.

## Planned architecture

- `packages/domain` — shared domain types and validation.
- `packages/simulation-engine` — seeded synthetic population and event generation.
- `packages/trust-core` — pure TypeScript trust calculations, introduced after the foundation.
- `packages/attack-library` — adversarial scenarios and regression fixtures.
- `packages/metrics` — simulation measurements.
- `apps/lab-dashboard` — experiment control and visualization.
- `db` — PostgreSQL schema and migrations.
- `docs` — specifications, threat models, decisions, and experiment protocols.

The trust core must not depend on the database, API framework, UI, or runtime-specific services. The same deterministic core should be portable to a future production runtime.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Trust Engine specification](docs/TRUST_ENGINE_SPEC.md)
- [Simulation specification](docs/SIMULATION_SPEC.md)
- [Identity model](docs/IDENTITY_MODEL.md)
- [Reputation model](docs/REPUTATION_MODEL.md)
- [Transaction model](docs/TRANSACTION_MODEL.md)
- [Sybil and collusion threat model](docs/SYBIL_THREAT_MODEL.md)
- [Trust metrics](docs/TRUST_METRICS.md)
- [Implementation roadmap](docs/ROADMAP.md)
- [Database schema](db/schema.sql)

## Development status

No production trust algorithm is declared or implied yet. Thresholds, weights, reputation curves, and risk policies are hypotheses until they have been tested against both honest-user and adversarial simulations.
