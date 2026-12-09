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
- Single-run CLI exports account-level feature rows as a separate `.features.json` artifact; matrix runs include aggregate feature summaries.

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

Feature extraction is available as a pure function from the simulation-engine package; see `docs/FEATURE_EXTRACTION.md`.

Full experiment matrix:

```bash
npm run simulate -- --seed=20261209 --users=500 --founding=25 --exchanges=1200 --matrix --run-id=matrix-001
```

Reports are written to `reports/`. On GitHub, use Actions → Trust Laboratory CI & Simulation → Run workflow and select matrix mode. The JSON report includes a separate analyst-only oracle summary; never pass it to the Trust Engine.

No production user data, credentials, or production database are used. No reputation or fraud-detection algorithm is implemented yet.

## Next

Milestone 1.5: detector input feature contracts and baseline statistical comparisons, without yet assigning reputation scores.
