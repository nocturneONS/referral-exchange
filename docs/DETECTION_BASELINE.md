# Milestone 1.6 — Detection Baseline & Adversarial Evaluation

## Purpose

This milestone measures whether observable behavioral features differ between analyst-labelled synthetic groups. It does not ship a fraud classifier, a reputation score, automatic account restrictions, or automatic bans.

## Evaluation boundary

- Feature extraction receives only synthetic accounts and exchanges.
- The evaluation layer may receive analyst-side group labels and attack oracle IDs.
- Oracle labels, hidden controllers, campaign IDs, account archetypes and cohort labels must never become detector input features.
- In the organic control run, synthetic archetypes are used only to label evaluation cohorts (for example, steady, single-partner, multi-partner, returning and inactive-aged). They are not passed as features to a detector.
- These are behavior profiles, not claims about personal relationships. The project does not attempt to infer whether users are relatives, friends, colleagues or members of a community.
- Each labelled group is compared with all accounts outside that group in the same synthetic run.
- Groups may be labelled `honest`, `adversarial` or `unknown`; labels are evaluation metadata only.

## Network context is not guilt

- Shared counterparties, small connected components, reciprocal contacts or repeated exchanges with one partner are descriptive context only.
- Network context alone must not trigger KYC, reduce reputation, label an account suspicious or cause moderation.
- No inference is made about family, friendship, household, workplace, shared IP, device ownership or common identity from a graph.
- Network patterns can help a human understand a case only when independent, concrete behavioral evidence already exists.
- Legitimate users may naturally exchange referrals within a small circle. The platform does not require them to prove the nature of that relationship.

## Reported statistics

For each numeric feature and labelled group the report includes sample size, mean, median, p90, standardized mean difference, Cliff's delta and histogram overlap. These are descriptive separability measures, not calibrated probabilities. No threshold is inferred from effect size and no confusion matrix is emitted because no detector rule has been approved.

## Graduated response policy

1. A single anomaly does not trigger enforcement.
2. Repeated, distinct behavioral risk signals across multiple days may request identity verification (KYC). Network-only observations do not count as qualifying behavioral signals.
3. KYC confirms an identity claim, not the honesty of an account or its exchanges.
4. Persistent independent risk signals after successful KYC, or recurrence after a previous verification/moderation case, may be referred to a human moderator.
5. A failed or incomplete KYC check is not, by itself, proof of fraud and does not automatically ban an account.
6. Only a human moderator can clear, monitor, temporarily restrict or ban an account. A ban requires a written reason and an appeal path.
7. Automated risk handling may temporarily cap the influence of new exchanges on reputation; it must not silently erase existing reputation or equate suspicion with guilt.

## Privacy and data minimization

The Trust Engine stores verification status and provider reference metadata only where operationally necessary. It must not store raw identity-document images or document numbers in the trust graph, feature dataset, event exports or simulation fixtures. A production KYC integration requires a separate privacy, security, retention and vendor review.

## Limitations

- Synthetic groups are simplified and do not represent the full diversity of legitimate users.
- A group topology is not proof of collusion; many ordinary users have small or overlapping networks.
- KYC does not prevent collusion among real people.
- Feature overlap is expected; low overlap in one synthetic run is not sufficient evidence for a production decision.
- Before a production detector exists, false-positive rates, calibration, appeal outcomes and moderator workload cannot be claimed as validated.
