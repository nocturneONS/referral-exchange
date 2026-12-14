# Referral Exchange sandbox provisioning status

Updated: 2026-12-14

## Isolated environment

- Neon project: `referral-exchange-sandbox` (`shy-cherry-29850471`)
- Branch: `e2e-sandbox` (`br-plain-shadow-bdfej6cz`)
- Database: `referral_exchange_test`
- PostgreSQL: 17
- Neon Managed Better Auth: enabled

This is a new synthetic-only project. The legacy `referral-exchange-test` project, which contains a production-derived branch, was not used.

## Completed

- Applied all repository SQL migrations from `001_event_ledger.sql` through `023_provider_proposal_idempotency.sql`, including both files numbered `016`.
- Created `referral_exchange_marketplace_runtime` as a `NOLOGIN` group role.
- Created `referral_exchange_marketplace_login` as a dedicated LOGIN principal and removed the broad direct table/sequence grants created by the initial role provisioning step. It inherits the runtime group only.
- Verified through a connection as the LOGIN principal that it can read the application schema and event registry.
- Verified that the LOGIN principal cannot update the append-only event ledger, insert into the evidence source registry, delete accounts, or access the `neon_auth` schema.
- Created active platform event source `referral-exchange-sandbox-platform-v1` using `platform_internal` authentication and granted it 17 platform-owned event types.
- Added the GitHub Pages origin `https://nocturneons.github.io` and Vite local origin `http://localhost:5173` to Neon Auth's trusted-origin list.

## Not yet completed

- No synthetic Neon Auth users or Marketplace application accounts have been created. The available Neon Auth user-provisioning action creates passwordless users; these are not treated as usable test accounts.
- No Hyperdrive configuration has been created. The dedicated DB login exists, but its connection credential has not been installed in Cloudflare.
- No Cloudflare Worker has been deployed. The repository deployment gate remains disabled.
- No production resource, database, domain, or deployment was changed. The existing legacy test Worker and its Hyperdrive config were read-only inspected and left untouched.

## Next safe steps

1. Provision real test identities through Neon Auth sign-up/sign-in, with credentials held in an appropriate secret store rather than source control or logs.
2. Create the dedicated Hyperdrive config using the sandbox LOGIN principal, with query caching disabled for auth and transactional Marketplace traffic.
3. Confirm four unique rate-limit namespace IDs and bind the four limiters.
4. Run authenticated HTTP E2E tests for admin, owner, requester, second bot and outsider identities.
5. Keep deployment manual and gated; public Worker deployment requires separate explicit approval.
