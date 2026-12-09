# Referral Exchange — Trust Laboratory

Synthetic-data laboratory for developing and red-teaming a reputation and trust system before marketplace integration.

## Milestone 1.1 — Simulation foundation

This repository currently provides:
- TypeScript npm workspace.
- Validated synthetic account domain model.
- Deterministic Mulberry32 random generator (simulation use only).
- Reproducible population generator (default experiment: 500 accounts, 25 founding cohort + 475 newcomers).
- Tests for determinism, cohort split and domain invariants.

No production user data, credentials, or production database are used. The founding cohort is an experimental ground-truth label, **not** a calculated reputation score. No reputation algorithm is implemented in this milestone.

## Requirements

- Node.js 24+
- npm 10+

## Run

```bash
npm install
npm test
npm run typecheck
```

Generate a population from code:

```ts
import { generatePopulation } from "./packages/simulation-engine/src/population.js";

const population = generatePopulation({
  seed: 20261209,
  totalUsers: 500,
  foundingUsers: 25,
  asOf: "2026-12-09T10:00:00.000Z",
});
```

## Next

Milestone 1.2: scenario and exchange generation, append-only event store, deterministic simulation runner and replay.
