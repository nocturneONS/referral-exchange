# Referral Exchange sandbox provisioning status

Updated: 2026-12-14

## Isolated environment

- Neon project: `referral-exchange-sandbox` (`shy-cherry-29850471`)
- Branch: `e2e-sandbox` (`br-plain-shadow-bdfej6cz`)
- Database: `referral_exchange_test`
- PostgreSQL: 17
- Neon Managed Better Auth: enabled

This is a new synthetic-only project. The legacy `referral-exchange-test` project, which contains a production-derived branch, was not used for provisioning or synthetic data tests.

## Completed

- Applied all repository SQL migrations from `001_event_ledger.sql` through `023_provider_proposal_idempotency.sql`, including both files numbered `016`.
- Created `referral_exchange_marketplace_runtime` as a `NOLOGIN` group role.
- Created `referral_exchange_marketplace_login` as a dedicated LOGIN principal. It inherits the runtime group only; direct table and sequence grants were revoked.
- Verified through a connection as the LOGIN principal that it can read the application schema and event registry.
- Verified that the LOGIN principal cannot update the append-only event ledger, insert into the evidence source registry, delete accounts, access the `neon_auth` schema, or create schema objects.
- Created active platform event source `referral-exchange-sandbox-platform-v1` using `platform_internal` authentication and granted it 17 platform-owned event types.
- Added the GitHub Pages origin `https://nocturneons.github.io` and Vite local origin `http://localhost:5173` to Neon Auth's trusted-origin list.
- Audited all 21 Cloudflare Workers for rate-limit bindings. The four proposed namespace IDs were not in use by existing Worker bindings.
- Created Cloudflare Hyperdrive config `referral-exchange-sandbox` (`ee22434d7781446c8e05956d616f6fca`) pointing to the new sandbox database through the dedicated LOGIN principal. Query caching is disabled and the origin connection limit is 5. The credential was entered through the Cloudflare dashboard and is not stored in repository files.

## Legacy public Worker containment

The existing Cloudflare Worker `referral-exchange-api-test` had `workers.dev` enabled and was connected through Hyperdrive to the legacy Neon project `referral-exchange-test`, database `neondb`, branch `referral-exchange-e2e-20261211` (parent `production`). Read-only counts showed non-empty application data and one published public referral; no row contents or personal data were inspected.

- With explicit user approval on 2026-12-14, disabled the Worker's `workers.dev` subdomain using the Cloudflare setting `enabled=false` and `previews_enabled=false`.
- Read-after-write verification confirmed both settings are false.
- The Worker script, Hyperdrive binding, and legacy Neon branch were not deleted or modified.
- A read-only Cloudflare audit found no custom Worker domains attached to this script and no zones in the connected account, so there are no zone-level Worker routes to detach in this account.

## Not yet completed

- No synthetic Neon Auth users or Marketplace application accounts have been created. The available Neon Auth user-provisioning action creates passwordless users; these are not treated as usable test accounts.
- No new Cloudflare Worker has been deployed. The repository deployment gate remains disabled.
- The new deployment workflow targets the distinct Worker name `referral-exchange-sandbox-api` to avoid overwriting the legacy Worker.
- No production resource, database, custom domain, or production deployment was changed.

## Next safe steps

1. Provision real test identities through Neon Auth sign-up/sign-in, with credentials held in an appropriate secret store rather than source control or logs. The passwordless Neon admin user-creation action is not suitable.
2. Attach Hyperdrive `ee22434d7781446c8e05956d616f6fca` as `REFERRAL_EXCHANGE_DB` and bind the four rate limiters to the new sandbox Worker; verify all bindings.
4. Run authenticated HTTP E2E tests for admin, owner, requester, second bot and outsider identities.
5. Keep deployment manual and gated; public Worker deployment requires separate explicit approval.

## Deployment consistency fixes (2026-12-14)

- Corrected the GitHub Pages auth smoke-test workflow to use the isolated Neon Auth base URL and JWKS endpoint instead of the stale legacy project endpoint.
- Made the Worker health endpoint service label environment-configurable. The sandbox deployment workflow sets `WORKER_SERVICE_NAME=referral-exchange-sandbox-api`, and the Worker unit test covers that setting.
- The deployment workflow still does not run automatically, and Cloudflare currently has no deployed `referral-exchange-sandbox-api` script. No public sandbox Worker was created.

## CI isolation correction (2026-12-14)

A push-triggered CI run (49334706030) unexpectedly executed the destructive PostgreSQL integration suite against the legacy production-derived test project's root branch (purple-union-76629803 / br-small-glade-bda42y1d). The repository secret DATABASE_URL resolved to endpoint ep-falling-lab-bdkkt40d, which belongs to that root branch, not to the new sandbox. The suite passed 15/15 tests, but its setup includes migrations and a TRUNCATE ... RESTART IDENTITY CASCADE over Marketplace, referral, account, event and evidence tables. The root branch therefore now contains integration-test-generated data and must not be treated as an intact copy of its prior state.

- The affected resource is the old test project, not the actual production Neon project. The live production project was not targeted.
- Captured a point-in-time snapshot immediately before the test run: snap-cold-hall-bdi4p1mj (pre-ci-test-2026-12-14-1620Z).
- Restored that snapshot into a separate recovery branch: recovery-pre-ci-2026-12-14 (br-withered-paper-bddlfxmk). The recovery branch was checked read-only and contains the pre-run data state. The original root branch was not overwritten or finalized.
- Corrected .github/workflows/ci.yml: destructive Neon integration now requires both workflow_dispatch and repository variable REFERRAL_EXCHANGE_NEON_INTEGRATION_ENABLED=true. The next push run confirmed the Neon job was skipped.
- Do not use the legacy project's root branch or the old DATABASE_URL secret for further integration tests. Only the new referral-exchange-sandbox project may be used for future synthetic E2E.
