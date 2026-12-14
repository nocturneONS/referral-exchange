# Referral Exchange Security Hardening — v1

## Scope

This is an incremental security review of the Marketplace API, public referral directory, PostgreSQL service layer, browser rendering and Worker deployment workflow. It is not a claim that the whole application has passed an independent penetration test.

## Controls implemented

- Public-directory JSON bodies are streamed and capped at 16 KiB; the limit is enforced on bytes read, not only on Content-Length.
- Marketplace command JSON bodies are streamed with a configurable 32 KiB default ceiling, strict JSON content type and UTF-8 decoding.
- Create, update, report and moderation commands use explicit request-field allowlists. Unsupported properties (including owner IDs and status fields) are rejected.
- Text fields enforce type and length limits and reject NUL and non-whitespace control characters. Newlines and tabs remain valid in multiline text.
- Search and pagination filters have explicit length/range validation. UUID path and body identifiers are validated before database operations.
- SQL user values are passed as positional parameters. Dynamic SQL fragments in exchange transitions are selected only from fixed internal constants, never from request data.
- Offer updates and lifecycle transitions are scoped to the authenticated owner or exchange participant in SQL predicates.
- Exchange lifecycle and referral retrieval are scoped to authenticated participants. Either the offer owner or requester may view referral material after acceptance; unrelated accounts remain denied. Provider attribution finalization remains restricted to the verified requester and an eligible exchange state.
- Referral URLs accepted for storage must be credential-free HTTPS URLs. Browser rendering independently rejects non-HTTPS destinations, credentials, malformed URLs and non-web schemes before creating external links, with `noopener noreferrer`.
- React renders user-provided text as text nodes; no `dangerouslySetInnerHTML` is used for referral content.
- API Worker responses include `nosniff`, frame denial, restrictive API-only CSP, referrer and permissions policies, and HSTS without `includeSubDomains` on the shared `workers.dev` parent domain.
- The GitHub Pages beta frontend now has a restrictive CSP meta policy: self-hosted scripts, explicit Neon Auth and Worker API connect origins, bounded font/style sources, no objects or frames, plus a strict referrer policy. Because GitHub Pages does not provide configurable response headers here, `frame-ancestors`/`X-Frame-Options` still needs a header-capable edge layer.
- CORS permits only the configured GitHub Pages origin and a narrow set of methods and headers. Bearer verification and server-side authorization remain the security boundary; CORS is not authentication.
- Neon Managed Better Auth JWT verification checks the EdDSA signature, configured issuer, subject, issued-at and expiry claims, and the 15-minute token age. It does not require an `aud` claim: Neon's official Worker-authentication example validates the Managed Better Auth issuer without imposing an audience claim. A regression test covers tokens without `aud`.
- Authorization headers are capped at 8 KiB before JWT parsing, and the configured JWKS URL must share the HTTPS origin of the expected issuer.
- The Worker now applies four Cloudflare Rate Limiting API bindings before opening PostgreSQL connections: 180 requests/IP/minute, 30 mutations/IP/minute, 90 requests/verified account/minute, and 20 mutations/verified account/minute. Rate-limit keys are SHA-256 fingerprints, not raw IPs, bearer tokens or subject IDs. Invalid bearer tokens remain constrained by IP buckets.
- The IP buckets are a coarse guard and can group users behind shared NAT/VPN egress. Account buckets are based on cryptographically verified issuer+subject identities.
- Cloudflare Worker rate-limit counters are approximate and local to each Cloudflare location; they are not strict global quotas. Strict cross-location enforcement remains a separate future task requiring coordinated state (for example Durable Objects).
- Missing rate-limit bindings fail closed with the generic 503 response. The health endpoint remains independent of database and rate-limit bindings.
- The E2E Worker deployment workflow is manual-only and main-only; ordinary pushes and merges do not deploy it. It additionally requires `REFERRAL_EXCHANGE_E2E_DEPLOY_ENABLED=true` and four explicit sandbox configuration variables. The application schema (migrations 001–023), least-privilege database roles and platform event source are now provisioned on the isolated sandbox. Deployment remains gated because a dedicated Hyperdrive config and usable synthetic Neon Auth identities are not yet provisioned.
- The Vitest dependency was upgraded to patched 4.1.12 while retaining `describe.sequential`. The latest Marketplace CI run reported zero npm audit findings.

