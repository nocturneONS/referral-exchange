# Signal provenance and independence

## Purpose

The moderation policy consumes a count of distinct behavioral evidence signals. That count must not be produced by counting feature columns. Several metrics can be transformations of the same exchange events and therefore are not independent evidence.

## Aggregation contract

`deriveIndependentRiskEvidence` is a deterministic, conservative aggregation layer.

A behavioral observation must include:
- a stable signal ID;
- a trusted evidence domain;
- an observation timestamp;
- one or more source event IDs;
- optional explicit upstream signal dependencies.

The aggregator merges observations into one evidence cluster when any of the following holds:
1. they belong to the same evidence domain in the evaluation;
2. they reuse at least one source event ID;
3. one explicitly declares the other as an upstream dependency (including transitive dependencies);\n4. trusted server-side evidence assigns the same verified correlation-group ID to observations derived from one underlying action or coordinated campaign.

This deliberately means that volume, counterparty concentration and reciprocity features from the same exchange-behavior domain count as one signal, not three. A derived risk score cannot become a new independent signal merely by being emitted as another feature.

The output has separate fields:
- `distinctRiskSignals`: number of independent behavioral evidence clusters;
- `signalDays`: number of UTC calendar days on which behavioral observations occurred;
- `networkContextObservations`: context-only network observations;
- `activityVelocityObservations`: context-only activity acceleration observations.

Persistence over several days does not manufacture additional independent domains. It is measured separately by `signalDays`.

## Cross-account campaign context\n\n`deriveCrossAccountCampaignContext` can surface a verified correlation group spanning multiple accounts for human investigation. This is a separate, non-punitive output: its risk-signal contribution is always zero and automatic enforcement is always false. A shared verified campaign marker is investigative context, not proof that every linked account knowingly participated. Each account requires its own attributable evidence and human review before any adverse decision. Network/device/household proximity is not sufficient to create a verified correlation group.\n\n## Cross-account campaign context

`deriveCrossAccountCampaignContext` can surface a verified correlation group spanning multiple accounts for human investigation. This is a separate, non-punitive output: its risk-signal contribution is always zero and automatic enforcement is always false. A shared verified campaign marker is investigative context, not proof that every linked account knowingly participated. Each account requires its own attributable evidence and human review before any adverse decision. Network/device/household proximity is not sufficient to create a verified correlation group.

## Context-only evidence

Shared counterparties, network proximity, component membership, small-community structure and raw activity acceleration are contextual. They do not contribute to `distinctRiskSignals` and cannot independently trigger KYC, reputation caps or enforcement.

## Trusted provenance requirements

- Domain assignments and source-event IDs must be produced by trusted server-side ingestion, not accepted from clients.
- Event IDs must identify the underlying immutable event or source record consistently across derived features.
- Upstream dependencies must be preserved through transformations.\n- Verified correlation-group IDs may only be assigned from attributable underlying actions or campaign records. They must not be inferred from shared IP, device, household, geography or other proximity alone.\n- Aggregation is scoped to one evaluated subject/case. A correlation group can prevent duplicate evidence within that case, but must never transfer guilt, reputation penalties or sanctions to linked accounts.
- Missing provenance on a behavioral signal is a validation error, not permission to count it as independent.
- Domain taxonomy changes require a versioned review because splitting one domain can inflate independent-signal counts.

## Study coverage and limitations

The `signal-provenance` CLI study checks correlated same-domain features, shared events across domains, truly separate domains, derived feature chains, multi-day persistence, context-only observations, event-ID splitting across domains with verified correlation provenance, distinct verified campaigns, and cross-account campaign context that cannot transfer liability.

These are synthetic bookkeeping tests. They do not estimate fraud prevalence, detector precision/recall, false-positive rates or the optimal number of signals for KYC. No production threshold or enforcement rule is selected. Before production integration, the ingestion layer must supply verified provenance and the domain taxonomy must be reviewed against real feature lineage.
