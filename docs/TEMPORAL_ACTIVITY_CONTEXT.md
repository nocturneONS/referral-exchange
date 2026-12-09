# Temporal activity context — schema 1.1.0

## Purpose

This change adds observable time-based context to account feature extraction. It is not a detector and does not create an enforcement rule. The objective is to compare a user's recent activity with their own prior behavior and describe broad account-creation cohorts without relying on private relationships, IP addresses, devices or network identity.

## Added account features

- `exchangesLast48h`: count in the latest 48 hours.
- `exchangesPrevious7d`: count in days 7–14 before the as-of time.
- `exchangesPrevious30d`: count in the preceding 30-day baseline window, excluding the latest 7 days (days 7–37).
- `recent7dVsPrior30dRateRatio`: daily rate in the latest 7 days divided by daily rate in the preceding 30 days. It is `null` when there is no prior baseline; no infinite or arbitrary ratio is fabricated.
- `activityReturnAfter14dGap`: descriptive boolean indicating recent activity after a gap of at least 14 days from the preceding event.
- `activeDaysLast7d`: distinct UTC calendar days with an exchange in the latest 7 days.
- `createdAccountsSameDay` and `createdAccountsLast7d`: account-creation cohort sizes. These describe temporal concentration only; they do not imply shared ownership or coordination.

The extractor uses account and exchange records only. It does not read archetypes, cohort labels, attack oracle data, group labels, KYC outcomes, private relationships or identity links as inputs to these features.

## Interpretation safeguards

- A burst can be caused by a promotion, seasonality, a product launch, or a legitimate return.
- A zero prior baseline is represented as unknown, not as an infinite spike.
- Creation cohorts can include unrelated people who signed up at the same time.
- A temporal feature is not independently sufficient to request KYC, reduce reputation, cap influence, restrict, moderate or ban.
- No thresholds, classifier, risk score or automatic action are added.
- The new numeric features are available to the existing descriptive separability report so synthetic groups can be compared; all labels remain evaluation-only.

## Validation

Tests cover within-account acceleration, return after inactivity, UTC account-creation cohort counts, and missing prior baselines. Existing feature schema is versioned forward to 1.1.0.
