# Long-term Simulation Results — 2026-12-09

## Experiment design

- Commit under test: `14960cdbc2e3d965593a37c1939cd51d0d2e2e0d`
- Schema: `1.0.0`
- Seeds: `20261209`, `20261210`, `20261211`
- Observation horizons: 90, 180 and 365 days
- Rolling exposure windows: 30, 90, 180 and 365 days
- Attack scenarios: trusted hub, distributed network, repeated pair, closed ring and KYC collusion
- Attack timing: uniform, boundary-evasion at 30/90/180/365 days, and burst/return
- Organic synthetic profiles: single partner, multi partner, returning, inactive-aged, steady and sporadic
- Total rows: 1,296 (1,080 attack comparisons + 216 organic-profile comparisons)

All comparisons use the same generated topology and seed across policy profiles. Oracle labels are used only for post-run attack-group aggregation. Organic archetypes are used only to generate and aggregate synthetic controls. They are not detector inputs.

## Aggregate results

The organic cap-pressure column is the unweighted mean of the six archetype-level cap-pressure rates across three seeds. It describes hypothetical influence contributions constrained by caps, not false-positive rates or account enforcement.

Attack exposure/completed exchange and attack-group exposure/account are unweighted means across the five attack scenarios, six timing patterns and three seeds for each horizon.

| Observation horizon | Policy | Organic profile cap pressure | Attack exposure / completed exchange | Attack-group exposure / account |
|---:|---|---:|---:|---:|
| 90d | 30d window | 25.2% | 0.220 | 2.626 |
| 90d | 90d window | 52.3% | 0.132 | 1.550 |
| 90d | 180d window | 52.3% | 0.132 | 1.550 |
| 90d | 365d window | 52.3% | 0.132 | 1.550 |
| 180d | 30d window | 11.1% | 0.326 | 3.968 |
| 180d | 90d window | 35.7% | 0.212 | 2.509 |
| 180d | 180d window | 53.0% | 0.132 | 1.550 |
| 180d | 365d window | 53.0% | 0.132 | 1.550 |
| 365d | 30d window | 9.1% | 0.473 | 5.862 |
| 365d | 90d window | 17.9% | 0.349 | 4.244 |
| 365d | 180d window | 36.1% | 0.248 | 2.957 |
| 365d | 365d window | 52.8% | 0.132 | 1.550 |

## 365-day horizon: attack scenario detail

| Attack | 30d window exposure/account | 90d | 180d | 365d |
|---|---:|---:|---:|---:|
| Trusted hub (target accounts) | 1.51 | 0.83 | 0.50 | 0.25 |
| Distributed network | 6.50 | 5.56 | 4.40 | 2.50 |
| Repeated pair | 6.28 | 3.34 | 2.02 | 1.00 |
| Closed ring | 6.90 | 5.42 | 3.87 | 2.00 |
| KYC collusion | 8.12 | 6.07 | 3.99 | 2.00 |

The distributed network remains the hardest attack among these five: even a 365-day window leaves average group exposure of 2.50 units/account. KYC collusion remains no stronger than other topology-driven cases merely because participants are KYC-verified.

## Organic profile detail: 365-day horizon, 30-day policy

| Synthetic profile | Cap pressure | Exposure/account |
|---|---:|---:|
| Single partner | 1.5% | 4.66 |
| Multi partner | 4.7% | 7.07 |
| Returning | 11.9% | 4.35 |
| Inactive-aged | 14.4% | 1.28 |
| Steady | 9.5% | 7.68 |
| Sporadic | 12.5% | 3.71 |

Partner allocation was randomized per account to avoid creating an artificial hub through account-ID ordering. The cap-pressure denominator counts only directional contributions received by members of the evaluated organic profile. This is a more appropriate profile-level measure than dividing by all contributions in the synthetic sample.

The long-window profiles constrain more ordinary influence as the observation horizon grows. For the 365-day horizon, the 365-day window reaches 52.8% average profile cap pressure. That is a substantial fairness trade-off, even though it does not stop users from completing exchanges.

## Boundary-evasion findings

At the 365-day horizon, mean attack exposure/completed exchange across all attack topologies:

| Timing strategy | 30d window | 90d window | 180d window | 365d window |
|---|---:|---:|---:|---:|
| Uniform | 0.625 | 0.380 | 0.245 | 0.132 |
| Evade 30d boundary | 0.691 | 0.402 | 0.250 | 0.132 |
| Evade 90d boundary | 0.433 | 0.433 | 0.254 | 0.132 |
| Evade 180d boundary | 0.357 | 0.357 | 0.357 | 0.132 |
| 365d boundary concentration | 0.132 | 0.132 | 0.132 | 0.132 |
| Burst/return | 0.600 | 0.392 | 0.252 | 0.132 |

Interpretation:
- A 30-day window can be gamed by activity spaced just beyond 30 days.
- A 90-day window is similarly vulnerable to a 92-day cadence: the 90-day boundary-evasion strategy produces the same aggregate exposure under 30d and 90d caps in this experiment.
- The 180-day boundary strategy likewise neutralizes the 180-day rolling-window advantage when the attacker spaces episodes just beyond the window.
- A 365-day observation horizon cannot test an attacker returning just after day 365. The 365-day boundary case therefore concentrates activity within the observed year and is not proof of resistance to multi-year evasion. A 730-day follow-up is needed to test a true 365-day reset cycle.

## Decision and limitations

1. **Do not adopt a 365-day cap as the default.** It reduces synthetic attack influence most strongly, but its average organic profile cap pressure is also highest (52.8%).
2. **Do not assume 90 or 180 days is robust.** An attacker can shift activity just beyond the relevant rolling boundary.
3. **The 30-day policy is more permissive for organic influence but permits more cumulative long-horizon attack exposure.**
4. **No production recommendation is selected.** The current evidence supports a trade-off surface, not one universal limit.
5. The simulation does not model account churn, real exchange negotiation, dynamic partner discovery, or real user retention. The attack schedules are deterministic stress abstractions, not forecasts.
6. Exposure is a scenario-only influence unit. Cap pressure is not a false-positive rate, risk score, or proof of wrongdoing.
7. No private relationship inference, classifier, automatic KYC escalation, reputation penalty, moderation action or ban is implemented.

## Recommended next experiment

Add a 730-day horizon to test attackers who deliberately wait just beyond a 365-day rolling window. In parallel, introduce population churn and cohort entry/exit so the honest-user comparison does not assume one static population for the full year.
