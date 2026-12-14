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
- Automatic test-Worker deployment on ordinary pushes has been disabled. Deployment now requires an explicit `workflow_dispatch`.
- The Vitest dependency was upgraded to patched 4.1.12 while retaining `describe.sequential`. A separate SL7 CI run confirmed zero npm audit findings.

## Regression coverage added

- Oversized streamed directory request is rejected before persistence.
- Unknown fields and invalid UUID route values fail closed.
- SQL-looking input remains a bound value and is never concatenated into SQL.
- Unsafe control characters in Marketplace text are rejected while ordinary SQL-looking text remains valid content.
- Public referral links reject unsafe schemes and credential-bearing URLs; browser navigation permits HTTPS only.
- Oversized authorization headers are rejected before JWT parsing.
- JWKS configuration pointing outside the configured issuer origin is rejected.
- Exchange service authorization predicates enforce owner/requester boundaries.

## Remaining work before public launch

1. Configure and verify Cloudflare edge rate limits for public search/detail reads, authentication/account provisioning, referral submission, reports and sensitive exchange commands. Do not substitute isolate-local in-memory counters for a shared atomic limiter.
2. Complete a route-by-route authorization/IDOR audit, including real PostgreSQL integration tests for owner/requester isolation and administrator role grants.
3. Review authentication provider throttling, OTP/password policy, session revocation and account-enumeration behavior. The API currently uses Bearer tokens; revisit CSRF controls if cookie-authenticated mutations are introduced.
4. Validate the frontend CSP in a real browser across login, OAuth redirects, forms, and external provider assets; add header-level anti-framing protection if the beta is moved behind a header-capable CDN.
5. Commit and review a reproducible dependency lockfile; add dependency and secret scanning.
6. Review public-link phishing/redirect handling and define abuse-reporting and moderation SLAs.
7. Run a controlled security test against an isolated test environment only. Do not send destructive payloads to beta user data.

## Environment boundary

These code changes and regression tests do not alter `main`, do not merge any pull request, and do not write test records to Neon. The Worker deployment workflow is now manual-only; the test Worker had been deployed by an earlier push-triggered workflow before that guard was added. No production Worker deployment or custom-domain change is authorized by this work.
