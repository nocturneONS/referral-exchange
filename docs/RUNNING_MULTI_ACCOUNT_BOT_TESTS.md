# Running the multi-account bot smoke test

The first automated bot runner is intentionally read-only. It validates separate identities, private-list isolation, public search, secret-field exclusion, and administrator authorization without creating or changing referral records.

## Test actors

Provision three separate users in the Neon Auth instance used by the private E2E Worker:

- `bot_owner`: ordinary user
- `bot_requester`: ordinary user, distinct from bot_owner
- `admin_moderator`: dedicated test administrator

The admin role must be granted only to the dedicated test identity in the isolated E2E database. Never reuse a production administrator or a real user's account.

## GitHub Actions secrets

Add these repository Actions secrets. Each value must be a fresh, short-lived Neon Auth API JWT for the matching test identity:

- `E2E_BOT_OWNER_TOKEN`
- `E2E_BOT_REQUESTER_TOKEN`
- `E2E_ADMIN_MODERATOR_TOKEN`

Tokens are not printed by the workflow or runner. Because API JWTs expire, refresh the secrets before manually dispatching the workflow. Do not commit tokens, passwords, cookies or auth state files.

## Run

GitHub → Actions → “Referral Exchange — multi-account bot smoke” → Run workflow.

The runner hard-rejects any API URL other than the private test Worker. It does not accept a production URL override.

## Current coverage boundary

This first runner is read-only. It does not yet create offers, submit provider proposals, make moderation decisions, create exchange requests, complete/cancel exchanges, or file reports. Those mutating flows will be enabled only after a run-scoped fixture/cleanup mechanism is in place and every created record can be proven to belong to the isolated test branch and current run marker.

The API's report workflow and exchange dispute workflow are not treated as a formal user appeal workflow.
