# Referral Exchange — Cloudflare Worker test runtime

This package is the isolated HTTP runtime adapter for the Referral Exchange test
environment. It is intentionally separate from every existing Worker in the
Cloudflare account.

## Resource boundary

- Worker name: `referral-exchange-api-test`
- Hyperdrive binding: `REFERRAL_EXCHANGE_DB`
- Dedicated Hyperdrive config name: `referral-exchange-e2e-20261211`
- Neon project: `referral-exchange-test` only
- Neon branch: `referral-exchange-e2e-20261211` (`br-dawn-firefly-bdk9nqlx`), forked from `production`
- No custom domain, DNS route, cron trigger, queue, or binding to another project.
- Never reuse an existing Worker or Hyperdrive configuration.

The Worker does not provision infrastructure. Bind the dedicated Hyperdrive
configuration only after a dedicated least-privilege LOGIN principal has been
created in the test Neon database. Do not use the Neon owner connection string.

The E2E branch is a point-in-time child of the production branch. It therefore
contains production-derived data from the fork timestamp as well as subsequent
test records. Treat inherited rows as production-sensitive; do not assume the
branch contains synthetic-only data or use it for destructive tests.

## Runtime settings

Set these as Worker variables (they are public configuration, not credentials):

- `NEON_AUTH_BASE_URL`: Neon Managed Better Auth base URL for the test branch.
- `NEON_AUTH_JWKS_URL`: corresponding test-branch JWKS URL.
- `MARKETPLACE_PLATFORM_SOURCE_ID`: pre-provisioned platform event source ID.

The Hyperdrive binding supplies `REFERRAL_EXCHANGE_DB.connectionString`. The
current Hyperdrive config authenticates as `referral_exchange_app_test`, which
inherits the `NOLOGIN` group role `referral_exchange_marketplace_runtime`; it
does not use `neondb_owner`.
No database URL, password, JWT, or encryption key belongs in this repository.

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

1. Create a dedicated test-database LOGIN role with only the required grants,
   inheriting `referral_exchange_marketplace_runtime`; never use an owner role.
2. Create the new Hyperdrive config against only that test database and role.
3. Confirm the Worker and Hyperdrive resource names do not already exist.
4. Configure the three runtime variables, the Hyperdrive binding, and all four
   rate-limit bindings.
5. Verify real Neon-issued JWTs server-side and run database integration tests.
6. Obtain separate explicit approval before deploying a publicly reachable API.

The test API is publicly reachable through its existing `workers.dev` hostname
because the GitHub Pages beta frontend calls that endpoint directly. This is
not a private deployment. Deployments are performed only by a manually
dispatched GitHub Actions run from `main`; ordinary pushes and merges do not
deploy the Worker. The Wrangler configuration keeps `workers_dev` enabled for
the existing API hostname and disables preview URLs. The deploy step requires
the repository Actions secret `CLOUDFLARE_API_TOKEN`; never put that token in
source control or chat. Do not treat CORS as authentication or as a request-rate
control.

The runtime database grants are tracked in
`migrations/007_marketplace_runtime_grants.sql`, narrowed for updates by
`migrations/008_marketplace_runtime_column_grants.sql`, and narrowed for offer
reads by `migrations/009_marketplace_offer_column_select.sql`. The last migration
removes table-wide SELECT on offers and grants only the fields used by the API;
this includes encrypted referral fields because the trusted Worker must decrypt
them for an eligible requester. These grants do not replace requester checks in
the application service. They are assigned to the NOLOGIN
`referral_exchange_marketplace_runtime` group inherited by the dedicated test
login. The runtime cannot delete records, mutate the append-only event ledger,
or modify evidence-source registries. Keep the existing beta endpoint limited to
test data and the dedicated test database. A separate explicit approval is
required before promoting it to production, adding a custom domain, or
broadening access.

The esbuild artifact produced on ordinary pushes is a diagnostic bundle only;
the actual deploy uses Wrangler's Cloudflare-aware bundler so Node compatibility
modules are handled correctly.
