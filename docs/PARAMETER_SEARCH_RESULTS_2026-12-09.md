# Parameter Search Results — 2026-12-09

## Run definition

- Parameter search schema: `1.0.0`
- Commit under test: `890ed5444c174de33771cff55bf04b4ae2e87644`
- Seeds: `20261209`, `20261210`, `20261211`
- Per scenario and seed: 240 synthetic accounts (12 founding) and 240 exchanges
- Scenarios: organic control, trusted hub, distributed network, repeated pair, closed ring, KYC collusion
- Policies: baseline balanced, strict, permissive, short window, long window
- Total comparisons: 30 policy/scenario rows (three deterministic runs aggregated per row)

The complete machine-readable report is uploaded as a GitHub Actions artifact for this run. Values below are aggregate comparisons across the three seeds.

## Key results

| Policy | Organic cap pressure | Distributed-network exposure / completed exchange | Distributed coordinated-group exposure / account | Trusted-hub target exposure / account |
|---|---:|---:|---:|---:|
| Baseline balanced | 10.1% | 0.369 | 6.349 | 0.750 |
| Strict | 80.2% | 0.170 | 2.934 | 0.300 |
| Permissive | 9.2% | 0.595 | 10.252 | 1.500 |
| Short window (7d) | 9.3% | 0.668 | 11.509 | 2.841 |
| Long window (90d) | 13.0% | 0.145 | 2.500 | 0.250 |

## Interpretation

1. **Strict is too restrictive for this synthetic organic baseline.** It reduces distributed-network exposure, but 80.2% of ordinary directional contributions hit a cap. This is cap pressure, not a measured false-positive rate, but it is a strong warning against choosing these values.
2. **Long window is the strongest tested constraint against distributed exposure.** It lowers the distributed-network exposure per completed exchange from 0.369 to 0.145 and coordinated-group exposure per account from 6.349 to 2.500. Organic cap pressure rises from 10.1% to 13.0%. This trade-off deserves more tests before any design decision.
3. **Permissive and short-window configurations are easier to use organically but allow more attack exposure.** The 7-day window is particularly weak against the simulated distributed campaign.
4. **Trusted-hub influence is also reduced by longer windows.** Evaluated-group exposure is measured on the hub's newcomer targets, not the hub itself.
5. **KYC does not multiply influence.** KYC-collusion remains a behavior/topology stress case; verified identity does not grant extra exposure.

## Important limitations

- These are synthetic scenarios, not observed marketplace traffic.
- Three seeds are useful for a first comparison, not enough to establish robust fairness or attack resistance.
- Organic cap pressure must not be interpreted as a false-positive rate or evidence of abuse.
- No classifier, automatic KYC request, reputation penalty, moderation action or ban is evaluated here.
- The simulator seeds source maturity from each account's pre-existing completed-exchange count. It does not have historical pair-level records, so the prior repeat count for a specific pair starts at zero.
- Exposure units are experimental comparison units, not proposed production reputation points.

## Decision

**Do not promote any profile to production.** Retain the baseline as the comparison reference, reject the strict profile as currently configured for excessive organic cap pressure, and test the 90-day profile against longer simulations and more organic behavioral archetypes. The short-window and permissive profiles should remain attack-resistance controls, not candidate defaults.
