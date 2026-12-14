# Referral Exchange — Cloudflare Worker test runtime

This package is the isolated HTTP runtime adapter for the Referral Exchange
Marketplace. The Worker deployment is deliberately gated until its dedicated
synthetic-only database and least-privilege connection are ready.

## Isolated Neon sandbox

A new Neon project was provisioned specifically for this test environment:

- Project: `referral-exchange-sandbox` (`shy-cherry-29850471`)
- Region: `aws-us-east-2`
- PostgreSQL: 17
- Branch: `e2e-sandbox` (`br-plain-shadow-bdfej6cz`)
- Database: `referral_exchange_test`
- Neon Auth: Managed Better Auth enabled on this branch
- Auth URL: `https://ep-lively-paper-bd3xus96.neonauth.c-8.us-east-2.aws.neon.tech/referral_exchange_test/auth`
- JWKS URL: `https://ep-lively-paper-bd3xus96.neonauth.c-8.us-east-2.aws.neon.tech/referral_exchange_test/auth/.well-known/jwks.json`

This is a newly created project, not a branch or copy of production. All repository migrations (001–023), the least-privilege runtime group and LOGIN role, and the platform event source are provisioned. The LOGIN role has been verified against the database privilege boundary. Synthetic Neon Auth users, application test accounts, and Hyperdrive are still outstanding. Do not deploy the Worker until connectivity and usable test identities have been completed and verified.

The existing `referral-exchange-test` Neon project is separate and its E2E
branch was forked from production. It contains production-derived data and is
not the target for destructive synthetic tests. The new sandbox replaces it as
the intended destination for future E2E testing.

## Resource boundary

- Intended Worker name: `referral-exchange-api-test`
- Intended Hyperdrive binding: `REFERRAL_EXCHANGE_DB`
- No custom domain, DNS route, cron trigger, queue, or binding to another project.
- Never reuse an existing Worker or Hyperdrive configuration.

The Hyperdrive binding must point only to the new sandbox database and use a
dedicated least-privilege LOGIN principal inheriting the
`NOLOGIN referral_exchange_marketplace_runtime` group. Do not use the Neon
owner connection string for application traffic.

## Runtime settings

Set these as Worker variables (they are public configuration, not credentials):

- `NEON_AUTH_BASE_URL`: the new sandbox branch's Managed Better Auth URL above.
- `NEON_AUTH_JWKS_URL`: the new sandbox branch's JWKS URL above.
- `MARKETPLACE_PLATFORM_SOURCE_ID`: a platform event source created by the sandbox migrations/seed.

The Hyperdrive binding supplies `REFERRAL_EXCHANGE_DB.connectionString`. No
database URL, password, JWT, or encryption key belongs in this repository.

## Request rate limiting

The Worker uses Cloudflare's Rate Limiting API bindings. All keys are SHA-256
fingerprints; raw IP addresses, bearer tokens, and verified subject IDs are not
stored in the rate-limit key.

| Binding | Key scope | Threshold |
| --- | --- | ---: |
| `REFERRAL_EXCHANGE_IP_LIMITER` | Cloudflare client IP fingerprint | 180 / 60 seconds |
| `REFERRAL_EXCHANGE_IP_MUTATION_LIMITER` | Client IP fingerprint, mutating requests | 30 / 60 seconds |
| `REFERRAL_EXCHANGE_ACCOUNT_LIMITER` | Verified issuer + subject fingerprint | 90 / 60 seconds |
| `REFERRAL_EXCHANGE_ACCOUNT_MUTATION_LIMITER` | Verified account fingerprint, mutating requests | 20 / 60 seconds |

The IP bucket is applied before opening a database connection. For valid bearer
tokens, the Worker verifies the signed identity and applies account-scoped
buckets as well. Invalid tokens do not become account keys; they remain covered
by the IP buckets and are rejected by the Marketplace API.

