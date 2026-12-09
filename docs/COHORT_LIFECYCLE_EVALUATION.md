# Account-creation cohort lifecycle evaluation

## Question

Can account-creation cohorts and time-to-first-exchange add descriptive context beyond exchange-network structure, without inferring private relationships?

## Added lifecycle features

Feature schema 1.2.0 adds:

- firstExchangeLagHours: time from account creation to the first recorded exchange event for that account.
- sameDayCohortFirstExchangeWithin48hShare: share of accounts created on the same UTC calendar day whose first exchange occurs within 48 hours of account creation.
- sameDayCohortMedianFirstExchangeLagHours: median first-exchange lag among active members of that same-day cohort.
- sameDayCohortActivationLagIqrHours: interquartile range of first-exchange lags in the cohort.

The 48-hour window is a descriptive measurement used in this experiment, not a risk threshold. The cohort is defined by UTC account-creation date only; no IP, device, shared-network or relationship inference is performed.

## Experiment design

Each comparison contains two separate 12-account creation cohorts, with one first exchange per account and older counterpart accounts. Three deterministic seeds are used.

1. rapid_activation_vs_staggered_onboarding: same-age cohorts; one side activates all accounts shortly after signup, while the other has staggered activation over ten days.
2. synchronized_promotion_exact_match: both sides have the same synchronized activation profile, representing an ordinary promotion or launch cohort.
3. prepared_cohort_exact_match: both sides have the same delayed activation profile, representing prepared accounts that begin activity much later after signup.

Labels are joined only after each side's features have been extracted separately. This avoids mixing the attack-labelled and honest-labelled cohorts into a single cohort statistic.

## Interpretation

Cohort activation timing adds descriptive information in the constructed synchronized-versus-staggered comparison. But the exact promotion and prepared-cohort counterexamples show that the same lifecycle pattern can be produced by legitimate users. Cohort synchronization is therefore not a fraud verdict and must never be used alone for enforcement.

The current synthetic experiment does not model referral graph edges, payment behavior, device signals, real-world fraud prevalence or the quality/completeness of production event timestamps. It does not validate any operational threshold.

## Safeguards

- No classifier, risk score, threshold, KYC escalation, reputation penalty, influence cap, moderation or ban.
- No IP, device, shared-network or private-relationship inference.
- No production policy selected.
- Missing or delayed event data can materially distort lifecycle features.