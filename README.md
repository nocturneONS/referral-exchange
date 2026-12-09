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
- Topology and oracle-separation regression tests.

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

```bash
npm run simulate -- --seed=20261209 --users=500 --founding=25 --exchanges=1200 --run-id=baseline-001
npm run simulate -- --seed=20261209 --users=500 --founding=25 --exchanges=1200 --scenario=trusted_hub --run-id=hub-001
npm run simulate -- --seed=20261209 --users=500 --founding=25 --exchanges=1200 --scenario=sybil_cluster --run-id=sybil-001
npm run simulate -- --seed=20261209 --users=500 --founding=25 --exchanges=1200 --scenario=kyc_collusion --run-id=kyc-001
npm run simulate -- --seed=20261209 --users=500 --founding=25 --exchanges=1200 --scenario=organic_control --run-id=organic-001
```

Reports are written to `reports/`. On GitHub, use Actions → Trust Laboratory CI & Simulation → Run workflow and choose a scenario. The JSON report includes a separate analyst-only oracle; never pass it to the Trust Engine.

No production user data, credentials, or production database are used. No reputation algorithm is implemented yet.

## Next

Milestone 1.4: graph metrics, batch experiment matrix and attack/organic comparison reports.
