# Simulation Engine — Milestone 1.2

## Scope

This milestone adds deterministic exchange scenario generation, an in-memory append-only event log, replay validation, a runner and JSON/Markdown exports. It remains a synthetic laboratory. It does not calculate reputation, trust tiers, risk scores or Sybil verdicts.

## Determinism

A run is identified by its explicit `runId`, seed, population settings and fixed `asOf` timestamp. The population generator and exchange generator use separate seed streams (the latter derives its seed from the run seed). Repeating the same inputs produces the same event log and exports, apart from no wall-clock-derived values: report timestamps use the supplied `asOf`.

## Event log

Events receive contiguous sequence numbers, unique IDs and chronological timestamps. The in-memory store clones input and output values so callers cannot mutate the stored history. It rejects duplicate IDs and out-of-order appends. Replay checks uniqueness, sequence continuity and chronological order, then derives basic aggregate counters.

This is an application-level append-only guarantee for the simulation process, not durable tamper-proof storage. A later persistence adapter must add database constraints, transaction boundaries and an audit strategy.

## Exchange scenarios

Each synthetic exchange contains two distinct account IDs, a timestamp, lifecycle status, outcome and a scenario tag. Tags are descriptive experiment labels (e.g. velocity, cross-cohort, repeat-pair candidate); they are not fraud classifications. Completion and dispute rates are configurable in the generator API.

## CLI

```bash
npm run simulate -- --seed=20261209 --users=500 --founding=25 --exchanges=1200 --run-id=baseline-001
```

Writes `reports/baseline-001.json` and `reports/baseline-001.md`. Optional flags: `--as-of=ISO_TIMESTAMP` and `--out=directory`.

## Known limitation

The first runner uses a compact exchange lifecycle representation and one event timestamp per generated exchange. Later iterations should model separate proposal, acceptance, completion and dispute timestamps, explicit actor actions, and richer adversarial scenario templates.
