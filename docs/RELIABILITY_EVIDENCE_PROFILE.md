# Reliability evidence profile v0.1

## Purpose and separation

The reliability profile describes the quality and provenance of evidence used to understand exchange history. It is intentionally independent from the reputation evidence profile.

- **Reputation** describes observed user activity and exchange history: eligible completions, recency, age and counterparty distribution.
- **Reliability** describes the evidence supporting that history: source provenance, confirmation consistency, source completeness, dispute outcomes, reversals, ingestion timing and corrections.

Neither profile produces a combined score. High activity does not make weak evidence reliable, and a small sample does not make a user unreliable.

## Reported dimensions

- Provenance counts: provider-verified, mutually confirmed and unilateral-claim records.
- Source completeness: complete, partial and missing records, with a complete-share denominator.
- Confirmation consistency: consistent, conflicting and incomplete confirmations. Provider records can be marked not applicable. The consistency rate denominator excludes not-applicable rows.
- Dispute outcomes: resolved and unresolved disputes, with the denominator limited to disputed records.
- Reversals: count and share over all records.
- Ingestion timing: median delay between source occurrence and trusted recording.
- Corrections: number of records corrected and total correction count.

Every rate exposes its denominator. A null rate means there were no eligible observations; it must not be interpreted as zero reliability.

## Interpretation boundaries

- Provider verification, mutual confirmation and unilateral claims are categories, not arbitrary numerical weights.
- Mutual confirmation can be collusive; agreement is not proof of honesty or independent identity.
- Missing/partial source data describes evidence coverage, not user misconduct.
- Disputes, reversals, late ingestion and corrections are descriptive signals. None independently creates a negative reputation penalty or sanction.
- No minimum sample threshold, confidence label or reliability score is applied. Small samples require caution rather than an automatic negative conclusion.
- The module does not infer that repeated corrections or late events are malicious; source systems may legitimately backfill or amend records.

## Trust boundary and limitations

deriveReliabilityEvidenceProfile is a pure calculation over normalized, single-subject records and rejects cross-subject input. Inputs must be produced by authenticated server-side adapters. The module does not authenticate providers, validate signatures, fetch source records, or independently prove that two confirmations came from separate people.

The current Event Registry reference model does not yet contain all fields needed to derive provider attestations, participant confirmation consistency, source completeness or ingestion delay. A future adapter must populate these fields from trusted source records; do not fabricate them from client-submitted flags.

This module is a descriptive reference model only. It is not integrated into production storage, the Trust Engine policy router, account ranking, KYC or enforcement.
