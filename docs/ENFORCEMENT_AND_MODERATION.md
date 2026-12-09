# Enforcement & Moderation Policy

## Separation of responsibilities

| Component | Responsibility | Forbidden responsibility |
|---|---|---|
| Detection / feature analysis | Describe anomalies and evidence | Ban, declare guilt |
| Risk evaluation | Recommend a verification or review step | Make final disciplinary decisions |
| Identity verification | Confirm identity through an approved provider | Certify transaction honesty |
| Moderation queue | Route and preserve cases | Automatically resolve cases |
| Human moderator | Review evidence and user explanation | Make undocumented decisions |
| Audit log | Preserve policy version, evidence references and decision history | Store raw identity documents |

## Escalation

- **Normal:** no meaningful repeated signal; ordinary platform operation.
- **KYC requested:** multiple distinct risk signals observed across separate days. The account is not labelled fraudulent. While verification is pending, new reputation influence may be capped as a reversible precaution.
- **Manual review:** relevant signals persist after KYC or recur after a prior moderation case. The moderator reviews transaction context, network context, identity-provider outcome and the user's explanation.
- **Human outcome:** clear, monitor, temporary restriction or ban. Every adverse decision requires a reason. A ban must have an appeal path.

## KYC principles

- Request KYC proportionately; do not make it the default onboarding requirement.
- A successful KYC result proves only that the provider verified an identity under its process.
- Failed, expired or unavailable KYC is not independently proof of abuse.
- Never award a large reputation bonus merely for KYC.
- Do not infer common ownership solely from shared IP, household, device or geography.
- Keep raw documents with the KYC provider wherever possible. The platform should retain only the minimum status and provider reference needed for audit and legal obligations.

## Human review requirements

Moderators must see the evidence and its limitations, the timeline, relevant counterparties, previous checks and any user response. They must be able to reverse a mistaken flag. Ban decisions require a written reason, decision timestamp, moderator identity and an appeal route.
