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

## Legacy public Worker containment

The existing Cloudflare Worker `referral-exchange-api-test` had `workers.dev` enabled and was connected through Hyperdrive to the legacy Neon project `referral-exchange-test`, database `neondb`, branch `referral-exchange-e2e-20261211` (parent `production`). Read-only counts showed non-empty application data and one published public referral; no row contents or personal data were inspected.

- With explicit user approval on 2026-12-14, disabled the Worker's `workers.dev` subdomain using the Cloudflare setting `enabled=false` and `previews_enabled=false`.
- Read-after-write verification confirmed both settings are false.
- The Worker script, Hyperdrive binding, and legacy Neon branch were not deleted or modified.
- A read-only Cloudflare audit found no custom Worker domains attached to this script and no zones in the connected account, so there are no zone-level Worker routes to detach in this account.

## Not yet completed

- No synthetic Neon Auth users or Marketplace application accounts have been created. The available Neon Auth user-provisioning action creates passwordless users; these are not treated as usable test accounts.
- No Hyperdrive configuration has been created for the new sandbox. The dedicated DB login exists, but its connection credential has not been installed in Cloudflare.
- No new Cloudflare Worker has been deployed. The repository deployment gate remains disabled.
- The new deployment workflow targets the distinct Worker name `referral-exchange-sandbox-api` to avoid overwriting the legacy Worker.
- No production resource, database, custom domain, or production deployment was changed.

## Next safe steps

1. Provision real test identities through Neon Auth sign-up/sign-in, with credentials held in an appropriate secret store rather than source control or logs.
2. Create the dedicated Hyperdrive config using the sandbox LOGIN principal, with query caching disabled for auth and transactional Marketplace traffic.
3. Bind the four rate limiters to the new sandbox Worker and verify their namespaces.
4. Run authenticated HTTP E2E tests for admin, owner, requester, second bot and outsider identities.
5. Keep deployment manual and gated; public Worker deployment requires separate explicit approval.
