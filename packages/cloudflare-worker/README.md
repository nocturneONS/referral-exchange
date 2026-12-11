# Referral Exchange — Cloudflare Worker test runtime

This package is the isolated HTTP runtime adapter for the Referral Exchange test
environment. It is intentionally separate from every existing Worker in the
Cloudflare account.

## Resource boundary

- Worker name: `referral-exchange-api-test`
- Hyperdrive binding: `REFERRAL_EXCHANGE_DB`
- Dedicated Hyperdrive config name: `referral-exchange-test-db`
- Neon project: `referral-exchange-test` only
- No custom domain, DNS route, cron trigger, queue, or binding to another project.
- Never reuse an existing Worker or Hyperdrive configuration.

The Worker does not provision infrastructure. Bind the dedicated Hyperdrive
configuration only after a dedicated least-privilege LOGIN principal has been
created in the test Neon database. Do not use the Neon owner connection string.

## Runtime settings

Set these as Worker variables (they are public configuration, not credentials):

- `NEON_AUTH_BASE_URL`: Neon Managed Better Auth base URL for the test branch.
- `NEON_AUTH_JWKS_URL`: corresponding test-branch JWKS URL.
- `MARKETPLACE_PLATFORM_SOURCE_ID`: pre-provisioned platform event source ID.

The Hyperdrive binding supplies `REFERRAL_EXCHANGE_DB.connectionString`.
No database URL, password, JWT, or encryption key belongs in this repository.

## Runtime behavior

- `GET /healthz` is a non-database process health check.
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
4. Configure the three runtime variables and the new Hyperdrive binding.
5. Verify real Neon-issued JWTs server-side and run database integration tests.
6. Obtain separate explicit approval before deploying a publicly reachable API.

The intended CLI for a new Cloudflare project is Cloudflare's `cf` CLI.
Do not add a Wrangler configuration to this repository. Generate the final
Cloudflare config with the installed `cf` CLI once the isolated Hyperdrive ID
exists; never guess or copy an ID from another project.
