# Admission pathways: recommendation or completed referral

## Decision under study
Test two routes to unlock active marketplace participation:
1. A recommendation (vouch) from an eligible existing member.
2. A completed referral, confirmed by its sender.

This is an experiment, not an approved production gate. It must not be used to block account creation, browsing, learning, or completing the onboarding steps.

## Recommended product shape
- Allow anyone to create an account and browse the marketplace.
- Before a user can publish offers or initiate live exchanges, ask for either a member recommendation or a qualifying completed referral.
- Treat both routes as admission evidence only. They do not award reputation, maturity, reliability, or trust to the new account.
- Do not transfer the recommender's reputation to the invitee.
- Do not make the recommender automatically liable for the invitee's later conduct.
- Keep an accessible fallback for people who have neither route yet (for example, a transparent waitlist or a small, low-impact first exchange after manual/automated evidence review). Avoid a permanent closed loop where only existing members can bring new users.

## Critical distinction: sender confirmation vs independent verification
A sender clicking "confirmed" is a useful second-party attestation, but it is not independent proof. A coordinated pair can confirm each other's claims. Where technically available, prefer a provider-side callback, referral attribution record, or other verifiable completion evidence. Provider verification proves only the narrow event it reports; it does not prove honesty, genuine value, or long-term reliability.

Do not require every referral to be from one particular provider. Referral programmes differ and some providers expose no verification API. Keep evidence levels explicit rather than pretending all confirmations are equivalent.

## Recommendation safeguards to research
- Define "eligible recommender" separately from raw account age or a single completed exchange.
- Make recommendation capacity configurable and test different limits; do not select a quota by intuition.
- Track recommendation attribution and repeated patterns for evaluation, but do not penalize shared networks or a recommender solely because an invitee is later disputed.
- A recommendation is not a guarantee and cannot mint reputation.
- Consider a probationary/limited action tier for new entrants rather than denying access outright.

## Experiments required before selecting a policy
Compare open access, recommendation-only, recommendation-or-sender-confirmed referral, and recommendation-or-provider-verified referral. Include honest newcomers with no social graph, honest referral users, colluding pairs, coordinated invitation rings, compromised/abandoned recommender accounts, and legitimate users whose provider does not expose a verification API.

Measure honest admission and exclusion rates, controlled-campaign admission, time-to-first-exchange, concentration of admissions by recommender, and the number of users stranded without an eligible path. Keep ground-truth labels out of the admission decision.

## Non-goals
No production access gate, KYC requirement, reputation score, risk score, automatic ban, or arbitrary threshold is introduced by this study.
