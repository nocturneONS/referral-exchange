# Influence Exposure Stress Test

## Status and scope

Schema version: `1.0.0`. This is a deterministic, scenario-only measurement for adversarial experiments. It is **not** a production reputation score, trust tier, classifier, fraud probability, moderation threshold, or enforcement mechanism.

## What is measured

For each successful completed exchange, the experiment measures a hypothetical directional exposure from each participant to the other at exchange start. The source's activity-maturity proxy uses only that source's own prior successful completed exchanges. Incoming exposure is never included in the source snapshot, so reputation-like influence cannot cascade through a multi-hop chain.

The metric reports cumulative lifetime totals separately from rolling-window maxima. The reported maximum account/source exposure columns refer to the rolling 30-day window, not lifetime sums.

The metric uses:
- inverse-square-root diminishing returns for repeated pairs;
- a rolling 30-day cap of 1 exposure unit per recipient/source pair;
- a rolling 30-day cap of 3 exposure units per recipient account;
- a rolling 30-day cap of 5 exposure units emitted by any single source account;
- an exchange-start snapshot, before the current exchange is counted.

KYC/email/phone verification is ignored by the exposure calculation. KYC establishes an identity claim; it does not multiply trust or prove honest behavior.

## Interpretation limits

- Exposure units are synthetic comparison units, not points users would receive.
- Cumulative lifetime exposure can exceed a rolling cap when activity spans multiple 30-day windows; this is expected and is not a cap violation.

The model deliberately does not infer family, friendship, household, workplace, shared control, or other private relationships.
- Shared counterparties and small networks are not risk labels and never trigger enforcement.
- Organic controls are measured alongside attack scenarios; concentration alone is not evidence of abuse.
- This experiment does not decide whether an exchange is genuine or whether a user is trustworthy.

## Next evaluation questions

Compare exposure concentration and caps across repeated-pair, trusted-hub, ring, KYC-collusion, distributed-network and organic-control scenarios. Review attack efficiency together with the exposure retained by ordinary single-partner and small-network users before considering any production design.


## Group-level evaluation

The experiment matrix also reports lifetime exposure distribution and capped-contribution counts for synthetic evaluation groups. In organic control, groups are generated archetypes (including single-partner and other ordinary profiles); in attack scenarios, coordinated/target groups come only from the isolated simulation oracle. These labels are report-only ground truth and are never inputs to the exposure calculation or a live detector. Compare organic profile cap pressure against coordinated-account exposure rather than interpreting any individual exposure value as proof of abuse.
