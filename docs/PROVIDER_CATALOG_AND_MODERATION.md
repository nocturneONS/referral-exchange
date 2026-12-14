# Provider Catalog, Market Variants & Moderated Submissions

Status: product and implementation specification  
Target branch: `feature/marketplace-http-api-v1`  
Scope: test environment only. This document does not authorize a production migration or deployment.

## 1. Product rules

1. A user may create a referral offer only for a provider and referral program already present in the approved catalog.
2. The user cannot create a provider, invent a program, or publish a one-off promotion under an unrelated provider.
3. If a provider is missing, the user may submit a **provider proposal**. This is a separate workflow, not an offer draft.
4. A provider proposal is private to its submitter and administrators. It is never listed in discovery, cannot be exchanged, and cannot be used as an offer until approved.
5. Administrators review the provider, official domain, referral mechanics, countries, reward types, terms and evidence. Approval creates or activates catalog records.
6. Once approved, the provider/program is available to every user. Users can then submit ordinary offers against it, subject to normal offer moderation and account limits.
7. Country-specific reward differences are represented as approved market variants. Users select the applicable variant and describe their own real offer within its allowed structure. A materially different referral mechanic or unapproved market variant must go through administrator review instead of being smuggled into free text.

## 2. Domain model

Keep four concepts distinct:

- **Provider** — the company/brand (for example, a fintech or retailer), with canonical identity and official domains.
- **Referral program** — the actual referral mechanic offered by that provider (invite-a-friend, partner referral, etc.).
- **Program market variant** — an administrator-approved country/market configuration: country, language, currency, eligibility, reward schema and terms. A provider may have several variants.
- **User offer** — one user's offer for an approved program/market variant, containing their encrypted referral secret and a bounded description of the real offer they can provide.

A proposal is not a fifth public catalog object. It is a moderation submission which, when approved, creates or updates Provider, Program and Market Variant records.

### Suggested tables

Names are provisional and must be reconciled with existing schema before migration:

- `referral_providers`: provider_id, provider_key (unique), display_name, official_website, status, created_at, updated_at.
- `referral_programs`: retain program_id; add provider_id FK, program_key, program_name, status. Migrate existing provider_key data safely before making provider_id mandatory.
- `program_market_variants`: variant_id, program_id, country_code, locale, currency, reward_schema JSONB, eligibility_summary, terms_url, status, approved_at, approved_by. Unique active variant per program/country/locale where appropriate.
- `provider_proposals`: proposal_id, submitter_account_id, proposed provider identity, official website/domain, description, referral mechanics, countries, reward details, evidence URLs, status, submitted_at, reviewed_at, reviewed_by, review_note, resulting_provider_id.
- `provider_proposal_events` or equivalent append-only audit records for submitted, needs_changes, approved, rejected and withdrawn transitions.
- `offer_moderation`: offer_id, status, reason, reviewer, timestamps and decision history.
- `domain_verifications`: normalized hostname, verification status, verification method, checked_at, expires_at, reviewer/source.
- `offer_reports`: reporter, offer, reason, evidence metadata, status and resolution timestamps.

Do not store raw referral URLs or referral codes in proposal records or logs. Existing offer referral secrets continue to be envelope-encrypted.

## 3. User journeys

### A. Add an offer

1. User opens "Dodaj ofertę".
2. User must select a provider from the approved provider catalog.
3. User selects an approved referral program and, where applicable, a country/market variant.
4. UI shows the program's allowed reward fields and essential terms.
5. User supplies their offer title/description, structured reward values and referral URL/code.
6. API verifies that provider, program and market variant are active and related. The client cannot submit arbitrary provider names or program IDs that are not active.
7. Offer is saved as a draft or pending review according to account trust and risk rules. It becomes discoverable only after the required publication/moderation checks.

No "Other provider" free-text option belongs in this flow. If the correct provider/program/market variant is missing, the user is directed to "Propose a new provider".

### B. Propose a provider

Separate navigation action: **Zaproponuj nowego dostawcę**.

Required fields:
- Provider/brand name and category.
- Official website URL (not a referral URL).
- Countries in which the referral program operates.
- Description of what the company offers.
- How the referral program works: who invites whom, required steps, eligibility and limits.
- Reward type(s): cash, discount, points/cashback, stock/financial instrument, product/service, or other.
- Reward amount/value, currency and timing, where known.
- Important conditions, exclusions, expiry and any new-user requirements.
- Official terms/program URL and supporting evidence.
- Optional notes for administrators.

The form must clearly say that submitting a proposal does not guarantee approval and does not create a public listing or an offer.

Do not request the submitter's personal referral URL/code at this stage. This reduces spam and avoids accepting potentially unsafe links before the provider is approved.

### C. Administrator review

Admin queue should show:
- Proposed identity and possible duplicate matches.
- Official website and normalized hostname.
- Program mechanics, markets, reward structure and evidence.
- Submitter account age, reputation, recent proposal activity and abuse signals.
- Domain/URL validation results and review history.

Admin actions:
- **Approve** — create/activate provider, program and approved market variants; record reviewer and decision; make the catalog entries available to all users.
- **Needs changes** — return a reason to the submitter; proposal remains private and editable.
- **Reject** — record reason and prevent repeated identical submissions from being spammed.
- **Merge with existing** — if the provider already exists, attach a new approved program/market variant to the existing provider rather than creating a duplicate.
- **Pause/retire catalog entry** — remove it from new offer creation and discovery without deleting historical exchange references.

