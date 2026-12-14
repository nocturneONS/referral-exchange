import type { MarketplaceAuthenticator, VerifiedMarketplaceIdentity } from "./marketplace-authenticator.js";
import { validateProviderReferralLink, type ProviderReferralLinkRule } from "./referral-link-validator.js";
import type { PostgresMarketplaceService } from "./postgres-marketplace-service.js";

type Db = {
  query<Row = Record<string, unknown>>(sql: string, values?: unknown[]): Promise<{ rows: Row[]; rowCount?: number | null }>;
};
type Dependencies = {
  db: Db;
  authenticator: MarketplaceAuthenticator;
  marketplace: Pick<PostgresMarketplaceService, "provisionAccount" | "isMarketplaceAdmin">;
  encryptReferral: (input: { referralUrl?: string; referralCode?: string }) => Promise<{
    referralUrlCiphertext?: string; referralCodeCiphertext?: string; encryptionKeyRef: string;
  }>;
  decryptReferral: (input: { referralUrlCiphertext?: Buffer; referralCodeCiphertext?: Buffer; encryptionKeyRef: string }) =>
    Promise<{ referralUrl?: string; referralCode?: string }>;
};

class DirectoryError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
const reply = (status: number, body: Record<string, unknown>) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });
function bodyObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new DirectoryError(400, "Invalid JSON body");
  return value as Record<string, unknown>;
}
function textField(body: Record<string, unknown>, key: string, max: number, required = true): string | undefined {
  const value = body[key];
  if (value === undefined && !required) return undefined;
  // Reject NUL and non-whitespace control characters before values reach persistence.
  // Newlines and tabs remain valid in descriptions and moderation notes.
  if (typeof value !== "string" || value.length > max ||
      (required && !value.trim()) || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value)) {
    throw new DirectoryError(400, `${key} is invalid`);
  }
  return value;
}
function assertOnlyKeys(body: Record<string, unknown>, allowed: readonly string[]): void {
  if (Object.keys(body).some(key => !allowed.includes(key))) {
    throw new DirectoryError(400, "Request contains unsupported fields");
  }
}
function pageNumber(url: URL, key: string, fallback: number, max: number): number {
  const raw = url.searchParams.get(key);
  if (raw === null) return fallback;
  if (!/^\d+$/.test(raw)) throw new DirectoryError(400, `${key} must be a non-negative integer`);
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n > max) throw new DirectoryError(400, `${key} is outside allowed range`);
  return n;
}
async function readBody(request: Request): Promise<Record<string, unknown>> {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    throw new DirectoryError(415, "Content-Type must be application/json");
  }
  const maxBytes = 16_384;
  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  if (declaredLength > maxBytes) throw new DirectoryError(413, "Request body is too large");
  if (!request.body) throw new DirectoryError(400, "Request body is required");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new DirectoryError(413, "Request body is too large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    const raw = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
    return bodyObject(JSON.parse(raw));
  } catch (error) {
    if (error instanceof DirectoryError) throw error;
    throw new DirectoryError(400, "Invalid JSON body");
  }
}
async function identityFor(request: Request, deps: Dependencies): Promise<{ identity: VerifiedMarketplaceIdentity; accountId: string }> {
  const header = request.headers.get("authorization");
  if (!header || !/^Bearer\s+\S+$/i.test(header)) throw new DirectoryError(401, "Bearer authentication is required");
  let identity: VerifiedMarketplaceIdentity;
  try { identity = await deps.authenticator.verifyAuthorizationHeader(header); }
  catch { throw new DirectoryError(401, "Authentication failed"); }
  if (!identity?.authProvider || !identity.subjectId || !identity.handle || !identity.displayName) {
    throw new DirectoryError(401, "Verified account identity is incomplete");
  }
  const accountId = await deps.marketplace.provisionAccount({
    authProvider: identity.authProvider, verifiedSubjectId: identity.subjectId,
    handle: identity.handle, displayName: identity.displayName,
  });
  return { identity, accountId };
}
async function optionalIdentityFor(
  request: Request,
  deps: Dependencies,
): Promise<{ identity: VerifiedMarketplaceIdentity; accountId: string } | null> {
  if (request.headers.get("authorization") === null) return null;
  return identityFor(request, deps);
}
function safeUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
function uuidArray(value: unknown, key: string, max = 20): string[] {
  if (!Array.isArray(value) || value.length > max || value.some(item => typeof item !== "string" || !safeUuid(item))) {
    throw new DirectoryError(400, `${key} must be an array of at most ${max} UUIDs`);
  }
  const unique = [...new Set(value as string[])];
  if (unique.length !== value.length) throw new DirectoryError(400, `${key} must not contain duplicates`);
  return unique;
}
function stringArray(
  value: unknown,
  key: string,
  options: { min?: number; max?: number; maxLength?: number; validate: (item: string) => boolean },
): string[] {
  const min = options.min ?? 0;
  const max = options.max ?? 50;
  const maxLength = options.maxLength ?? 256;
  if (!Array.isArray(value) || value.length < min || value.length > max ||
      value.some(item => typeof item !== "string" || item.length > maxLength ||
        !item.trim() || /[\u0000-\u001f\u007f]/.test(item) || !options.validate(item))) {
    throw new DirectoryError(400, key + " contains invalid values");
  }
  const normalized = (value as string[]).map(item => item.trim());
  if (new Set(normalized.map(item => item.toLowerCase())).size !== normalized.length) {
    throw new DirectoryError(400, key + " must not contain duplicates");
  }
  return normalized;
}
function exactHostname(value: string): boolean {
  const host = value.trim().toLowerCase().replace(/\.$/, "");
  if (host.length > 253 || host.includes("*") || host.includes(":") ||
      !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)) return false;
  return true;
}
function safePathPrefix(value: string): boolean {
  if (!value.startsWith("/") || value.length > 256 || value.includes("//") ||
      /[?#%]/.test(value) || value.includes("\\")) return false;
  return !value.split("/").some(segment => segment === "." || segment === "..");
}

/** Public directory routes; discovery exclusion is shared through the My Referrals provider-membership view. */
export async function handlePublicReferralDirectory(request: Request, deps: Dependencies): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/$/, "") || "/";
  if (!(path === "/v1/directory" || path.startsWith("/v1/directory/") ||
        path === "/v1/admin/directory" || path.startsWith("/v1/admin/directory/"))) return null;
  try {
    if (request.method === "GET" && path === "/v1/directory/referrals") {
      const limit = pageNumber(url, "limit", 20, 50);
      const offset = pageNumber(url, "offset", 0, 10000);
      const q = (url.searchParams.get("q") || "").trim();
      if (q.length > 120 || /[\u0000-\u001F\u007F]/.test(q)) throw new DirectoryError(400, "q is invalid or too long");
      const country = (url.searchParams.get("country") || "").toUpperCase();
      if (country && !/^[A-Z]{2}$/.test(country)) throw new DirectoryError(400, "country must be an ISO alpha-2 code");
      const provider = url.searchParams.get("provider") || "";
      if (provider.length > 80 || /[\u0000-\u001F\u007F]/.test(provider)) throw new DirectoryError(400, "provider is invalid or too long");
      const category = (url.searchParams.get("category") || "").trim();
      if (category.length > 60 || /[\u0000-\u001F\u007F]/.test(category)) throw new DirectoryError(400, "category is invalid or too long");
      const viewer = await optionalIdentityFor(request, deps);
      const result = await deps.db.query(`
        SELECT r.referral_id AS "referralId", r.title, r.category, r.description, r.status,
               r.views_count AS "viewsCount", r.clicks_count AS "clicksCount",
               r.created_at AS "createdAt", p.display_name AS "providerName",
               p.provider_key AS "providerKey", v.country_code AS "countryCode",
               v.locale, v.currency, r.referral_url_ciphertext AS "referralUrlCiphertext",
               r.referral_code_ciphertext AS "referralCodeCiphertext",
               r.encryption_key_ref AS "encryptionKeyRef"
        FROM public_referrals r
        JOIN referral_providers p ON p.provider_id = r.provider_id AND p.status = 'active'
        JOIN program_market_variants v ON v.variant_id = r.market_variant_id AND v.status = 'active'
        WHERE r.status = 'published'
          AND NOT EXISTS (
            SELECT 1
            FROM referral_entry_sources source
            JOIN referral_entries canonical ON canonical.referral_entry_id=source.referral_entry_id
            WHERE source.source_type='public_referrals'
              AND source.source_record_id=r.referral_id
              AND (canonical.archived_at IS NOT NULL OR canonical.catalog_status <> 'published')
          )
          AND ($1 = '' OR to_tsvector('simple', r.title || ' ' || r.category || ' ' || r.description || ' ' || p.display_name) @@ plainto_tsquery('simple', $1))
          AND ($2 = '' OR v.country_code = $2)
          AND ($3 = '' OR p.provider_key = $3)
          AND ($4 = '' OR r.category = $4)
          AND ($5::uuid IS NULL OR r.owner_account_id = $5::uuid OR NOT EXISTS (
            SELECT 1 FROM account_referral_provider_memberships mine
            WHERE mine.account_id = $5::uuid AND mine.provider_id = p.provider_id
          ))
        ORDER BY r.created_at DESC LIMIT $6 OFFSET $7`,
        [q, country, provider, category, viewer?.accountId ?? null, limit, offset]);
      const referrals = await Promise.all(result.rows.map(async row => {
        const { referralUrlCiphertext, referralCodeCiphertext, encryptionKeyRef, ...publicRow } = row as Record<string, any>;
        let secret: { referralUrl?: string; referralCode?: string } = {};
        try {
          secret = await deps.decryptReferral({
            ...(referralUrlCiphertext ? { referralUrlCiphertext: Buffer.from(referralUrlCiphertext) } : {}),
            ...(referralCodeCiphertext ? { referralCodeCiphertext: Buffer.from(referralCodeCiphertext) } : {}),
            encryptionKeyRef,
          });
        } catch { /* fail closed: do not expose ciphertext or partial secret */ }
        return { ...publicRow, ...secret };
      }));
      return reply(200, { data: { referrals, limit, offset } });
    }
    const detail = path.match(/^\/v1\/directory\/referrals\/([0-9a-f-]{36})$/i);
    if (request.method === "GET" && detail) {
      if (!safeUuid(detail[1]!)) throw new DirectoryError(400, "Invalid referral id");
      const viewer = await optionalIdentityFor(request, deps);
      const result = await deps.db.query(`
        SELECT r.referral_id AS "referralId", r.title, r.category, r.description, r.referral_url_ciphertext AS "referralUrlCiphertext",
               r.referral_code_ciphertext AS "referralCodeCiphertext", r.encryption_key_ref AS "encryptionKeyRef",
               p.display_name AS "providerName", p.provider_key AS "providerKey",
               v.country_code AS "countryCode", v.locale, v.currency
        FROM public_referrals r JOIN referral_providers p ON p.provider_id=r.provider_id
        JOIN program_market_variants v ON v.variant_id=r.market_variant_id
        WHERE r.referral_id=$1 AND r.status='published' AND p.status='active' AND v.status='active'
          AND NOT EXISTS (
            SELECT 1
            FROM referral_entry_sources source
            JOIN referral_entries canonical ON canonical.referral_entry_id=source.referral_entry_id
            WHERE source.source_type='public_referrals'
              AND source.source_record_id=r.referral_id
              AND (canonical.archived_at IS NOT NULL OR canonical.catalog_status <> 'published')
          )
          AND ($2::uuid IS NULL OR r.owner_account_id = $2::uuid OR NOT EXISTS (
            SELECT 1 FROM account_referral_provider_memberships mine
            WHERE mine.account_id = $2::uuid AND mine.provider_id = p.provider_id
          ))`, [detail[1], viewer?.accountId ?? null]);
      const row = result.rows[0] as Record<string, any> | undefined;
      if (!row) throw new DirectoryError(404, "Referral not found");
      await deps.db.query("UPDATE public_referrals SET views_count=views_count+1 WHERE referral_id=$1", [detail[1]]);
      const { referralUrlCiphertext, referralCodeCiphertext, encryptionKeyRef, ...publicRow } = row;
      const secret = await deps.decryptReferral({
        ...(referralUrlCiphertext ? { referralUrlCiphertext: Buffer.from(referralUrlCiphertext) } : {}),
        ...(referralCodeCiphertext ? { referralCodeCiphertext: Buffer.from(referralCodeCiphertext) } : {}),
        encryptionKeyRef,
      });
      return reply(200, { data: { referral: { ...publicRow, ...secret } } });
    }
    if (request.method === "POST" && path === "/v1/directory/referrals") {
      const { accountId } = await identityFor(request, deps);
      const body = await readBody(request);
      assertOnlyKeys(body, ["providerId", "marketVariantId", "title", "category", "description", "referralUrl", "referralCode"]);
      const providerId = textField(body, "providerId", 36)!;
      const marketVariantId = textField(body, "marketVariantId", 36)!;
      const title = textField(body, "title", 140)!;
      const category = textField(body, "category", 60)!;
      const description = textField(body, "description", 2000, false) || "";
      const referralUrl = textField(body, "referralUrl", 2048, false);
      const referralCode = textField(body, "referralCode", 512, false);
      if (!safeUuid(providerId) || !safeUuid(marketVariantId)) throw new DirectoryError(400, "Invalid provider or market variant");
      if (!referralUrl?.trim() && !referralCode?.trim()) throw new DirectoryError(400, "A referral URL or code is required");
      const recent = await deps.db.query<{ count: string }>(
        "SELECT count(*)::text AS count FROM public_referrals WHERE owner_account_id=$1 AND created_at > clock_timestamp() - interval '24 hours'",
        [accountId],
      );
      if (Number(recent.rows[0]?.count || 0) >= 10) throw new DirectoryError(429, "Daily referral submission limit reached");

      // Rules are administrator-controlled, exact-host allowlists. No URL is fetched or redirected.
      const activeRule = await deps.db.query<{
        rule_id: string; program_id: string; rule_version: number; allowed_hosts: string[];
        allowed_path_prefixes: string[]; required_query_keys: string[]; required_path_prefixes: string[];
        allow_host_only: boolean; allow_code_only: boolean;
      }>(`
        SELECT rule.rule_id, rule.program_id, rule.rule_version, rule.allowed_hosts,
               rule.allowed_path_prefixes, rule.required_query_keys, rule.required_path_prefixes,
               rule.allow_host_only, rule.allow_code_only
        FROM program_market_variants variant
        JOIN referral_programs program ON program.program_id=variant.program_id
          AND program.provider_id=$1 AND program.program_status='active'
        JOIN referral_providers provider ON provider.provider_id=program.provider_id AND provider.status='active'
        JOIN provider_referral_link_rules rule ON rule.program_id=program.program_id AND rule.status='active'
        WHERE variant.variant_id=$2 AND variant.status='active'
        LIMIT 1`, [providerId, marketVariantId]);
      const ruleRow = activeRule.rows[0];
      const rule: ProviderReferralLinkRule | null = ruleRow ? {
        allowedHosts: ruleRow.allowed_hosts,
        allowedPathPrefixes: ruleRow.allowed_path_prefixes,
        requiredQueryKeys: ruleRow.required_query_keys,
        requiredPathPrefixes: ruleRow.required_path_prefixes,
        allowHostOnly: ruleRow.allow_host_only,
        allowCodeOnly: ruleRow.allow_code_only,
      } : null;
      const validation = validateProviderReferralLink({ referralUrl, referralCode, rule });
      const catalogStatus = validation.status === "verified" ? "published"
        : validation.status === "rejected" ? "rejected" : "pending_review";
      const encrypted = await deps.encryptReferral({ ...(referralUrl ? { referralUrl } : {}), ...(referralCode ? { referralCode } : {}) });
      const urlCiphertext = encrypted.referralUrlCiphertext ? Buffer.from(encrypted.referralUrlCiphertext, "base64") : null;
      const codeCiphertext = encrypted.referralCodeCiphertext ? Buffer.from(encrypted.referralCodeCiphertext, "base64") : null;
      const inserted = await deps.db.query(`
        WITH selected AS (
          SELECT program.program_id, provider.provider_id, variant.variant_id
          FROM referral_providers provider
          JOIN referral_programs program ON program.provider_id=provider.provider_id AND program.program_status='active'
          JOIN program_market_variants variant ON variant.program_id=program.program_id
            AND variant.variant_id=$3 AND variant.status='active'
          WHERE provider.provider_id=$2 AND provider.status='active'
        ), canonical AS (
          INSERT INTO referral_entries (
            owner_account_id, provider_id, program_id, market_variant_id, title, category, description,
            referral_url_ciphertext, referral_code_ciphertext, encryption_key_ref,
            validation_status, validation_rule_version, validated_at, catalog_status
          )
          SELECT $1, selected.provider_id, selected.program_id, selected.variant_id, $4, $5, $6,
                 $7, $8, $9, $10, $11, clock_timestamp(), $12
          FROM selected
          WHERE (SELECT count(*) FROM public_referrals prior
                 WHERE prior.owner_account_id=$1 AND prior.created_at > clock_timestamp() - interval '24 hours') < 10
          RETURNING referral_entry_id, owner_account_id, provider_id, market_variant_id,
                    title, category, description, referral_url_ciphertext, referral_code_ciphertext,
                    encryption_key_ref, catalog_status
        ), legacy AS (
          INSERT INTO public_referrals (
            owner_account_id, provider_id, market_variant_id, title, category, description,
            referral_url_ciphertext, referral_code_ciphertext, encryption_key_ref, status
          )
          SELECT owner_account_id, provider_id, market_variant_id, title, category, description,
                 referral_url_ciphertext, referral_code_ciphertext, encryption_key_ref,
                 CASE catalog_status WHEN 'published' THEN 'published'
                   WHEN 'rejected' THEN 'rejected' ELSE 'pending_review' END
          FROM canonical
          RETURNING referral_id, owner_account_id, provider_id, market_variant_id, title, status, created_at
        ), linked AS (
          INSERT INTO referral_entry_sources (source_type, source_record_id, referral_entry_id)
          SELECT 'public_referrals', legacy.referral_id, canonical.referral_entry_id
          FROM legacy CROSS JOIN canonical
          RETURNING referral_entry_id
        ), audited AS (
          INSERT INTO referral_link_validation_events (
            referral_entry_id, rule_id, rule_version, result, reason_code, safe_details
          )
          SELECT canonical.referral_entry_id, $13::uuid, $11::integer, $10, $14, $15::jsonb
          FROM canonical
          RETURNING validation_event_id
        ), activity AS (
          INSERT INTO referral_entry_activity (referral_entry_id, actor_account_id, action, changed_fields, safe_details)
          SELECT referral_entry_id, $1, 'created',
                 ARRAY['provider_id','market_variant_id','title','category','description','referral_secret'],
                 jsonb_build_object('validation_status',$10,'catalog_status',$12)
          FROM canonical
          RETURNING activity_id
        )
        SELECT legacy.referral_id AS "referralId", legacy.status,
               canonical.referral_entry_id AS "referralEntryId",
               $10::text AS "validationStatus", $12::text AS "catalogStatus"
        FROM legacy CROSS JOIN canonical`,
        [accountId, providerId, marketVariantId, title, category, description, urlCiphertext, codeCiphertext,
         encrypted.encryptionKeyRef, validation.status, ruleRow?.rule_version ?? null, catalogStatus,
         ruleRow?.rule_id ?? null, validation.reasonCode, JSON.stringify(validation.safeDetails)]);
      if (!inserted.rows[0]) throw new DirectoryError(400, "Provider or market variant is not approved, or the daily submission limit was reached");
      return reply(201, { data: { referral: inserted.rows[0] } });
    }
    if (request.method === "GET" && path === "/v1/directory/me/referrals") {
      const { accountId } = await identityFor(request, deps);
      const result = await deps.db.query(`
        SELECT r.referral_id AS "referralId", r.title, r.description, r.status,
               r.views_count AS "viewsCount", r.clicks_count AS "clicksCount",
               r.moderation_note AS "moderationNote", r.created_at AS "createdAt",
               p.display_name AS "providerName", v.country_code AS "countryCode",
               e.referral_entry_id AS "referralEntryId",
               e.validation_status AS "validationStatus", e.catalog_status AS "catalogStatus",
               COALESCE(listing.listing_status, 'not_listed') AS "listingStatus",
               COALESCE(listing.matching_mode, 'open_to_proposals') AS "matchingMode",
               COALESCE(ARRAY(
                 SELECT wanted.provider_id::text
                 FROM marketplace_listing_wanted_providers wanted
                 WHERE wanted.listing_id=listing.listing_id
                 ORDER BY wanted.provider_id
               ), ARRAY[]::text[]) AS "wantedProviderIds"
        FROM public_referrals r JOIN referral_providers p ON p.provider_id=r.provider_id
        JOIN program_market_variants v ON v.variant_id=r.market_variant_id
        LEFT JOIN referral_entry_sources source
          ON source.source_type='public_referrals' AND source.source_record_id=r.referral_id
        LEFT JOIN referral_entries e ON e.referral_entry_id=source.referral_entry_id
        LEFT JOIN marketplace_listings listing ON listing.referral_entry_id=e.referral_entry_id
        WHERE r.owner_account_id=$1
          AND NOT EXISTS (
            SELECT 1 FROM referral_entry_sources archived_source
            JOIN referral_entries archived_entry ON archived_entry.referral_entry_id=archived_source.referral_entry_id
            WHERE archived_source.source_type='public_referrals'
              AND archived_source.source_record_id=r.referral_id
              AND archived_entry.archived_at IS NOT NULL
          )
        ORDER BY r.created_at DESC LIMIT 100`, [accountId]);
      return reply(200, { data: { referrals: result.rows } });
    }
    const listing = path.match(/^\/v1\/directory\/me\/referrals\/([0-9a-f-]{36})\/listing$/i);
    if (listing && !safeUuid(listing[1]!)) throw new DirectoryError(400, "Invalid referral entry id");
    if (request.method === "POST" && listing) {
      const { accountId } = await identityFor(request, deps);
      const body = await readBody(request);
      assertOnlyKeys(body, ["matchingMode", "wantedProviderIds"]);
      const matchingMode = textField(body, "matchingMode", 32)!;
      if (!["open_to_proposals", "wanted_providers"].includes(matchingMode)) {
        throw new DirectoryError(400, "Invalid listing matching mode");
      }
      const wantedProviderIds = uuidArray(body.wantedProviderIds ?? [], "wantedProviderIds");
      if (matchingMode === "wanted_providers" && wantedProviderIds.length === 0) {
        throw new DirectoryError(400, "Select at least one wanted provider");
      }
      if (matchingMode === "open_to_proposals" && wantedProviderIds.length > 0) {
        throw new DirectoryError(400, "Open listings cannot restrict wanted providers");
      }
      if (wantedProviderIds.length) {
        const providers = await deps.db.query<{ count: number }>(
          "SELECT count(*)::int AS count FROM referral_providers WHERE provider_id = ANY($1::uuid[]) AND status='active'",
          [wantedProviderIds],
        );
        if (Number(providers.rows[0]?.count || 0) !== wantedProviderIds.length) {
          throw new DirectoryError(400, "One or more wanted providers are not active");
        }
      }
      const result = await deps.db.query(`
        WITH entry AS (
          SELECT referral_entry_id, owner_account_id, program_id, market_variant_id, title, description,
                 reward_summary, referral_url_ciphertext, referral_code_ciphertext, encryption_key_ref
          FROM referral_entries
          WHERE referral_entry_id=$2 AND owner_account_id=$1
            AND validation_status IN ('verified','legacy_moderated') AND catalog_status='published' AND archived_at IS NULL
        ), offer AS (
          INSERT INTO referral_offers (
            owner_account_id, program_id, market_variant_id, title, description, reward_summary,
            referral_url_ciphertext, referral_code_ciphertext, encryption_key_ref,
            offer_status, published_at, referral_entry_id
          )
          SELECT owner_account_id, program_id, market_variant_id, title, description, reward_summary,
                 referral_url_ciphertext, referral_code_ciphertext, encryption_key_ref,
                 'active', clock_timestamp(), referral_entry_id
          FROM entry
          ON CONFLICT (referral_entry_id) WHERE referral_entry_id IS NOT NULL
          DO UPDATE SET offer_status='active',
            published_at=COALESCE(referral_offers.published_at, clock_timestamp()),
            closed_at=NULL, updated_at=clock_timestamp()
          RETURNING offer_id, referral_entry_id
        ), saved_listing AS (
          INSERT INTO marketplace_listings (
            referral_entry_id, legacy_offer_id, listing_status, matching_mode, published_at
          )
          SELECT offer.referral_entry_id, offer.offer_id, 'active', $3, clock_timestamp()
          FROM offer
          ON CONFLICT (referral_entry_id)
          DO UPDATE SET legacy_offer_id=EXCLUDED.legacy_offer_id,
            listing_status='active', matching_mode=EXCLUDED.matching_mode,
            published_at=COALESCE(marketplace_listings.published_at, clock_timestamp()),
            closed_at=NULL, updated_at=clock_timestamp()
          RETURNING listing_id, referral_entry_id, legacy_offer_id, listing_status, matching_mode
        ), deleted_wanted AS (
          DELETE FROM marketplace_listing_wanted_providers wanted
          USING saved_listing listing
          WHERE wanted.listing_id=listing.listing_id
          RETURNING wanted.listing_id
        ), inserted_wanted AS (
          INSERT INTO marketplace_listing_wanted_providers (listing_id, provider_id)
          SELECT listing.listing_id, selected.provider_id
          FROM saved_listing listing
          CROSS JOIN (SELECT count(*) FROM deleted_wanted) deletion_barrier
          CROSS JOIN unnest($4::uuid[]) AS selected(provider_id)
          ON CONFLICT DO NOTHING
          RETURNING listing_id
        ), activity AS (
          INSERT INTO referral_entry_activity (referral_entry_id, actor_account_id, action, changed_fields, safe_details)
          SELECT referral_entry_id, $1, 'listing_updated',
                 ARRAY['listing_status','matching_mode','wanted_provider_ids'],
                 jsonb_build_object('matchingMode',$3,'wantedProviderCount',cardinality($4::uuid[]))
          FROM saved_listing
          RETURNING activity_id
        )
        SELECT listing_id AS "listingId", referral_entry_id AS "referralEntryId",
               legacy_offer_id AS "offerId", listing_status AS "listingStatus",
               matching_mode AS "matchingMode"
        FROM saved_listing`, [accountId, listing[1], matchingMode, wantedProviderIds]);
      if (!result.rows[0]) throw new DirectoryError(404, "Verified referral entry not found or not owned by this account");
      return reply(201, { data: { listing: result.rows[0] } });
    }
    if (request.method === "PATCH" && listing) {
      const { accountId } = await identityFor(request, deps);
      const body = await readBody(request);
      assertOnlyKeys(body, ["status"]);
      const status = textField(body, "status", 20)!;
      if (!["paused", "closed"].includes(status)) throw new DirectoryError(400, "Only pause or close is allowed");
      const result = await deps.db.query(`
        WITH changed AS (
          UPDATE marketplace_listings listing
          SET listing_status=$3, updated_at=clock_timestamp(),
              closed_at=CASE WHEN $3='closed' THEN COALESCE(closed_at,clock_timestamp()) ELSE NULL END
          FROM referral_entries entry
          WHERE listing.referral_entry_id=entry.referral_entry_id
            AND entry.referral_entry_id=$2 AND entry.owner_account_id=$1
          RETURNING listing.listing_id, listing.referral_entry_id, listing.legacy_offer_id, listing.listing_status
        ), offer AS (
          UPDATE referral_offers legacy
          SET offer_status=changed.listing_status,
              closed_at=CASE WHEN changed.listing_status='closed' THEN COALESCE(legacy.closed_at,clock_timestamp()) ELSE NULL END,
              updated_at=clock_timestamp()
          FROM changed
          WHERE legacy.offer_id=changed.legacy_offer_id
          RETURNING legacy.offer_id
        ), activity AS (
          INSERT INTO referral_entry_activity (referral_entry_id, actor_account_id, action, changed_fields, safe_details)
          SELECT referral_entry_id, $1,
                 CASE WHEN listing_status='closed' THEN 'listing_closed' ELSE 'listing_updated' END,
                 ARRAY['listing_status'], jsonb_build_object('listingStatus',listing_status)
          FROM changed
          RETURNING activity_id
        )
        SELECT listing_id AS "listingId", referral_entry_id AS "referralEntryId",
               legacy_offer_id AS "offerId", listing_status AS "listingStatus"
        FROM changed`, [accountId, listing[1], status]);
      if (!result.rows[0]) throw new DirectoryError(404, "Exchange listing not found or not owned by this account");
      return reply(200, { data: { listing: result.rows[0] } });
    }
    const own = path.match(/^\/v1\/directory\/me\/referrals\/([0-9a-f-]{36})$/i);
    if (request.method === "DELETE" && own) {
      if (!safeUuid(own[1]!)) throw new DirectoryError(400, "Invalid referral id");
      const { accountId } = await identityFor(request, deps);
      const result = await deps.db.query(`
        WITH owned AS (
          SELECT referral_id FROM public_referrals
          WHERE referral_id=$1 AND owner_account_id=$2
        ), canonical AS (
          UPDATE referral_entries entry
          SET archived_at=COALESCE(entry.archived_at,clock_timestamp()),
              catalog_status='paused', updated_at=clock_timestamp()
          FROM referral_entry_sources source, owned
          WHERE source.source_type='public_referrals'
            AND source.source_record_id=owned.referral_id
            AND entry.referral_entry_id=source.referral_entry_id
            AND entry.owner_account_id=$2
          RETURNING entry.referral_entry_id
        ), closed_listings AS (
          UPDATE marketplace_listings listing
          SET listing_status='closed', closed_at=COALESCE(listing.closed_at,clock_timestamp()),
              updated_at=clock_timestamp()
          FROM canonical
          WHERE listing.referral_entry_id=canonical.referral_entry_id
          RETURNING listing.legacy_offer_id, listing.referral_entry_id
        ), closed_offers AS (
          UPDATE referral_offers offer
          SET offer_status='closed', closed_at=COALESCE(offer.closed_at,clock_timestamp()),
              updated_at=clock_timestamp()
          FROM closed_listings listing
          WHERE offer.offer_id=listing.legacy_offer_id
          RETURNING offer.offer_id
        ), legacy AS (
          UPDATE public_referrals referral
          SET status='paused', updated_at=clock_timestamp()
          FROM owned WHERE referral.referral_id=owned.referral_id
          RETURNING referral.referral_id
        ), activity AS (
          INSERT INTO referral_entry_activity
            (referral_entry_id, actor_account_id, action, changed_fields, safe_details)
          SELECT referral_entry_id, $2, 'archived',
                 ARRAY['archived_at','catalog_status','listing_status'],
                 jsonb_build_object('source','my_referrals')
          FROM canonical
          RETURNING activity_id
        )
        SELECT owned.referral_id AS "referralId" FROM owned
      `, [own[1], accountId]);
      if (!result.rows[0]) throw new DirectoryError(404, "Referral not found or not owned by this account");
      return reply(200, { data: { referral: { ...result.rows[0], archived: true } } });
    }
    if (request.method === "PATCH" && own) {
      if (!safeUuid(own[1]!)) throw new DirectoryError(400, "Invalid referral id");
      const { accountId } = await identityFor(request, deps);
      const body = await readBody(request);
      assertOnlyKeys(body, ["status"]);
      const status = textField(body, "status", 20)!;
      if (!["paused", "pending_review"].includes(status)) throw new DirectoryError(400, "Only pause or resubmit is allowed");
      const result = await deps.db.query(`
        WITH changed AS (
          UPDATE public_referrals SET status=$3, updated_at=clock_timestamp(),
            moderation_note=CASE WHEN $3='pending_review' THEN NULL ELSE moderation_note END
          WHERE referral_id=$1 AND owner_account_id=$2 AND status IN ('published','rejected','paused')
          RETURNING referral_id, status
        ), canonical AS (
          UPDATE referral_entries entry
          SET catalog_status=CASE changed.status WHEN 'paused' THEN 'paused' ELSE 'pending_review' END,
              validation_status=CASE WHEN changed.status='pending_review' THEN 'review_required' ELSE entry.validation_status END,
              validated_at=CASE WHEN changed.status='pending_review' THEN NULL ELSE entry.validated_at END,
              updated_at=clock_timestamp()
          FROM referral_entry_sources source
          JOIN changed ON source.source_type='public_referrals' AND source.source_record_id=changed.referral_id
          WHERE entry.referral_entry_id=source.referral_entry_id
          RETURNING entry.referral_entry_id
        )
        SELECT referral_id AS "referralId", status FROM changed`, [own[1], accountId, status]);
      if (!result.rows[0]) throw new DirectoryError(404, "Referral not found or cannot be changed");
      return reply(200, { data: { referral: result.rows[0] } });
    }
    if (request.method === "POST" && path === "/v1/directory/reports") {
      const { accountId } = await identityFor(request, deps);
      const body = await readBody(request);
      assertOnlyKeys(body, ["referralId", "reason", "details"]);
      const referralId = textField(body, "referralId", 36)!;
      const reason = textField(body, "reason", 30)!;
      const details = textField(body, "details", 1000, false) || "";
      if (!safeUuid(referralId) || !["broken_link","expired","misleading","abuse","other"].includes(reason)) {
        throw new DirectoryError(400, "Invalid report");
      }
      await deps.db.query(`INSERT INTO public_referral_reports (referral_id, reporter_account_id, reason, details)
        SELECT referral_id,$2,$3,$4 FROM public_referrals WHERE referral_id=$1 AND status='published'`,
        [referralId, accountId, reason, details]);
      return reply(201, { data: { accepted: true } });
    }
    if (request.method === "GET" && path === "/v1/admin/directory/link-rules") {
      const { accountId } = await identityFor(request, deps);
      if (!(await deps.marketplace.isMarketplaceAdmin(accountId))) throw new DirectoryError(403, "Administrator access required");
      const result = await deps.db.query(`
        SELECT rule.rule_id AS "ruleId", rule.provider_id AS "providerId",
               provider.display_name AS "providerName", rule.program_id AS "programId",
               program.program_name AS "programName", rule.rule_version AS "ruleVersion",
               rule.status, rule.allowed_hosts AS "allowedHosts",
               rule.allowed_path_prefixes AS "allowedPathPrefixes",
               rule.required_query_keys AS "requiredQueryKeys",
               rule.required_path_prefixes AS "requiredPathPrefixes",
               rule.allow_host_only AS "allowHostOnly", rule.allow_code_only AS "allowCodeOnly",
               rule.admin_notes AS "adminNotes", rule.approved_at AS "approvedAt"
        FROM provider_referral_link_rules rule
        JOIN referral_programs program ON program.program_id=rule.program_id
        JOIN referral_providers provider ON provider.provider_id=rule.provider_id
        ORDER BY provider.display_name, program.program_name, rule.rule_version DESC
        LIMIT 250`);
      return reply(200, { data: { rules: result.rows } });
    }
    if (request.method === "POST" && path === "/v1/admin/directory/link-rules") {
      const { accountId } = await identityFor(request, deps);
      if (!(await deps.marketplace.isMarketplaceAdmin(accountId))) throw new DirectoryError(403, "Administrator access required");
      const body = await readBody(request);
      assertOnlyKeys(body, [
        "providerId", "programId", "allowedHosts", "allowedPathPrefixes",
        "requiredQueryKeys", "requiredPathPrefixes", "allowHostOnly", "allowCodeOnly", "adminNotes",
      ]);
      const providerId = textField(body, "providerId", 36)!;
      const programId = textField(body, "programId", 36)!;
      if (!safeUuid(providerId) || !safeUuid(programId)) throw new DirectoryError(400, "Invalid provider or program id");
      const allowedHosts = stringArray(body.allowedHosts, "allowedHosts", { min: 1, max: 50, maxLength: 253, validate: exactHostname })
        .map(host => host.toLowerCase().replace(/\\.$/, ""));
      const allowedPathPrefixes = stringArray(body.allowedPathPrefixes, "allowedPathPrefixes", {
        min: 1, max: 50, maxLength: 256, validate: safePathPrefix,
      });
      const requiredQueryKeys = stringArray(body.requiredQueryKeys ?? [], "requiredQueryKeys", {
        max: 50, maxLength: 80, validate: key => /^[A-Za-z0-9_.-]{1,80}$/.test(key),
      });
      const requiredPathPrefixes = stringArray(body.requiredPathPrefixes ?? [], "requiredPathPrefixes", {
        max: 50, maxLength: 256, validate: safePathPrefix,
      });
      const allowHostOnly = body.allowHostOnly === undefined ? false : body.allowHostOnly;
      const allowCodeOnly = body.allowCodeOnly === undefined ? false : body.allowCodeOnly;
      if (typeof allowHostOnly !== "boolean" || typeof allowCodeOnly !== "boolean") {
        throw new DirectoryError(400, "allowHostOnly and allowCodeOnly must be booleans");
      }
      if (!requiredQueryKeys.length && !requiredPathPrefixes.length && !allowHostOnly && !allowCodeOnly) {
        throw new DirectoryError(400, "A referral signal must be configured");
      }
      const adminNotes = textField(body, "adminNotes", 2000, false) || "";
      const result = await deps.db.query(`
        WITH target AS (
          SELECT program_id FROM referral_programs
          WHERE program_id=$1 AND provider_id=$2 AND program_status='active'
          FOR UPDATE
        ), next_version AS (
          SELECT COALESCE(max(rule_version),0)+1 AS version
          FROM provider_referral_link_rules WHERE program_id=$1
        ), retired AS (
          UPDATE provider_referral_link_rules
          SET status='retired', updated_at=clock_timestamp()
          WHERE program_id=$1 AND status='active'
          RETURNING rule_id
        ), inserted AS (
          INSERT INTO provider_referral_link_rules (
            provider_id, program_id, rule_version, status, allowed_hosts,
            allowed_path_prefixes, required_query_keys, required_path_prefixes,
            allow_host_only, allow_code_only, admin_notes, approved_by, approved_at
          )
          SELECT $2, target.program_id, next_version.version, 'active', $3::text[],
                 $4::text[], $5::text[], $6::text[], $7, $8, $9, $10::uuid, clock_timestamp()
          FROM target CROSS JOIN next_version CROSS JOIN (SELECT count(*) FROM retired) retire_barrier
          RETURNING rule_id, provider_id, program_id, rule_version, status,
                    allowed_hosts, allowed_path_prefixes, required_query_keys,
                    required_path_prefixes, allow_host_only, allow_code_only, approved_at
        )
        SELECT rule_id AS "ruleId", provider_id AS "providerId", program_id AS "programId",
               rule_version AS "ruleVersion", status, allowed_hosts AS "allowedHosts",
               allowed_path_prefixes AS "allowedPathPrefixes", required_query_keys AS "requiredQueryKeys",
               required_path_prefixes AS "requiredPathPrefixes", allow_host_only AS "allowHostOnly",
               allow_code_only AS "allowCodeOnly", approved_at AS "approvedAt"
        FROM inserted`,
        [programId, providerId, allowedHosts, allowedPathPrefixes, requiredQueryKeys,
         requiredPathPrefixes, allowHostOnly, allowCodeOnly, adminNotes, accountId]);
      if (!result.rows[0]) throw new DirectoryError(404, "Active provider program not found");
      return reply(201, { data: { rule: result.rows[0] } });
    }
    if (request.method === "GET" && path === "/v1/admin/directory/referrals") {
      const { accountId } = await identityFor(request, deps);
      if (!(await deps.marketplace.isMarketplaceAdmin(accountId))) throw new DirectoryError(403, "Administrator access required");
      const result = await deps.db.query(`
        SELECT r.referral_id AS "referralId", r.title, r.description, r.status,
          r.created_at AS "createdAt", r.moderation_note AS "moderationNote",
          p.display_name AS "providerName", v.country_code AS "countryCode"
        FROM public_referrals r JOIN referral_providers p ON p.provider_id=r.provider_id
        JOIN program_market_variants v ON v.variant_id=r.market_variant_id
        WHERE r.status='pending_review' ORDER BY r.created_at ASC LIMIT 100`);
      return reply(200, { data: { referrals: result.rows } });
    }
    if (request.method === "GET" && path === "/v1/admin/directory/reports") {
      const { accountId } = await identityFor(request, deps);
      if (!(await deps.marketplace.isMarketplaceAdmin(accountId))) throw new DirectoryError(403, "Administrator access required");
      const result = await deps.db.query(`
        SELECT rp.report_id AS "reportId", rp.referral_id AS "referralId", rp.reason, rp.details,
          rp.created_at AS "createdAt", r.title, p.display_name AS "providerName"
        FROM public_referral_reports rp
        JOIN public_referrals r ON r.referral_id=rp.referral_id
        JOIN referral_providers p ON p.provider_id=r.provider_id
        WHERE rp.status='open' ORDER BY rp.created_at ASC LIMIT 100`);
      return reply(200, { data: { reports: result.rows } });
    }
    const reportDecision = path.match(/^\/v1\/admin\/directory\/reports\/([0-9a-f-]{36})$/i);
    if (request.method === "PATCH" && reportDecision) {
      if (!safeUuid(reportDecision[1]!)) throw new DirectoryError(400, "Invalid report id");
      const { accountId } = await identityFor(request, deps);
      if (!(await deps.marketplace.isMarketplaceAdmin(accountId))) throw new DirectoryError(403, "Administrator access required");
      const body = await readBody(request);
      assertOnlyKeys(body, ["status"]);
      const status = textField(body, "status", 20)!;
      if (!["resolved", "dismissed"].includes(status)) throw new DirectoryError(400, "Invalid report status");
      const result = await deps.db.query(`
        UPDATE public_referral_reports SET status=$2, resolved_at=clock_timestamp()
        WHERE report_id=$1 AND status='open' RETURNING report_id AS "reportId", status`,
        [reportDecision[1], status]);
      if (!result.rows[0]) throw new DirectoryError(404, "Open report not found");
      return reply(200, { data: { report: result.rows[0] } });
    }
    const review = path.match(/^\/v1\/admin\/directory\/referrals\/([0-9a-f-]{36})\/decision$/i);
    if (request.method === "POST" && review) {
      if (!safeUuid(review[1]!)) throw new DirectoryError(400, "Invalid referral id");
      const { accountId } = await identityFor(request, deps);
      if (!(await deps.marketplace.isMarketplaceAdmin(accountId))) throw new DirectoryError(403, "Administrator access required");
      const body = await readBody(request);
      assertOnlyKeys(body, ["decision", "note"]);
      const decision = textField(body, "decision", 20)!;
      const note = textField(body, "note", 1000, false) || "";
      if (!["publish", "reject"].includes(decision)) throw new DirectoryError(400, "Invalid moderation decision");
      const result = await deps.db.query(`
        WITH changed AS (
          UPDATE public_referrals SET status=$2, moderation_note=$3, reviewed_by=$4,
            reviewed_at=clock_timestamp(), updated_at=clock_timestamp()
          WHERE referral_id=$1 AND status='pending_review'
          RETURNING referral_id, status
        ), canonical AS (
          UPDATE referral_entries entry
          SET catalog_status=CASE changed.status WHEN 'published' THEN 'published' ELSE 'rejected' END,
              validation_status=CASE
                WHEN changed.status='published' AND entry.validation_status='review_required' THEN 'legacy_moderated'
                WHEN changed.status='rejected' THEN 'rejected'
                ELSE entry.validation_status END,
              updated_at=clock_timestamp()
          FROM referral_entry_sources source
          JOIN changed ON source.source_type='public_referrals' AND source.source_record_id=changed.referral_id
          WHERE entry.referral_entry_id=source.referral_entry_id
          RETURNING entry.referral_entry_id
        )
        SELECT referral_id AS "referralId", status FROM changed`,
        [review[1], decision === "publish" ? "published" : "rejected", note, accountId]);
      if (!result.rows[0]) throw new DirectoryError(404, "Pending referral not found");
      return reply(200, { data: { referral: result.rows[0] } });
    }
    throw new DirectoryError(404, "Directory endpoint not found");
  } catch (error) {
    if (error instanceof DirectoryError) return reply(error.status, { error: error.message });
    return reply(409, { error: "Directory operation could not be completed" });
  }
}
