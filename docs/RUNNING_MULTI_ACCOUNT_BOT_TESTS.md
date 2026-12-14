# Running the multi-account bot E2E tests

The current GitHub Actions runner creates two isolated bot identities through the official Neon Managed Auth SDK, obtains short-lived JWTs, and calls the private Cloudflare test Worker from independent Playwright browser contexts.

## Environment

- Neon project: `referral-exchange-test`
- Neon branch: `referral-exchange-e2e-20261211`
- API: `https://referral-exchange-api-test.psz3ola4.workers.dev`
- Auth verification: the test Worker's configured Neon JWKS verifier

The runner hard-codes the private test API target. It does not accept a production URL override and does not use real user credentials, GitHub Actions JWT secrets, copied browser cookies, or manually provisioned bot passwords.

## Run

GitHub → Actions → “Referral Exchange — real Neon multi-account browser E2E” → Run workflow.

The workflow also runs for matching pull-request changes to the auth harness, E2E scripts, or its own definition.

## Current live HTTP coverage

- Create two distinct Neon Auth users using unique run-scoped email addresses and random passwords.
- Obtain a short-lived JWT independently for each bot using `createInternalNeonAuth().getJWTToken()`.
- Verify JWT subject, issuer and expiry claims before use.
- Read My Exchanges, My Referrals and My Offers as both bots.
- Assert private record identifiers do not overlap between bots.
- Assert ordinary users receive HTTP 403 from referral moderation and reports admin routes.
- Search the public directory without a bearer token, including a SQL-looking query string.

The current live HTTP journey is read-only with respect to Marketplace records. It creates two disposable Neon Auth identities per run, but does not create referrals, offers, listings, exchanges, reports or provider proposals. The workflow cannot yet delete Neon Auth users; this is a known cleanup limitation. Do not treat auth-user creation as zero-persistence.

## Coverage not yet live

The deterministic Vitest suites cover the in-memory multi-actor lifecycle, HTTP handler identity boundaries, referral pause/close, exchange accept/start/complete/cancel/dispute, moderation authorization, report decisions, and provider-proposal validation/approval. Those tests are not equivalent to real authenticated HTTP tests against the running Worker.

The next live E2E increment must add run-scoped fixture creation and verified cleanup before enabling mutating API scenarios. Admin approval/decision flows also need a dedicated E2E admin identity provisioned only on the isolated test branch; ordinary bots must remain non-admin.

A separate formal appeal workflow remains unconfirmed and must not be conflated with referral reports or exchange disputes.