All decisions must be auditable. Approval must be an explicit admin action; no automatic publication based solely on votes, account age or domain checks.

## 4. Status lifecycle

Provider proposal:
- `draft` — private, editable by submitter.
- `pending_review` — submitted and locked against silent edits.
- `needs_changes` — administrator requested corrections.
- `approved` — catalog records created/linked.
- `rejected` — declined with reason.
- `withdrawn` — withdrawn by submitter before final decision.

Catalog provider/program/variant:
- `active`
- `paused`
- `retired`

Offer moderation is separate:
- `draft`
- `pending_review`
- `active`
- `rejected`
- `paused`
- `expired`
- `closed`

A provider being approved does not automatically approve any user's offers. An approved provider/program may still have unsafe or misleading individual offers.

## 5. Abuse and link safety controls

### Proposal controls
- Require an authenticated, verified account.
- Apply per-account cooldowns and rolling submission limits; increase limits gradually with trustworthy history.
- Detect duplicate providers by normalized name, website hostname and known aliases.
- Rate-limit repeated rejected proposals and near-duplicate edits.
- Keep proposals private until approval.
- Do not let a proposal submitter approve their own proposal.

### URL and domain checks
- Require HTTPS for official websites and terms URLs.
- Normalize IDNs/punycode and hostnames; reject credentials in URLs, malformed hosts, localhost, private/link-local IPs and non-public destinations.
- Resolve and validate redirect chains safely, with strict hop/time limits and protection against DNS rebinding and SSRF.
- Reject generic shorteners unless explicitly allowlisted and reviewed.
- Compare the official domain with independent evidence; a syntactically valid HTTPS URL is not proof of legitimacy.
- Use reputation/threat-intelligence checks where available, but never claim perfect malware detection.
- Unknown or ambiguous domains require manual review.

### Offer controls
- Referral URLs are accepted only after provider/program selection and must pass server-side checks.
- Where possible, referral URL host must match an approved provider domain or an explicitly approved affiliate domain.
- Encrypt referral URLs/codes before persistence; never include secrets in logs, audit records, moderation notes or analytics.
- Apply duplicate-content checks, new-account limits, report handling and post-publication rechecks.
- A successful URL check does not guarantee that the destination is safe; keep user reporting and rapid pause controls.

## 6. Required API boundaries

Proposed endpoints (exact route names may change during implementation):

Public/authenticated catalog:
- `GET /v1/providers` — active providers only.
- `GET /v1/providers/:providerId/programs` — active programs and approved market variants.
- `GET /v1/programs/:programId/markets` — active market variants.

User:
- `POST /v1/me/provider-proposals` — create/submit a proposal.
- `GET /v1/me/provider-proposals` — list own proposals and decisions.
- `PATCH /v1/me/provider-proposals/:id` — edit only when draft/needs_changes.
- Offer creation must validate the selected active program and market variant server-side.

Admin:
- `GET /v1/admin/provider-proposals` — review queue.
- `GET /v1/admin/provider-proposals/:id` — proposal and validation evidence.
- `POST /v1/admin/provider-proposals/:id/decision` — approve, needs_changes, reject or merge.
- `PATCH /v1/admin/providers/:id/status` — pause/retire with audit reason.

All admin routes must use the existing server-side admin authorization pattern. Never trust a client-supplied admin flag.

## 7. Critical invariants and tests

- A user cannot create an offer with an arbitrary provider name or unapproved program/variant.
- A proposal never appears in public provider/program/offer discovery.
- A proposal cannot be used as a program ID in offer creation.
- Only an administrator can approve or reject a proposal.
- Approval is auditable and creates/links catalog records exactly once (idempotent).
- Duplicate provider proposals can be merged without creating duplicate provider identities.
- Paused/retired providers, programs or variants cannot receive new offers.
- Existing exchanges and attribution records remain readable if a catalog entry is later paused/retired.
- Users cannot change provider/program/market identity after an offer has an exchange attached, unless a carefully audited correction flow is introduced.
- Referral secrets never appear in proposal review responses, audit logs or error messages.
- Tests cover malicious URLs, redirect chains, shorteners, duplicate submissions, concurrent approval and authorization failures.

## 8. Current implementation gaps

Observed on `feature/marketplace-http-api-v1`:
- `referral_programs` currently stores `provider_key` directly; there is no separate provider catalog or market-variant table.
- Provider directory UI is currently grouped from active offers, so a provider with no active offer is invisible.
- Offer creation currently uses a hard-coded `TEST_PROGRAM_ID`.
- Existing offer creation checks that the referenced program is active, which is a useful base, but there is no user-submitted provider proposal flow or administrator catalog review.
- Existing offer statuses do not yet include `pending_review`; moderation should be introduced as a distinct, explicit lifecycle rather than silently overloading the current draft/active states.

## 9. Implementation sequence

1. Confirm this model and map existing provider/program rows to the normalized catalog without losing IDs or historical references.
2. Add migration(s) on the test database only: provider catalog, market variants, proposal queue, moderation and audit constraints.
3. Add service methods and API routes with server-side authorization and invariant tests.
4. Add catalog-driven provider/program/market selectors; remove `TEST_PROGRAM_ID`.
5. Add the separate provider proposal form and submitter status view.
6. Add administrator proposal queue, detail view, decision workflow and audit trail.
7. Add domain checks, abuse limits, duplicate detection and offer moderation integration.
8. Run migration rollback/replay checks, API tests, UI tests and manual end-to-end flows before considering any production migration.

No production database migration, merge to main or production deployment is part of this specification.
