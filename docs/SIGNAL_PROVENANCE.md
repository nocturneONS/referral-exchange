# Signal provenance and independence

## Purpose
The moderation policy consumes distinct behavioral evidence signals, not feature-column counts. Multiple metrics can be transformations of the same exchange events and are not independent evidence.

## Aggregation contract
A behavioral observation requires a stable signal ID, trusted evidence domain, observation timestamp and one or more source event IDs. Optional explicit upstream dependencies preserve derivation lineage.

Observations merge into one evidence cluster when they share an evidence domain, reuse a source event, declare an upstream dependency, or carry the same trusted correlation-group ID. Domain grouping is intentionally conservative: features in one domain count as one evidence unit in an evaluation.

distinctRiskSignals counts independent behavioral clusters. signalDays separately measures UTC calendar days with behavioral observations. Network proximity and activity velocity remain context-only and do not contribute to risk evidence.

## Cross-account campaign context
A verified correlation group spanning multiple subjects may be surfaced for human investigation only. Its individual risk contribution is zero and automatic enforcement is false. A shared marker is not proof that every linked account knowingly participated. Each account needs its own attributable evidence and human review. Network/device/household proximity must never create a verified group.

## Event Registry integration\n\nUse `createLedgerBackedBehavioralObservation` to build behavioral observations from existing ledger event IDs. The helper resolves event IDs and evidence domains from the registry, enforces subject ownership and rejects mixed-domain input. It deliberately does not accept caller-supplied event IDs, domains or verified correlation-group metadata. Runtime validation also rejects malformed arrays and invalid evidence-domain/kind values before aggregation.\n\n## Trusted provenance requirements
- Domain assignments, source-event IDs, lineage and correlation-group IDs must come from trusted server-side ingestion.
- Event IDs identify immutable underlying events consistently across derived features.
- Correlation groups require attributable underlying actions or campaign records, not proximity alone.
- Aggregation is scoped to one evaluated subject/case; no guilt, reputation or sanctions transfer across accounts.
- Missing provenance on a behavioral signal is a validation error, not permission to count it as independent.
- Domain taxonomy changes require versioned review because splitting one domain can inflate independent-signal counts.

## Study coverage and limitations
The synthetic study covers same-domain features, shared events, independent domains, derived feature chains, multi-day persistence, context-only observations, event splitting with verified correlation provenance and non-punitive cross-account context. It validates bookkeeping only; it does not estimate detector accuracy, fraud prevalence, false-positive rates or KYC thresholds. No production enforcement rule is selected.
