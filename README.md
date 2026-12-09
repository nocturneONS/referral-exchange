# Referral Exchange — Trust Laboratory

Synthetic-data laboratory for developing and red-teaming a reputation and trust system before marketplace integration.

## Current milestones

### Milestone 1.1 — Simulation foundation
- TypeScript npm workspace.
- Validated synthetic account domain model.
- Deterministic Mulberry32 random generator (simulation use only).
- Reproducible population generator (default experiment: 500 accounts, 25 founding cohort + 475 newcomers).

### Milestone 1.2 — Simulation runner and event replay
- Deterministic synthetic exchange generator with configurable completion/dispute rates.
- In-memory append-only Event Store with unique IDs, contiguous sequence numbers, chronological append validation and defensive copies.
- Event replay with integrity checks and aggregate counters.
- Simulation Runner and JSON/Markdown report exporters.
- CLI that writes reproducible run artifacts to `reports/`.

No production user data, credentials, or production database are used. The founding cohort is an experimental ground-truth label, **not** a calculated reputation score. No reputation algorithm is implemented in this milestone.

## Requirements

- Node.js 24+
- npm 10+

## Run tests

```bash
npm install
npm test
npm run typecheck
```

## Run a simulation

```bash
npm run simulate -- --seed=20261209 --users=500 --founding=25 --exchanges=1200 --run-id=baseline-001
```

Writes `reports/baseline-001.json` and `reports/baseline-001.md`.

Optional CLI flags: `--as-of=ISO_TIMESTAMP` and `--out=directory`.

## Next

Milestone 1.3: scenario templates for concrete Sybil/collusion attacks, stronger invariants/property-based tests, and statistical metrics for comparing repeated runs.
