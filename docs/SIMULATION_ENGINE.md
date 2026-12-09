# Simulation Engine — Milestones 1.2–1.3

## Scope

The engine provides deterministic synthetic populations, ordinary baseline exchanges, explicit attack topologies, an append-only in-memory event log, replay validation and JSON/Markdown exports. It does not calculate reputation, trust tiers, risk scores or Sybil verdicts.

## Determinism

A run is identified by its explicit `runId`, seed, population settings, scenario and fixed `asOf` timestamp. The population and exchange/scenario generators use separate deterministic seed streams. Repeating the same inputs produces the same event log and reports.

## Observable event log

Events receive contiguous sequence numbers, unique IDs and chronological timestamps. The store clones input and output values, rejects duplicate IDs and out-of-order appends, and replay checks sequence and timestamp integrity.

The observable event stream intentionally excludes attack labels, hidden controller IDs, campaign IDs and oracle ground truth. Those belong only to the separate analyst-side `oracle` object in the exported experiment result. The Trust Engine must receive events, never the oracle.

## Scenario library

See [ATTACK_SCENARIOS.md](./ATTACK_SCENARIOS.md) for topology definitions, assumptions and CLI examples. Supported scenarios: `trusted_hub`, `closed_ring`, `sybil_cluster`, `kyc_collusion`, `repeated_pair`, `distributed_network`, and `organic_control`.

## CLI

```bash
npm run simulate -- --seed=20261209 --users=500 --founding=25 --exchanges=1200 --run-id=baseline-001
npm run simulate -- --seed=20261209 --users=500 --founding=25 --exchanges=1200 --scenario=trusted_hub --run-id=hub-001
```

Writes JSON and Markdown files to `reports/`. Optional flags: `--as-of=ISO_TIMESTAMP` and `--out=directory`.

## Known limitations

Exchange lifecycle events still share one timestamp per exchange. Scenario templates model graph topology and synthetic coordination, not realistic human decision timing. This milestone adds no reputation or detection algorithm.
