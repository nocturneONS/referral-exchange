# Architecture

## Goals

The Trust Laboratory is an isolated research environment for testing trust and abuse-resistance mechanisms before marketplace integration. It must support deterministic experiments, inspectable event histories, synthetic networks, and repeatable red-team scenarios.

## System boundaries

```
Lab Dashboard
    |
Simulation API / CLI
    |
Simulation Engine ---- Scenario & Attack Library
    |                         |
    +------ Domain Contracts -+
                  |
          Event / Run Store
                  |
       Metrics & Report Export

Trust Core (later):
  pure functions over versioned inputs and event snapshots
  no DB, HTTP, UI, queue, or provider dependencies
```

## Packages

- `packages/domain`: IDs, enums, schemas, event contracts, validation.
- `packages/simulation-engine`: seeded PRNG, population builder, behavior profiles, event scheduler, scenario runner.
- `packages/trust-core`: later; reputation, reliability, network, identity, and risk calculations.
- `packages/attack-library`: attack definitions and regression scenarios.
- `packages/metrics`: metric definitions and report aggregation.
- `apps/lab-dashboard`: later; run configuration, timeline, graph and metric views.
- `db`: PostgreSQL schema and versioned migrations.

## Architectural rules

1. Domain logic is deterministic where possible and has no infrastructure dependencies.
2. Simulation input is immutable after a run starts; a run stores a complete configuration snapshot.
3. All generated events have stable IDs, timestamps within simulated time, actor references, and schema versions.
4. Events are append-only. Corrections are represented by new events, not destructive edits.
5. Every trust decision records engine version, policy version, input references, and an explanation.
6. Reputation and risk are separate outputs with separate lifecycles.
7. No synthetic data or test credentials may be connected to production systems.
8. Graph relationships are evidence, not proof. Shared IP/device/network signals must not independently establish collusion.

## Runtime strategy

Use TypeScript and Node.js for the laboratory. PostgreSQL is the initial durable store. The pure trust core should remain runtime-portable so it can later run in a worker environment without rewriting domain logic.

## Reproducibility

A run is identified by a unique run ID and records:
- PRNG algorithm and seed;
- scenario ID and version;
- simulation start/end time;
- population and behavior-profile configuration;
- engine/package versions;
- trust-policy version, when applicable;
- generated event count and output artifact checksums.

Given identical versions, inputs, and seed, the same simulation must produce identical logical outputs.
