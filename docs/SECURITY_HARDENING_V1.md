# Referral Exchange Security Hardening — v1

## Scope

This work hardens untrusted input at the public referral-directory HTTP boundary. It is an initial security increment, not a claim that the entire application has passed a penetration test.

## Controls added

- JSON request bodies are read incrementally with a strict 16 KiB byte ceiling. The limit is enforced on streamed bytes, not only on a declared Content-Length header.
- JSON must decode as valid UTF-8 and as an object.
- Request bodies reject unknown properties on create, update, report, and moderation commands. This prevents accidental mass assignment of fields such as owner IDs, status flags, or moderation metadata.
- Directory authorization regression tests verify owner-scoped referral updates, deny non-admin access to moderation/report endpoints before protected-record queries, and ensure unpublished referrals are not retrievable through public detail routes.
- Text inputs reject NUL and non-whitespace control characters; newline and tab remain usable in multi-line descriptions and notes.
- Directory search, provider and category filters have explicit maximum lengths and reject control characters rather than silently truncating.
- SQL-looking text remains permitted as ordinary user text where appropriate; SQL safety comes from parameterized queries, not fragile blacklist filtering.

## Existing protections observed during review

- Directory SQL statements use positional parameters for user-supplied values.
- The marketplace command API has a bounded JSON reader, strict content-type handling, field allowlists in command routes, UUID checks, bounded pagination and generic error responses.
- Worker CORS allows one configured browser origin and a narrow header/method set.
- Worker API responses now include `nosniff`, frame denial, a restrictive API-only CSP, referrer and permissions policies, and HSTS.
- Marketplace writes use authenticated identities rather than trusting caller-supplied account IDs.
- Referral URLs are restricted to credential-free HTTPS URLs at the directory create endpoint.
- React renders ordinary text values as text nodes; this must remain true (no unsafe HTML rendering for user content).

## Remaining work — required before public launch

1. Review every route in `marketplace-http-api.ts` and `public-referral-directory-api.ts` for complete field allowlists, UUID validation, ownership checks and authorization.
2. Add Cloudflare edge rate limiting for authentication, search, offer creation, reports, exchange actions and admin routes. Current per-account daily referral submission cap is not a substitute for edge-level rate limiting; do not implement an in-memory Worker counter as a substitute.
3. Add CSRF review for any future cookie-authenticated state-changing endpoint. Current API commands use Bearer tokens; CORS alone is not CSRF protection.
4. Extend security headers and a deliberate Content Security Policy to the frontend deployment. The API Worker headers do not protect the static GitHub Pages frontend; validate frontend compatibility before enforcing CSP.
5. Review URL destinations, redirect behavior, phishing and unsafe schemes. Keep `target="_blank"` links paired with `rel="noopener noreferrer"`.
6. Expand automated authorization/IDOR tests to every resource route and role boundary, including real PostgreSQL integration tests for owner/requester isolation and admin role grants.
7. Review auth-provider throttling, password/OTP policies, session revocation and account enumeration behavior. Current marketplace API commands use Bearer authorization rather than ambient cookies; revisit CSRF controls if cookie-authenticated mutations are introduced.
8. Add dependency and secret scanning, lockfile review, and a documented incident/log-retention policy.
9. Conduct a controlled security test against an isolated test environment only; do not run destructive payloads against beta user data.

## Test principles

- SQL injection regression tests assert that SQL-like input is passed as a bound value and never concatenated into SQL text.
- XSS regression tests should verify that user text is rendered as text and that unsafe HTML APIs are not introduced.
- Oversized and malformed payloads must be rejected before persistence.
- Unknown fields, invalid identifiers and unauthorized resource access must fail closed.

## Environment boundary

These checks are local/test code changes. They do not write to Neon, create accounts, call providers, or alter live beta-user records.


## Worker exposure review

- The test Worker workflow now deploys only on an explicit `workflow_dispatch`; ordinary pushes build and upload a diagnostic bundle only.
- The Wrangler deployment configuration keeps the existing `workers_dev: true` API hostname because the beta frontend calls it directly, while `preview_urls: false` prevents additional preview endpoints. No custom domain or route is configured.
- HSTS is scoped to the Worker hostname (`max-age=31536000`) and deliberately omits `includeSubDomains`, because `workers.dev` is a shared parent domain.
- The API is already publicly reachable on its test `workers.dev` hostname. CORS is not an access-control boundary; bearer-token verification and server-side authorization remain mandatory. A future production endpoint requires a separate explicit decision.

## Rate limiting deployment requirement

The current API has a per-account daily referral-submission cap, but that is not a substitute for edge rate limiting: public search/detail reads, reports, authentication attempts, and requests made before account provisioning can still be flooded. The Worker does not yet have configured Cloudflare edge rate-limiting rules or an application-level shared atomic limiter. Before public exposure, configure edge limits for at least:
- unauthenticated public directory search and detail reads (per source IP);
- authentication and account-provisioning routes (per source IP, with stricter burst limits);
- referral submission and reports (per account plus edge IP);
- sensitive exchange lifecycle commands (per authenticated account).

Do not implement an isolate-local in-memory counter as a security control: it is not shared consistently across Worker isolates or instances. Keep limits at Cloudflare's edge or in a shared atomic store, and test the actual configured limits before enabling public traffic.
