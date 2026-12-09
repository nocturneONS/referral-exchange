# Recommender accountability and direct-pair transaction controls

## Design question

Should a member who recommends a newcomer share consequences if that newcomer later commits confirmed fraud? Should the platform monitor or prohibit direct exchanges between the recommender and invitee?

These are separate controls and must be evaluated independently.

## Proposed separation of duties

- **Recommendation attribution:** records who vouched for whom. It is context for accountability, not proof of shared control.
- **Direct-pair monitoring:** observes exchanges between the two accounts for reciprocal patterns, unusual concentration, rapid cycling, reversals, and other transaction evidence. A referral edge or repeated interaction alone is not proof.
- **Direct-pair prohibition:** an optional hard rule preventing the recommender and invitee from exchanging directly. This blocks a simple bilateral loop but can exclude legitimate trades between friends, colleagues, or members of a small community. It also does not stop indirect routing through third parties.
- **Sponsor liability:** sanctions the recommender only after referred-member misconduct is independently confirmed under a documented evidence and appeal process.

## Liability must not become guilt by association

An invitee can act independently after joining. A single later fraud case should not silently prove that the recommender knew about, coordinated, or benefited from it. Compare immediate one-case liability with higher confirmed-case thresholds and corroborating evidence of deliberate coordination. Unresolved claims, disputes, reversals under review, inactivity, or ordinary poor outcomes must not count as confirmed fraud.

If product policy ultimately chooses strict sponsor responsibility, disclose it before the recommendation is accepted and provide notice, evidence, proportional sanctions, and an appeal path. Consider graduated consequences (recommendation privilege suspension or temporary restriction) before a permanent account ban. The experiment does not select a policy.

## Monitoring boundaries

Monitor the direct pair and relevant transaction sequence, not private relationships. Do not use shared IP, household, device, workplace, or network membership as standalone evidence. Repeated exchanges may be legitimate. Compare suspicious patterns against honest recurring-pair controls.

## Experiment

The deterministic fixture contains two honest invitees who trade with the recommender, one independently acting confirmed-fraud invitee, two coordinated confirmed-fraud invitees, one unresolved case, and one inactive invitee. It compares:
- no extra controls;
- direct-pair monitoring without automatic enforcement;
- a blanket direct-pair transaction ban;
- sponsor liability after one confirmed case;
- sponsor liability after two confirmed cases.

This isolates the trade-off between blocking simple bilateral farming, preserving honest exchanges, and exposing recommenders to collateral sanctions.

## Non-goals

No production ban, reputation transfer, risk score, automatic inference of shared identity, or production threshold is introduced. This is a policy experiment only.
