# Reputation evidence profile v0.1

## Purpose

This module adds the first descriptive direct-exchange evidence profile to Trust Engine work. It deliberately does not convert exchange history into a score, ranking, penalty or sanction.

## Positive completion evidence

A record contributes to `eligibleCompletedExchanges` only when:
- the record belongs to the evaluated subject and names a different counterparty;
- it is marked completed, or a dispute was resolved in the subject's favor;
- a valid completion timestamp exists;
- verification is provider-verified or mutually confirmed.

Provider verification and mutual confirmation are reported separately. Mutual confirmation is not proof against collusion.

## Excluded from positive evidence

- unilateral claims;
- unresolved disputes;
- disputes resolved against the subject;
- reversed exchanges.

These are reported as separate counts. They do not automatically create a negative reputation penalty. A dispute resolved in the subject's favor restores ordinary eligibility only; it creates no bonus.

## Descriptive dimensions

The profile reports:
- total eligible completed exchanges;
- provider-verified and mutual-confirmation counts;
- unilateral claims, open disputes, resolved disputes and reversals;
- unique counterparties and the share attributable to the most frequent counterparty;
- eligible completions in rolling 30-day and 90-day windows;
- elapsed time since the first eligible completion.

Counterparty concentration is context only. A high share for one partner must not automatically penalize legitimate recurring pairs, small communities or low-volume users.

## Trust boundary

`deriveReputationEvidenceProfile` is a pure calculation over normalized records. It does not authenticate a provider, verify a payload digest or query Event Registry. Only a trusted server-side adapter may construct `TrustedExchangeEvidence`; client-submitted confirmation flags must never be accepted directly.

## Limitations

- No positive reputation points or negative reputation penalties are calculated.
- No fraud probability, KYC request, account restriction, moderation action or ban is produced.
- Provider-verified and mutual-confirmed evidence have different provenance but are not assigned arbitrary weights.
- The model does not yet include dispute-resolution quality, counterparty independence or economic value of a referral.
- The existing scenario-only maturity experiment remains separate; its stage thresholds are not imported as production policy.