## Regression coverage added

- Oversized streamed directory request is rejected before persistence.
- Unknown fields and invalid UUID route values fail closed.
- SQL-looking input remains a bound value and is never concatenated into SQL.
- Unsafe control characters in Marketplace text are rejected while ordinary SQL-looking text remains valid content.
- Public referral links reject unsafe schemes and credential-bearing URLs; browser navigation permits HTTPS only.
- Oversized authorization headers are rejected before JWT parsing.
- JWKS configuration pointing outside the configured issuer origin is rejected.
- Exchange service authorization predicates enforce owner/requester boundaries.
- Anonymous requests consume an IP bucket; mutating requests consume stricter IP buckets.
- Authenticated requests consume buckets keyed by verified issuer+subject identity; mutation buckets are separate.
- Exhausted IP or account buckets return HTTP 429 with `Retry-After` before database access.
- Rate-limit keys are fixed-length SHA-256 fingerprints and do not contain raw IP addresses or identity values.

## Remaining work before public launch

1. Complete connectivity and identity provisioning: migrations 001–023, least-privilege runtime roles and the platform source are now provisioned on the isolated sandbox. Hyperdrive and usable synthetic Neon Auth identities remain outstanding. Four rate-limit namespace IDs were checked against all 21 account Workers and are not currently bound. The deploy workflow is manual-only, main-only, gated, and targets a new Worker name to avoid the existing legacy Worker.
2. Complete a route-by-route authorization/IDOR audit. PostgreSQL integration tests now cover owner/requester/outsider referral visibility and explicit administrator membership; extend coverage to remaining routes and provider/admin mutations.
3. Review authentication provider throttling, OTP/password policy, session revocation and account-enumeration behavior. The API currently uses Bearer tokens; revisit CSRF controls if cookie-authenticated mutations are introduced.
4. Validate the frontend CSP in a real browser across login, OAuth redirects, forms, and external provider assets; add header-level anti-framing protection if the beta is moved behind a header-capable CDN.
5. Commit and review a reproducible dependency lockfile; add dependency and secret scanning.
6. Review public-link phishing/redirect handling and define abuse-reporting and moderation SLAs.
7. Run a controlled multi-account security test against the new synthetic-only Neon project. The separate legacy `referral-exchange-test` project still contains a branch forked from production and must not be used for destructive or broad synthetic-account testing.

## Environment boundary

These code changes and regression tests do not alter `main` and do not merge any pull request. A new isolated Neon project (`referral-exchange-sandbox`, project `shy-cherry-29850471`, branch `br-plain-shadow-bdfej6cz`) was created, and Managed Better Auth was enabled there. Migrations 001–023, the NOLOGIN runtime group, dedicated LOGIN role and platform source are provisioned; the LOGIN role's least-privilege boundary was verified. No synthetic Neon Auth users, application test accounts or Marketplace seed records have been created yet. Hyperdrive is not configured. The legacy production-derived test project remains untouched by this work. No new Cloudflare Worker deployment, production database write, custom-domain change or production promotion has been performed.


## Existing legacy test Worker boundary

An existing Cloudflare Worker named `referral-exchange-api-test` already has `workers.dev` enabled and no rate-limit bindings. Its Hyperdrive binding points to the production-derived `referral-exchange-test` Neon project / `neondb`, specifically the `referral-exchange-e2e-20261211` branch whose parent is `production`. Read-only counts found non-empty application data and one published public referral in that branch; no row contents or personal data were inspected. The Worker and Hyperdrive were left untouched. The new deployment workflow targets `referral-exchange-sandbox-api` to avoid overwriting it. Disabling the existing public endpoint is left for separate approval.
