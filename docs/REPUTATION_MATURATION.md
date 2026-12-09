# Direct-activity reputation maturation

## Purpose

This is a scenario-only experiment for testing whether influence from completed exchanges should become more useful gradually as an account demonstrates sustained direct activity. It is not a production reputation score or policy.

## Experimental stages

| Stage | Own prior successful completed exchanges | Time since first successful exchange | Successful exchanges in latest 30 days | Influence weight |
|---|---:|---:|---:|---:|
| none | 0 | — | — | 0.00 |
| provisional | 1+ | 0+ days | not required | 0.20 |
| developing | 2+ | 7+ days | 1+ | 0.40 |
| established | 4+ | 30+ days | 1+ | 0.70 |
| mature | 8+ | 90+ days | 2+ | 1.00 |

The highest stage whose requirements are all met is used. Account age alone cannot advance a stage. Dormant accounts do not retain the mature stage merely because calendar time passes: recent direct activity is required.

## Exchange-start calculation

For every successful completed exchange, each participant's contribution to the other is snapshotted before the current exchange is counted. Only that source account's own prior successful completed exchanges are used. Failed, pending, disputed and future events do not count. Incoming influence is never fed back into a participant's own maturity.

## Referral integration

An explicit inviter-to-invitee edge is used only to segment report output. It does not create reputation, multiply influence, discount influence, or establish that a referral is abusive. The same exchange history must produce identical contribution weights with or without referral metadata.

## Safeguards and limitations

- Weights and stage requirements are experimental parameters; no production policy is selected.
- A mature stage is not proof of honesty, identity, or future reliability.
- Repeated or collusive completed exchanges can still create misleading activity history; the model does not validate whether exchanges are genuine.
- A legitimate newcomer can use the service immediately; the experiment does not block transactions or reduce access.
- No classifier, risk score, threshold, automatic KYC escalation, reputation penalty, influence cap, moderation or ban is introduced.
- No IP, device, shared-network or private-relationship inference is used.
