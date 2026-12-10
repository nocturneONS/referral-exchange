# Trust Engine v0.1 — explainable evidence routing

## Status

This is the first executable Trust Engine policy router. It is a deterministic TypeScript reference implementation, not a production service, fraud classifier, reputation score or automatic enforcement system.

## Input contract

- One evaluated subject and an explicit evaluation timestamp.
- Behavioral observations are constructed from existing Event Registry IDs. The engine resolves each event and domain from the registry and requires the event subject to match the evaluated subject.
- Each behavioral observation must be from exactly one evidence domain.
- Network and activity-velocity observations are accepted only as context.
- KYC state, activity acceleration and prior case/request counts are policy context, not independent evidence.

## Decision flow

1. Validate subject, timestamps and input collections.
2. Resolve ledger-backed behavioral evidence for that subject.
3. Aggregate evidence conservatively: same-domain observations, shared event IDs and declared dependencies merge into one cluster.
4. Keep network and velocity context outside the risk-signal count.
5. Produce separate rolling 24-hour, 72-hour and 7-day evidence summaries. The current policy uses only the 7-day window; shorter windows are exposed for evaluation, not independent enforcement thresholds.
6. Pass deduplicated 7-day counts into the existing graduated moderation policy.
7. Return a versioned, explainable state: normal, enhanced monitoring, verification requested or human review.

## Safeguards

- No caller-provided event domain or event ID is trusted as proof; IDs must resolve in the ledger.
- Cross-subject observations are rejected.
- Evidence dated after the evaluation timestamp is rejected.
- Activity acceleration alone never escalates.
- Network context alone never escalates.
- Failed or unavailable KYC alone never escalates.
- A ban is never automatic. Human review remains mandatory for adverse final decisions.
- No positive reputation score or permanent reputation penalty is calculated in v0.1.

## Known limitations / next steps

- The in-memory Event Registry is not durable, concurrency-safe or authenticated.
- Verified correlation-group assignment is not yet implemented as a trusted server-side service; the engine does not accept such metadata through its ledger-backed signal adapter.
- The evidence-domain taxonomy is conservative and must be calibrated against matched organic high-activity cohorts.
- Post-KYC persistence is represented in the underlying moderation policy, but v0.1 does not yet ingest a separately versioned post-KYC evidence window.
- Reputation/reliability dimensions, policy audit records, API contracts and production data adapters remain future work.
