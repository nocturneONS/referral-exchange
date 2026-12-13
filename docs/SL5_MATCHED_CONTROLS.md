# SL5 matched organic control design

## Purpose

Adversarial scenario campaigns now include an organic background control with the same number of exchanges as the generated adversarial pattern. This prevents the previous structural confound in which nearly all activity was assigned to a tiny coordinated cohort while the remaining accounts had no history.

## Exchange accounting

- `--exchanges=N` continues to mean N generated scenario/attack exchanges.
- For every non-`organic_control` scenario, the evaluator adds N additional organic control exchanges.
- Organic control edges are sampled only from accounts outside the analyst-oracle coordinated set.
- The standalone `organic_control` scenario remains N total organic exchanges and has no additional control layer.
- Result metadata separates attack and control exchange counts and IDs.

For the default 500-account, 25-founding-user, 1200-exchange campaign, adversarial scenarios therefore contain 1200 pattern exchanges plus 1200 organic background exchanges. This is an intentional change in total exchange volume; compare cohort-level rates and distributions, not raw campaign totals.

## Safety and interpretation

The controls are synthetic and use the same status/evidence-generation rules as the attack pattern. They do not model every legitimate user behavior. Cohort labels remain analyst-only and are joined after observable evidence derivation. Mutual confirmation is not provider verification. Reports remain descriptive and do not produce fraud scores, restrictions, KYC triggers or enforcement decisions.

## Running

Use the dedicated GitHub Actions workflow **SL5 Matched Evidence Matrix**. It runs tests, typecheck, build and the seven-scenario matrix. It deliberately does not run Neon integration: this campaign is local-only and does not need database credentials or writes.

## Known independent Neon integration issue

The broader CI workflow's Neon integration suite currently fails if the shared role `referral_exchange_marketplace_runtime` already exists. The test setup creates this role unconditionally. The matched matrix workflow intentionally avoids this unrelated database test. The role lifecycle still needs a separate safe fix before relying on Neon integration as a green gate.
