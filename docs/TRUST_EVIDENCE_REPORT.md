# Trust evidence report v0.1

## Purpose

The Trust Evidence Report presents two independently derived evidence profiles for the same subject and evaluation timestamp. It is a reporting contract, not a trust score or policy decision.

## Two independent axes

### Reputation — observed exchange history

Uses the direct-exchange reputation profile to describe eligible completed exchanges, provider-verified completions, mutual confirmations, unilateral claims, dispute outcomes, reversals, recency and counterparty concentration.

### Reliability — quality and provenance of evidence

Uses the reliability profile to describe source provenance, completeness, confirmation consistency, dispute outcomes, reversals, ingestion delay and corrections.

These axes answer different questions. Reputation does not prove that the underlying evidence is independently trustworthy. Reliability does not prove that the user is honest or that the observed activity is valuable.

## Comparability rules

- Both profiles must refer to the same subject and exact evaluation timestamp.
- The two sample sizes are not directly comparable: reputation counts eligible completions; reliability counts all normalized evidence records, including claims, disputes and reversals.
- Empty or small samples are not negative findings.
- The report retains the original profiles rather than recomputing or weighting their metrics.

## Explicit non-decisions

The report has no combined score, rank, trust tier, fraud probability, eligibility result, KYC request, restriction or ban. Conflicting evidence, missing sources, reversals and late records remain descriptive observations requiring context and, where appropriate, human review through a separately designed process.

## Trust boundaries

Both profiles must be built from trusted server-side normalized records. Client-submitted confirmation flags are not authoritative. Mutual confirmation can be coordinated and does not establish independent identity.

The current Event Registry reference model does not yet contain every field required by both profiles. A future adapter must derive missing provenance, source completeness and confirmation fields from authenticated sources; do not infer them from network proximity or client claims.

This module does not connect to production storage, account ranking, KYC or enforcement.
