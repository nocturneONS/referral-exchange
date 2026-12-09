# Matched organic recurring-user controls

## Purpose

The repeated-wave attack experiment showed that fresh identities can bypass identity-local accumulation limits. Before interpreting cadence or cap pressure as a useful risk signal, compare it with honest recurring users performing the same volume at the same intervals.

## Design

The control generator matches the attack campaign's activity volume: each account participates in three completed exchanges per wave. It covers the same 5/10/20/50 account sizes, 7/14/30/31-day cadence, 90-day horizon, age cohorts and deterministic seeds.

Four neutral profile patterns are included:
- **steady_multi_partner** — recurring activity with counterparties rotated across waves.
- **seasonal_multi_partner** — burst-like returns at each interval, with changing counterparties.
- **repeat_counterparty** — repeated counterparties, explicitly to measure overlap rather than infer a relationship.
- **small_community** — recurring exchanges inside small synthetic groups; group membership has no semantic interpretation.

Profile labels are used only to group evaluation results. The exposure function receives only account and exchange records, never the profile label. Partner selection is deterministic and seeded. All profiles use the same exposure policy as the attack simulator.

## Metrics

Rows include activity volume, exposure per account and exchange, candidate/capped contribution counts, cap pressure and rolling-window maxima. Compare distributions and overlap with the attack rows; do not treat a cap-pressure percentage as a false-positive rate.

## Interpretation safeguards

- Recurring cadence, repeated counterparties, or activity in a small group is not proof of abuse.
- A 31-day return can describe a legitimate seasonal user as well as an attacker timing activity outside a 30-day window.
- No IP/network signals, private relationship inference, classifier, automatic KYC, penalty, moderation or ban is used.
- This is a synthetic stress test, not a population prevalence estimate and not a production policy.
