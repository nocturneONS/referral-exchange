# Reputation maturation adversarial stress test

## Purpose

This scenario-only experiment tests whether the experimental direct-activity maturity stages can be reached through reciprocal/repeated completed exchanges, whether ordinary broad-partner activity is treated similarly, and whether a mature inviter can transfer maturity to new accounts.

## Scenarios and results

The deterministic fixtures contain three comparisons:

1. **Repeated-pair ring vs broad organic partners.** Both cohorts have ten successful completed exchanges per focal account, with eight older events and two in the latest 30 days. The ring repeats the same counterpart; the organic cohort uses ten distinct counterparties. Both satisfy the mature-stage activity requirements. This demonstrates that the current maturity calculation does not assess exchange authenticity or partner concentration.
2. **Identical repeated-pair histories.** Attack-labelled and honest-labelled cohorts receive exactly the same event schedule and exchange topology. Their maturity vectors must be identical. No model using only these observables can infer intent.
3. **Mature inviter vs referred newcomers.** An inviter has its own prior exchange history and recent activity. Six referred accounts have two recent direct exchanges each. The inviter can be mature while invitees remain developing; no reputation is inherited through the referral edge.

## Interpretation

The experiment exposes a real limitation in the current maturity prototype: a coordinated group can manufacture the *observable history* required by its stages if the platform treats every completed exchange as equally valid evidence. Adding age or recency requirements does not solve this if the attacker can sustain reciprocal activity long enough.

The result does not mean that ordinary users with repeated partners are suspicious. The exact matched-history case proves that honest and abusive intent can be observationally identical. Counterparty diversity must not be used as a standalone guilt rule; small communities and recurring counterparties are legitimate.

## Safeguards

- Referral attribution never adds, transfers, multiplies or discounts reputation.
- Incoming influence is not propagated to another account.
- Only each account's own prior successful completed exchanges contribute to its experimental maturity.
- Labels are used only after feature extraction to compare synthetic cohorts.
- No production weights, classifier, risk score, thresholds, KYC escalation, reputation penalty, influence cap, moderation or ban are selected.
- No private relationship, IP, device or shared-network inference is used.

## Limitation and next research question

The current prototype measures successful completion records, not the quality or authenticity of the underlying exchange. Further research should model independent evidence quality, disputes and reversals, counterparty-confirmed completion, time-delayed settlement and economic friction—while preserving an immediate usable service for newcomers and avoiding automatic enforcement. A single counterparty or small community must not be penalized merely for being small.
