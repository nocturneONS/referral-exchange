# SL7 — Diverse scenario campaign

## Goal

SL7 broadens the research portfolio rather than optimizing a single detector. It deliberately covers diverse adversarial topologies, temporal patterns, referral/admission abuse, evidence-integrity cases, and legitimate high-activity counterexamples.

## Scenario catalogue

The campaign catalog contains 25 named cases across nine families:

- Organic controls: steady multi-partner use, small communities, seasonal returns, launch promotions, high volume, delayed confirmation, unresolved disputes, provider coverage gaps.
- Coordination: trusted hubs, closed rings, distributed networks.
- Identity/control: Sybil common-controller cohorts and collusion among distinct verified identities.
- Exchange patterns: repeated-pair farming with honest lookalikes.
- Temporal patterns: rapid bursts and dormant returns.
- Cohort patterns: prepared cohorts and synchronized activation.
- Referral graphs: inviter fanout and multi-layer invitation cascades.
- Admission/referral integrity: compromised recommenders and collusive referral claims.
- Evidence integrity: unilateral claims and post-confirmation reversals.
- Moderation/fairness and evasion: persistent anomalies after verification and camouflage through broader counterparties.

## Executed study families

The runner executes nine existing deterministic study families in one reproducible report:

1. Attack topology evidence evaluation (seven topologies, including a pure organic baseline).
2. Temporal identifiability (three matched patterns across configured seeds).
3. Combined behavioral signals (six patterns, including exact-match honest controls).
4. Account-creation cohort lifecycle (three patterns).
5. Referral attribution graphs (three patterns).
6. Admission pathways.
7. Recommender accountability.
8. Exchange evidence quality.
9. Moderation cohort calibration.

The catalog is a coverage map into existing fixtures. It does not claim that every catalog row is an independently parameterized attack generator; future iterations should expand the underlying generators and add multi-factor combinations.

## Default campaign size

- Five deterministic seeds.
- Seven attack-topology evidence runs.
- 15 temporal matched pairs.
- 30 combined-signal matched pairs.
- 15 cohort-lifecycle comparisons.
- 15 referral-graph comparisons.
- All fixed admission, recommender, evidence-quality and moderation fixtures.

The exact output counts are emitted in both JSON and Markdown artifacts.

## Interpretation and safety

- Evaluation labels and oracle truth stay outside feature extraction.
- Honest and ambiguous cases are first-class controls, not afterthoughts.
- Provider gaps, unresolved claims and delayed confirmations are not treated as proven fraud.
- KYC verifies an identity claim, not honest behavior.
- Network topology and repeated counterparties are descriptive context, not proof of shared identity or private relationships.
- No production classifier, threshold, risk score, automatic KYC, restriction, reputation penalty, moderation action or ban is selected.
- Local synthetic execution only: no Neon writes, account creation, auth, Marketplace calls, provider callbacks or real referral links.

## Running

`npx tsx packages/simulation-engine/src/sl7-cli.ts --run-id=sl7-local --seeds=101,202,303,404,505`

Workflow: `.github/workflows/sl7-diversity.yml`.
