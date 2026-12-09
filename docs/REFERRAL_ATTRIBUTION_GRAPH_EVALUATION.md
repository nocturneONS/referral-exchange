# Referral attribution and graph evaluation

## Purpose

This experiment adds an explicit, synthetic product-level referral-attribution record: an inviter account, an invitee account and an invitation timestamp. It evaluates observable graph structure without modifying the domain account model or treating common invitation paths as proof of collusion.

## Metrics

- Root count and maximum/mean referral depth.
- Maximum direct invites by one account, top-inviter share and inviter HHI.
- Median delay between an invitee's own invitation and their first downstream invitation.
- Share of recorded invitations occurring in the latest 48 hours.

The graph validator rejects unknown accounts, self-referrals, duplicate parents, invalid timestamps and cycles.

## Matched comparisons

Three deterministic patterns are evaluated over three seeds:

1. **Single-inviter burst vs distributed viral growth** — same invite count and timestamp schedule, but one side concentrates invitations at one inviter while the other branches across inviters.
2. **Campaign fanout exact match** — an attack-labelled and legitimate-campaign-labelled graph with identical observable structure.
3. **Organic tree exact match** — an attack-labelled and organic-viral-growth-labelled graph with identical observable structure.

Hidden labels are applied only after metrics are computed for each graph.

## Interpretation and safeguards

Graph structure can describe how referrals propagate, but cannot establish intent. Popular creators, legitimate marketing campaigns, small communities and organic viral growth may naturally create concentrated or deep referral trees. Exact graph matches are inherently indistinguishable from these observations alone.

This is an isolated simulation type, not a production schema or enforcement feature. It does not infer family, friendship, household, workplace or other private relationships. It does not use IP, devices or shared networks. No classifier, risk score, threshold, KYC escalation, reputation penalty, influence cap, moderation action or ban is introduced.

Production referral attribution semantics, missing-data behavior, abuse of attribution links and user transparency need separate review before any implementation decision.
