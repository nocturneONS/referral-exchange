# Referral Exchange — multi-account E2E test plan

Status: implementation plan for the isolated E2E environment. No production data or accounts are in scope.

## Goals

Exercise the running application as independent user and administrator identities. Test payload text, names and referral URLs are synthetic and disposable. Every run must use a unique run marker and must never target the production API or production database.

## Actors

- `bot_owner`: creates and manages referral entries.
- `bot_requester`: discovers listings and requests exchanges.
- `bot_counterparty`: provides a second independent exchange path and ownership-isolation checks.
- `bot_reporter`: reports a listing and submits a dispute scenario.
- `admin_moderator`: reviews ordinary referral submissions and reports.
- `admin_catalog`: reviews provider proposals and link rules.

Admin identities must be provisioned separately from submitter identities. Tests must verify that a normal user receives HTTP 403 from every admin route.

## Scenario catalogue

### A. Authentication and account boundaries

1. Register/sign in each bot; obtain a verified marketplace JWT.
2. First authenticated read provisions the marketplace account.
3. Verify each bot sees only its own offers and exchanges in private views.
4. Verify missing, malformed, expired and invalid bearer tokens fail closed.
5. Verify a bot cannot use another bot's offer, referral or exchange identifier to perform owner/participant actions.

### B. Referral lifecycle

1. Read the approved provider/program/market catalog.
2. Create a referral entry with synthetic HTTPS URL/code and unique run marker.
3. Verify the secret is not present in public list responses, logs, audit records or error messages.
4. Submit a referral that requires review; verify it is not publicly discoverable.
5. Admin publishes it; verify it becomes discoverable and visible in the author's own referrals.
6. Repeat with a separate referral; admin rejects it and verify it remains undiscoverable.
7. Owner pauses/resubmits an eligible referral; verify lifecycle status and catalog visibility.
8. Owner archives/deletes a referral; verify it disappears from My Referrals and discovery while historical exchange references remain intact.

### C. Directory and search

1. Search by free-text term, provider, category and country.
2. Verify pagination boundaries and empty-result behavior.
3. Verify archived, paused, pending-review and rejected referrals are excluded from public discovery.
4. Verify a provider membership does not expose a user's own referral as an exchange target where the product rules prohibit it.
5. Verify filters do not leak encrypted referral secrets.

### D. Exchange lifecycle (independent bots)

1. Owner publishes an eligible listing to the exchange.
2. Requester discovers it and requests an exchange.
3. Owner accepts; requester and owner see the same exchange in their respective My Exchanges.
4. Verify referral details are hidden before acceptance and available only to exchange participants after acceptance.
5. Run start + two-party completion confirmation; verify terminal state.
6. Run a second exchange and cancel it through the permitted actor.
7. Run a third exchange and open a dispute; verify disputed state and retained history.
8. Verify unrelated bot cannot fetch the private referral or mutate the exchange.

### E. Moderation and provider catalogue

1. User submits a new provider proposal; it is private and not available for offer creation.
2. Admin queue lists it; normal user cannot read or decide the queue.
3. Admin requests changes; submitter sees the decision and can correct/resubmit where supported.
4. Admin rejects a separate proposal; it remains private.
5. Admin approves a separate proposal; verify provider/program/market entries appear once in the approved catalog.
6. Verify duplicate/idempotent submission and approval behavior.
7. Verify an unapproved provider/program/market ID cannot be used to create a referral.
8. Admin creates a provider link rule; verify a compliant synthetic link passes and a mismatched host fails or enters review.

### F. Reports, complaints and operational handling

1. Reporter submits a public referral report (broken link, expired, misleading, abuse, other).
2. Admin sees the open report and resolves it.
3. Repeat with dismissal; verify report state and auditability.
4. Submit an exchange dispute from a participant and verify it is reflected in My Exchanges.
5. Record whether a separate user appeal/complaint workflow exists. Do not equate a referral report or exchange dispute with a formal appeal unless the product exposes that distinct workflow.

### G. Adversarial and reliability checks

- SQL injection strings in search, title, description, notes and report details.
- XSS payloads in all user-controlled text fields; verify they render as text.
- Unknown JSON properties, invalid UUIDs, control characters, oversized bodies and malformed JSON.
- HTTPS-only referral URLs; reject credentials embedded in URLs.
- Idempotency retries and key reuse with a different payload.
- Double-click/concurrent decisions and repeated lifecycle commands.
- Rate limits, ownership checks and admin authorization.
- No secret values in response errors, audit metadata or public discovery.

## Required assertions for every scenario

- Expected HTTP status and response schema.
- Expected database state transition.
- Expected visibility in public discovery, My Referrals, My Exchanges and admin queues.
- Actor identity and authorization boundary.
- No leakage of referral URL/code ciphertext or plaintext outside authorized participants.
- Run marker on every created test record so cleanup can target only this run.

## Execution layers

1. Vitest unit/API tests with mocked dependencies (fast, deterministic).
2. Real HTTP API tests against the private E2E Worker and isolated Neon branch using independent bot JWTs.
3. Browser UI tests against the test frontend, using separate browser contexts for each bot/admin and checking visible controls, navigation, validation, empty/error/success states.
4. Post-run integrity checks and a machine-readable report (passed, failed, blocked, unsupported).

## Safety gates

- E2E base URL must equal the configured private test Worker URL.
- Database hostname must be a Neon test host and database/branch must be the designated E2E branch.
- Refuse to run if a production hostname, production branch, or unrecognized environment is detected.
- Never grant admin rights to a normal bot; only dedicated test admin identities may be promoted in the test branch.
- Cleanup may delete only rows carrying the current unique test run marker and only from the isolated E2E branch.
- No production migration, production deployment, or real referral link is part of this test plan.

## Known implementation boundaries found during initial audit

- Existing code exposes admin routes for pending directory referrals and their publish/reject decisions.
- Existing code exposes admin routes for open public-referral reports and resolve/dismiss decisions.
- Existing code exposes provider proposal submission, admin queue and approve/needs-changes/reject decisions.
- Existing exchange API supports request, accept, start, completion, cancellation and dispute transitions.
- The API surface has not yet been proven end-to-end with independently authenticated bot identities.
- A distinct formal appeal/complaint workflow is not confirmed by the current route/schema audit; test it as unsupported until a dedicated workflow is found or implemented.
- Browser automation and durable bot-account provisioning still need to be wired into CI.
