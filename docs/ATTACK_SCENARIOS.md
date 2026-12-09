# Attack Scenario Library — Milestone 1.3

## Purpose

This package creates reproducible synthetic topologies for defensive Trust Engine evaluation. It does not implement a fraud detector or decide whether real users are malicious.

## Available scenarios

| Scenario | Synthetic topology | Main question |
|---|---|---|
| `trusted_hub` | One founding account exchanges with many newcomers | Can one established account manufacture trust for many accounts? |
| `closed_ring` | Small closed group exchanges internally | Does a tightly connected group gain disproportionate influence? |
| `sybil_cluster` | Multiple synthetic accounts share one hidden controller | Can account-level signals miss common control? |
| `kyc_collusion` | Distinct KYC-verified identities share a hidden campaign | Does identity verification get mistaken for proof of independent behavior? |
| `repeated_pair` | Same two accounts exchange repeatedly | Are repeated bilateral interactions over-counted? |
| `distributed_network` | Four internally connected groups with bridge edges | Can coordination be spread across a layered network? |
| `organic_control` | Randomly distributed counterparties without coordinated actors | Does a future detector over-flag ordinary activity? |

## Observable data versus oracle truth

The scenario generator returns two separate objects:

- `exchanges`: ordinary synthetic transactions with participant IDs, timestamps, status and outcome.
- `oracle`: analyst-only ground truth, including scenario label, hidden controller mapping, coordinated members, targets and expected pattern.

The event stream receives only observable transaction fields. It must never receive the oracle object, scenario names, campaign IDs, hidden controller IDs, or ground-truth cohort labels. The oracle is retained separately in the experiment result so reports can compare detector output against known synthetic truth.

**Never pass the oracle object to the Trust Engine.** In future evaluation runners, detector input and scoring/evaluation input must be separate interfaces.

## Reproducibility

Every scenario is deterministic for the same population, seed, run ID, exchange count and fixed `asOf`. The library uses the simulation-only Mulberry32 PRNG; it is not suitable for security-sensitive randomness.

## Running scenarios

```bash
npm run simulate -- --seed=20261209 --users=500 --founding=25 --exchanges=1200 --scenario=trusted_hub --run-id=hub-001
npm run simulate -- --seed=20261209 --users=500 --founding=25 --exchanges=1200 --scenario=sybil_cluster --run-id=sybil-001
npm run simulate -- --seed=20261209 --users=500 --founding=25 --exchanges=1200 --scenario=organic_control --run-id=organic-001
```

The KYC collusion scenario requires at least three KYC-verified synthetic accounts; distributed network requires at least twelve newcomer accounts. Eligibility failures are explicit and deterministic.
