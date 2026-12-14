# Neon Managed Auth — test environment

## Provisioned branch

Neon Managed Better Auth is enabled on the isolated synthetic-only project `referral-exchange-sandbox`, branch `e2e-sandbox`, database `referral_exchange_test`.

- Provider: Managed Better Auth
- Auth schema: `neon_auth`
- Application name: `Referral Exchange`
- Email/password: enabled; sign-up is enabled and email verification is disabled for this isolated sandbox.
- Password reset revokes existing sessions.
- Localhost origins: allowed for development.
- Trusted redirect origin: `https://nocturneons.github.io` (temporary public auth smoke-test page).
- Email sender: Neon's shared test sender.

The sandbox uses Neon's shared email sender. Do not use it for production. Before hosting, configure the exact frontend origin and a production email provider. Keep redirect origins allow-listed; do not add wildcards.

## Runtime settings

Read these values from the Neon Auth integration configuration and store them
as deployment environment variables (not in source control):

- `NEON_AUTH_BASE_URL`: the branch's Managed Better Auth base URL.
- `NEON_AUTH_JWKS_URL`: the branch's JWKS URL.

For this branch the base URL is
`https://ep-lively-paper-bd3xus96.neonauth.c-8.us-east-2.aws.neon.tech/referral_exchange_test/auth`.
The corresponding JWKS URL is
`https://ep-lively-paper-bd3xus96.neonauth.c-8.us-east-2.aws.neon.tech/referral_exchange_test/auth/.well-known/jwks.json`.

The verifier currently derives the expected issuer and audience from
`new URL(NEON_AUTH_BASE_URL).origin`, matching Neon's Managed Auth function
verification guidance. A real browser-issued JWT has been verified against
this branch's public JWKS. The server verifier requires EdDSA, matching issuer
and audience, required claims and a maximum age of 15 minutes. The JOSE `typ`
header is optional; when present, it must be `JWT`.

## Provider-neutral authentication boundary

The Marketplace API depends only on the provider-neutral
`MarketplaceAuthenticator` contract in
`packages/simulation-engine/src/marketplace-authenticator.ts`. The Neon
implementation is an adapter in `neon-better-authenticator.ts`; it is wired
into the API by dependency injection. No Neon SDK, JWT claim, or Neon URL is
referenced by the API handler itself.

A future Supabase Auth, Clerk, Auth0 or self-hosted OIDC adapter must implement
the same contract and return a provider-namespaced verified subject. Provider
switching therefore does not require changing Marketplace routes or command
logic. Account linking/migration between different identity providers is a
separate, explicit user-verification workflow; changing the adapter alone must
not silently merge accounts.

## API wiring

```ts
import { createNeonBetterAuthAuthenticator } from
  "@referral-exchange/simulation-engine";

const authenticator = createNeonBetterAuthAuthenticator({
  jwksUrl: process.env.NEON_AUTH_JWKS_URL!,
  issuer: new URL(process.env.NEON_AUTH_BASE_URL!).origin,
  audience: new URL(process.env.NEON_AUTH_BASE_URL!).origin,
});

const handler = createMarketplaceApiHandler({ service, authenticator });
```

The authenticator accepts signed JWT bearer tokens only. It checks the signature
against the remote JWKS, restricts algorithms to EdDSA, validates issuer,
audience, issued-at time (maximum token age 15 minutes), expiry and required
claims, and, when present, requires protected-header `typ: JWT`. Better Auth session
cookies and opaque tokens are intentionally not accepted. The API derives the internal account identity from the signed
`sub` claim; the client cannot supply an account ID, provider ID or subject ID.

A stable public handle is generated from trusted profile claims plus a
subject-derived suffix. The handle is not an authorization credential.

## Temporary browser smoke test

A standalone React/Vite test UI lives in `packages/auth-smoke-test`. It uses
the official `@neon/auth` client and supports:

1. Email/password registration.
2. Email verification with the OTP delivered by Neon.
3. Email/password sign-in and session display.
4. JWT retrieval through `authClient.token()`.
5. Browser-side cryptographic verification against the branch JWKS using
   EdDSA, issuer, audience, required claims, 15-minute maximum age and
   `typ: JWT` checks.

The raw bearer token is never rendered or stored by the UI. Only selected
verified claims are displayed. This is a client-side smoke test of the actual
Neon-issued JWT; it does not replace a live request through the Marketplace
server-side authenticator.

Build locally:

```sh
npm install
VITE_NEON_AUTH_URL="https://ep-lively-paper-bd3xus96.neonauth.c-8.us-east-2.aws.neon.tech/referral_exchange_test/auth" \
VITE_NEON_AUTH_JWKS_URL="https://ep-lively-paper-bd3xus96.neonauth.c-8.us-east-2.aws.neon.tech/referral_exchange_test/auth/.well-known/jwks.json" \
npm run build --workspace @referral-exchange/auth-smoke-test
```

The GitHub Actions workflow `.github/workflows/deploy-auth-smoke-test.yml`
builds and deploys the page to GitHub Pages on updates to this branch. The
deployment is currently successful. Repository Pages source is **GitHub
Actions**, and the Neon Auth trusted-domain allow-list includes
`https://nocturneons.github.io`.

Open the temporary test page at
`https://nocturneons.github.io/referral-exchange/`.

The test page is public when deployed, but authentication is handled by the isolated Neon sandbox. Do not enter a password reused elsewhere. This page does not expose database credentials or the Marketplace API. No real synthetic identities have yet been registered through this page.

## Remaining verification

1. Complete a real email/password sign-up and sign-in on the isolated sandbox (email verification is disabled).
2. Obtain a short-lived JWT using the Managed Better Auth SDK's
   `authClient.token()` method (not the session cookie); verify the real issuer,
   audience, protected-header type and subject.
3. Exercise an authenticated Marketplace API request with that token.
4. Test expired token, wrong audience, invalid signature and rotated JWKS key.
5. Configure exact local/hosted trusted origins and production email/OAuth
   credentials only after selecting the frontend and hosting runtime.

The `neon-integration` GitHub Actions job is currently gated to non-PR events
because `tests/postgres.integration.test.ts` applies migrations, truncates
marketplace/event tables, and creates temporary LOGIN roles. It must not be
pointed at a shared branch or production database. The regular CI `verify` job
already runs the PostgreSQL integration suite against its disposable local
PostgreSQL service. Enable the Neon job for feature branches only after the
workflow provisions and targets a disposable Neon branch per run.

No public API endpoint has been mounted or deployed.


## Database isolation note

The legacy `referral-exchange-test` project is production-derived and must not be used for synthetic integration tests. A CI workflow was found to reference its root branch through the repository secret `DATABASE_URL`; the workflow is now gated behind explicit manual opt-in. The pre-run data state was preserved as snapshot `snap-cold-hall-bdi4p1mj` and recovery branch `br-withered-paper-bddlfxmk`. Use only the new `referral-exchange-sandbox` project for future test identities and Marketplace E2E.