**Important accuracy and fairness limits:** Cloudflare's Worker Rate Limiting
API is approximate and counters are local to each Cloudflare location. Requests
may exceed the configured thresholds while counters synchronize. It is not a
strict global quota, a transactional lock, or an authorization control. The IP
bucket can group people behind the same NAT or corporate/VPN egress, so the
higher IP threshold is a coarse abuse guard and the verified-account bucket
provides the more specific limit. A strict global cross-location limit would
require a coordinated Durable Object or another strongly coordinated service;
that is intentionally not introduced in this increment.

A 429 response includes `Retry-After: 60`. Rate-limit binding failures fail
closed with the generic 503 response; the Worker does not silently disable
protection when a required binding is absent.

## Runtime behavior

- `GET /healthz` is a non-database process health check and does not consume an
  application rate-limit bucket.
- Other API requests are rate-limited before a request-scoped PostgreSQL pool
  is opened.
- Other requests are passed to the existing framework-neutral Marketplace API.
- Neon JWT verification remains provider-adapter based and fails closed.
- A request-scoped `pg` pool is closed after the handler completes; Hyperdrive
  provides the upstream connection pooling.
- Database errors and auth details are not logged or returned to callers.

## Deployment gate

Do not deploy or expose the Marketplace API until all of these are complete:

1. Migrations 001–023, the `referral_exchange_marketplace_runtime` NOLOGIN group, a dedicated LOGIN role and the platform event source are already provisioned on the sandbox.
2. Create a new Hyperdrive config against only this database and LOGIN role.
3. Create usable test identities through Neon Auth and verify real Neon-issued JWTs server-side. The current Neon user-provisioning action creates passwordless users and is not sufficient for this step.
4. Seed synthetic-only Marketplace records and test admin, owner, requester, second bot and outsider authorization paths.
5. Confirm the Worker and Hyperdrive resource names do not already exist.
6. Set the repository variables listed below and obtain separate explicit approval before deploying a publicly reachable API.

The GitHub Actions deploy workflow is manual-only and main-only. It also
requires the repository variable `REFERRAL_EXCHANGE_E2E_DEPLOY_ENABLED=true`;
that variable is intentionally not configured yet, so the deploy job remains
skipped. Before enabling it, configure all of:

- `REFERRAL_EXCHANGE_E2E_HYPERDRIVE_ID`
- `REFERRAL_EXCHANGE_E2E_NEON_AUTH_BASE_URL`
- `REFERRAL_EXCHANGE_E2E_NEON_AUTH_JWKS_URL`
- `REFERRAL_EXCHANGE_E2E_PLATFORM_SOURCE_ID`

The deploy step also requires the repository Actions secret
`CLOUDFLARE_API_TOKEN`; never put that token in source control or chat. The
Worker uses its existing `workers.dev` hostname and is publicly reachable if
deployed. Do not treat CORS as authentication or as a request-rate control.

The runtime database grants are tracked in
`migrations/007_marketplace_runtime_grants.sql`, narrowed for updates by
`migrations/008_marketplace_runtime_column_grants.sql`, and narrowed for offer
reads by `migrations/009_marketplace_offer_column_select.sql`. The last migration
removes table-wide SELECT on offers and grants only the fields used by the API;
this includes encrypted referral fields because the trusted Worker must decrypt
them for an eligible requester. These grants do not replace requester checks in
the application service. The runtime cannot delete records, mutate the
append-only event ledger, or modify evidence-source registries. A separate
explicit approval is required before promoting it to production, adding a
custom domain, or broadening access.

The esbuild artifact produced on ordinary pushes is a diagnostic bundle only;
the actual deploy uses Wrangler's Cloudflare-aware bundler so Node compatibility
modules are handled correctly.


## Existing legacy test Worker boundary

An existing Cloudflare Worker named `referral-exchange-api-test` already has `workers.dev` enabled. Its Hyperdrive binding points to the legacy `referral-exchange-test` Neon project and database `neondb`; it is not connected to the new sandbox. It was inspected read-only and left untouched. The new deployment workflow targets `referral-exchange-sandbox-api` to avoid overwriting it.
