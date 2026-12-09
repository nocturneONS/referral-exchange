# Matched organic wave-control results — 2026-12-09

## Run provenance

- Commit: `c0e038ff55e1e84272a4655272fdd986de996ad3`
- GitHub Actions run: [48320271184](https://github.com/nocturneONS/referral-exchange/actions/runs/48320271184)
- Seeds: 20261209, 20261210, 20261211
- Horizon: 90 days
- Attack rows: 480 (3 seeds × 5 age cohorts × 4 group sizes × 4 intervals × 2 strategies)
- Organic control rows: 960 (3 seeds × 5 age cohorts × 4 group sizes × 4 intervals × 4 profiles)
- Each aggregate below averages 60 rows (3 seeds × 5 age cohorts × 4 group sizes).
- Verification: tests, typecheck, build, adversarial parameter search, short-term, repeated-wave, organic-wave, long-term and full matrix simulations, plus artifact upload succeeded.

## Mean results

Exposure/exchange is the average hypothetical accepted influence per completed exchange. Cap pressure is the share of candidate contributions that were limited by the hypothetical caps. Neither metric is a probability of fraud or a false-positive rate.

| Interval | Fresh cohorts | Reused accounts | Steady multi-partner | Seasonal multi-partner | Repeat counterparty | Small community |
|---|---:|---:|---:|---:|---:|---:|
| 7d | 0.562 | 0.154 | 0.231 | 0.231 | 0.154 | 0.205 |
| 14d | 0.562 | 0.254 | 0.400 | 0.402 | 0.254 | 0.338 |
| 30d | 0.562 | 0.410 | 0.618 | 0.617 | 0.410 | 0.536 |
| 31d | 0.562 | 0.632 | 0.949 | 0.949 | 0.632 | 0.811 |

| Interval | Fresh cohorts | Reused accounts | Steady multi-partner | Seasonal multi-partner | Repeat counterparty | Small community |
|---|---:|---:|---:|---:|---:|---:|
| 7d cap pressure | 33.3% | 72.8% | 78.9% | 78.1% | 72.8% | 71.8% |
| 14d cap pressure | 33.3% | 62.4% | 69.3% | 70.0% | 62.4% | 63.0% |
| 30d cap pressure | 33.3% | 60.1% | 55.8% | 55.5% | 60.1% | 53.6% |
| 31d cap pressure | 33.3% | 33.3% | 32.6% | 32.4% | 33.3% | 27.6% |

## Findings

1. **Repeated counterparties are not separable by these metrics.** The `repeat_counterparty` control matches `reused_accounts` exactly at all four intervals for exposure per exchange, exposure per account and cap pressure. This is an intentional negative control: the same observable repeated-pair pattern can describe ordinary recurring behavior or an attack simulation. It must not be treated as proof of abuse.
2. **Seasonal honest activity can exceed attack exposure.** At 31 days, the steady and seasonal controls average 0.949 exposure per exchange, compared with 0.632 for reused accounts and 0.562 for fresh cohorts. A 31-day return is therefore not a reliable abuse indicator in this model.
3. **Cap pressure overlaps substantially.** At 7 and 14 days, honest recurring controls have cap-pressure means close to or above reused-account campaigns. At 30 and 31 days, the observed ranges overlap. Cap pressure cannot be read as a false-positive rate, nor used alone to trigger restrictions.
4. **Small-group patterns overlap with both sides.** Small-community controls produce a wide range of exposure values; at 31 days their exposure-per-exchange range overlaps both fresh-cohort and reused-account attack ranges. Group concentration alone is not a defensible decision rule.
5. **Identity churn still changes the totals.** Fresh cohorts create new identities at each wave; organic controls reuse their accounts. Differences in exposure per account therefore reflect account continuity and accumulated direct activity history, not a clean distinction between honest and dishonest users.

## Range and overlap check

Across the 60 rows per group, exposure-per-exchange ranges overlap for small-community controls and fresh/reused attack rows at multiple intervals. The repeat-counterparty profile exactly reproduces the reused-account attack metrics. For the 31-day interval, seasonal and steady controls have exposure ranges of approximately 0.908–0.968 and 0.910–0.968 respectively, while the reused-account attack range is 0.629–0.634. This is a reminder that higher exposure is not synonymous with malicious behavior.

## Decision

- Do **not** select a 30-day or 31-day cap-pressure threshold from these experiments.
- Do **not** classify recurring pairs, seasonal returns, small communities, or high activity as abusive.
- Do **not** infer family/friend/work relationships or use shared network context as a decision signal.
- Do not implement automatic KYC, penalties, reputation reductions, moderation or bans from these results.
- Continue with richer ordinary-user controls and multi-signal temporal evaluation before proposing any candidate risk indicator.

This is a deterministic synthetic stress test, not a population prevalence estimate, production detector, or economic model. No referral revenue, attacker cost or fraud loss is represented.
