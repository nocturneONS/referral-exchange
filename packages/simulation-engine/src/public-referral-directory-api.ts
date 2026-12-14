import type { MarketplaceAuthenticator, VerifiedMarketplaceIdentity } from "./marketplace-authenticator.js";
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
          AND ($1 = '' OR to_tsvector('simple', r.title || ' ' || r.category || ' ' || r.description || ' ' || p.display_name) @@ plainto_tsquery('simple', $1))
          AND ($2 = '' OR v.country_code = $2)
          AND ($3 = '' OR p.provider_key = $3)
          AND ($4 = '' OR r.category = $4)
          AND ($5::uuid IS NULL OR NOT EXISTS (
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
          AND ($2::uuid IS NULL OR NOT EXISTS (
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
      const referralUrl = textField(body, "referralUrl", 4096, false);
      const referralCode = textField(body, "referralCode", 512, false);
      if (!safeUuid(providerId) || !safeUuid(marketVariantId)) throw new DirectoryError(400, "Invalid provider or market variant");
      if (!referralUrl?.trim() && !referralCode?.trim()) throw new DirectoryError(400, "A referral URL or code is required");
      if (referralUrl) {
        let parsed: URL;
        try { parsed = new URL(referralUrl); } catch { throw new DirectoryError(400, "Referral URL must be HTTPS"); }
        if (parsed.protocol !== "https:" || parsed.username || parsed.password) throw new DirectoryError(400, "Referral URL must be a credential-free HTTPS URL");
      }
      const recent = await deps.db.query<{ count: string }>(
        "SELECT count(*)::text AS count FROM public_referrals WHERE owner_account_id=$1 AND created_at > clock_timestamp() - interval '24 hours'",
        [accountId],
      );
      if (Number(recent.rows[0]?.count || 0) >= 10) throw new DirectoryError(429, "Daily referral submission limit reached");
      const encrypted = await deps.encryptReferral({ ...(referralUrl ? { referralUrl } : {}), ...(referralCode ? { referralCode } : {}) });
      const inserted = await deps.db.query(`
        INSERT INTO public_referrals (owner_account_id, provider_id, market_variant_id, title, category, description,
          referral_url_ciphertext, referral_code_ciphertext, encryption_key_ref)
        SELECT $1, p.provider_id, v.variant_id, $4, $5, $6, $7, $8, $9
        FROM referral_providers p
        JOIN referral_programs rp ON rp.provider_id=p.provider_id AND rp.program_status='active'
        JOIN program_market_variants v ON v.program_id=rp.program_id AND v.variant_id=$3 AND v.status='active'
        WHERE p.provider_id=$2 AND p.status='active'
          AND (SELECT count(*) FROM public_referrals prior
               WHERE prior.owner_account_id=$1 AND prior.created_at > clock_timestamp() - interval '24 hours') < 10
        RETURNING referral_id AS "referralId", status`,
        [accountId, providerId, marketVariantId, title, category, description,
         encrypted.referralUrlCiphertext ? Buffer.from(encrypted.referralUrlCiphertext, "base64") : null,
         encrypted.referralCodeCiphertext ? Buffer.from(encrypted.referralCodeCiphertext, "base64") : null,
         encrypted.encryptionKeyRef]);
      if (!inserted.rows[0]) throw new DirectoryError(400, "Provider or market variant is not approved");
      return reply(201, { data: { referral: inserted.rows[0] } });
    }
    if (request.method === "GET" && path === "/v1/directory/me/referrals") {
      const { accountId } = await identityFor(request, deps);
      const result = await deps.db.query(`
        SELECT r.referral_id AS "referralId", r.title, r.description, r.status,
               r.views_count AS "viewsCount", r.clicks_count AS "clicksCount",
               r.moderation_note AS "moderationNote", r.created_at AS "createdAt",
               p.display_name AS "providerName", v.country_code AS "countryCode"
        FROM public_referrals r JOIN referral_providers p ON p.provider_id=r.provider_id
        JOIN program_market_variants v ON v.variant_id=r.market_variant_id
        WHERE r.owner_account_id=$1 ORDER BY r.created_at DESC LIMIT 100`, [accountId]);
      return reply(200, { data: { referrals: result.rows } });
    }
    const own = path.match(/^\/v1\/directory\/me\/referrals\/([0-9a-f-]{36})$/i);
    if (request.method === "PATCH" && own) {
      if (!safeUuid(own[1]!)) throw new DirectoryError(400, "Invalid referral id");
      const { accountId } = await identityFor(request, deps);
      const body = await readBody(request);
      assertOnlyKeys(body, ["status"]);
      const status = textField(body, "status", 20)!;
      if (!["paused", "pending_review"].includes(status)) throw new DirectoryError(400, "Only pause or resubmit is allowed");
      const result = await deps.db.query(`
        UPDATE public_referrals SET status=$3, updated_at=clock_timestamp(),
          moderation_note=CASE WHEN $3='pending_review' THEN NULL ELSE moderation_note END
        WHERE referral_id=$1 AND owner_account_id=$2 AND status IN ('published','rejected','paused')
        RETURNING referral_id AS "referralId", status`, [own[1], accountId, status]);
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
        UPDATE public_referrals SET status=$2, moderation_note=$3, reviewed_by=$4,
          reviewed_at=clock_timestamp(), updated_at=clock_timestamp()
        WHERE referral_id=$1 AND status='pending_review'
        RETURNING referral_id AS "referralId", status`,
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
