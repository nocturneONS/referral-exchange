# Network Metrics and Experiment Matrix — Milestone 1.4

## Graph model

The current graph is undirected and unweighted for unique relationships. Every account in the generated population is a node, including accounts with no exchange. Each exchange creates or reinforces an undirected relationship. Parallel/repeated exchanges are retained as a separate weighted interaction count.

## Metrics

- **Node count / isolated nodes** — population size and accounts with no exchange.
- **Unique edge count** — distinct account pairs.
- **Mean/max degree** — unique counterparties per account.
- **Mean/max weighted degree** — total exchange participation per account.
- **Connected components / largest component share** — fragmentation and reach of the largest connected group.
- **Average local clustering** — mean of each node's neighbor-to-neighbor connection ratio; nodes with fewer than two neighbors contribute zero.
- **Global clustering** — closed connected triples divided by all connected triples (equivalent to transitivity).
- **Repeated exchange share** — one minus unique pairs divided by total exchanges.
- **Top-account exchange share** — fraction of all exchanges involving the most active account (bounded from 0 to 1).
- **Exchange-volume HHI** — sum of squared account shares of exchange participations. It is a concentration indicator, not a fraud verdict.

All metrics are descriptive and must not be interpreted as proof of collusion. Legitimate communities can naturally form dense components or hubs.

## Experiment matrix

The default matrix runs seven scenarios using identical population size, seed and exchange count: organic control plus six attack topologies. The synthetic population is regenerated deterministically for each scenario, so differences are attributable to topology rather than different account cohorts.

Oracle ground truth is summarized separately for analyst evaluation. Network metric calculation receives only accounts and exchanges; it never receives the oracle object.

## Running

Single scenario:

```bash
npm run simulate -- --seed=20261209 --users=500 --founding=25 --exchanges=1200 --scenario=trusted_hub --run-id=hub-001
```

Full matrix:

```bash
npm run simulate -- --seed=20261209 --users=500 --founding=25 --exchanges=1200 --matrix --run-id=matrix-001
```

Matrix outputs:
- `reports/matrix-001.json`
- `reports/matrix-001.md`

The matrix report is intended for comparison and does not implement a detector, reputation score, or account-level risk decision.
