# Graduated anomaly detection, verification and enforcement

## Operating principle

Unusual activity is a reason to observe more carefully, not a verdict. The platform should use a graduated, explainable process. High activity by itself is not abuse: compare changes against an account's own history, relevant cohort baselines, transaction outcomes, and independently meaningful behavioral evidence.

## Escalation stages

1. **Baseline observation** — retain time-windowed activity, counterparties, completion/dispute outcomes, and referral attribution. Avoid fixed global volume limits as the sole trigger.
2. **Enhanced monitoring** — when multiple independent signals appear in a short window, observe the account and relevant transaction relationships more closely. This stage does not itself reduce reputation or restrict ordinary use.
3. **Verification request** — if distinct signals persist across multiple days, request proportionate identity verification where justified. Avoid repeated requests while verification is pending.
4. **Post-verification observation** — KYC verifies an identity attribute; it does not prove honest conduct. Continue behavioral monitoring after verification.
5. **Human review** — persistent independent signals, repeated substantiated cases, or unresolved evidence requiring judgment go to a moderator with reason codes and an auditable evidence record.
6. **Proportionate action** — clear, continue monitoring, temporarily restrict, or ban only after human review. A ban requires written reasons and an appeal path.

## What counts as a useful pattern

Potentially meaningful combinations include:
- a sharp acceleration relative to the account's own established activity, together with other independent signals; raw acceleration alone remains contextual and must not trigger KYC or enforcement;
- synchronized activation of a referral cohort plus concentrated, repetitive exchange patterns;
- reciprocal loops or repeated reversals combined with weak/contradictory transaction evidence;
- repeated suspicious patterns across several members of the same referral branch;
- persistent behavior after an initial warning or verification request.

No single pattern is conclusive. Repeated counterparties, a small community, a promotion-driven burst, seasonal activity, or a legitimate high-volume user can resemble some attack patterns. Compare against matched organic controls.

## KYC boundaries

- KYC is an identity-assurance step, not a fraud score and not proof of good conduct.
- A failed, unavailable, or incomplete verification result is not by itself proof of fraud. If independent behavioral anomalies persist, route the case to human review because of the behavior; record verification status as context only.
- Request verification only when the observed risk context justifies the friction and the request is proportionate.
- Offer a documented alternative or appeal path for users who cannot complete the chosen verification method.
- Minimize collected attributes, restrict access, encrypt records, define retention/deletion periods, and assess provider security and applicable privacy obligations before production use.
- Do not expose identity documents to recommenders or counterparties.

## Prohibited shortcuts

- No automatic ban from anomaly detection or KYC failure alone.
- No standalone escalation from shared IP, device, household, geography, or social proximity.
- No guilt-by-association sanction based only on referral lineage.
- No reputation transfer from inviter to invitee or vice versa.
- No hidden, unreviewable risk score as the sole basis for a material decision.

## Current implementation boundary

The simulation policy exposes enhanced monitoring, KYC request, and human-review recommendations. It never issues an automatic ban. Moderator bans require a written reason and an appeal path. This is an experimental policy model, not a production KYC integration or an approved threshold set.\n\n## Cohort pathway calibration\n\nThe `moderation-cohorts` study runs matched synthetic policy-pathway fixtures for high-volume organic users, promotion spikes, small communities and repeat counterparties, alongside rapid and persistent coordinated-abuse stress cases. It verifies routing behavior only; it is not a detector benchmark and does not estimate real-world false-positive or fraud rates. Raw activity acceleration, shared-network context, and KYC failure/unavailability alone must not trigger KYC, reputation caps or moderation. Upstream signal independence remains an explicit integration requirement.
