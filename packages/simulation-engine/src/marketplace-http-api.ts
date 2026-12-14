import type { PostgresMarketplaceService } from "./postgres-marketplace-service.js";
import type { IpRiskThresholds } from "./abuse-risk.js";
import type { PostgresProviderCatalogService } from "./postgres-provider-catalog-service.js";

import type {
  MarketplaceAuthenticator,
  VerifiedMarketplaceIdentity,
} from "./marketplace-authenticator.js";

type MarketplaceCommands = Pick<
  PostgresMarketplaceService,
  | "provisionAccount"
  | "createOffer"
  | "publishOffer"
  | "pauseOffer"
  | "closeOffer"
  | "updateOffer"
  | "listActiveOffers"
  | "listMyExchanges"
  | "listMyOffers"
  | "getReferralForExchange"
  | "requestExchange"
  | "acceptExchange"
  | "startExchange"
  | "confirmExchangeCompletion"
  | "cancelExchange"
  | "disputeExchange"
  | "isMarketplaceAdmin"
  | "getAbuseAdminOverview"
  | "listAbuseRiskAccounts"
  | "updateAbuseRiskConfig"
  | "reviewAbuseAccount"
  | "listAbuseRiskHistory"
  | "listAbuseAdminAuditLog"
>;

export interface MarketplaceApiOptions {
  service: MarketplaceCommands;
  providerCatalog?: PostgresProviderCatalogService;
  authenticator: MarketplaceAuthenticator;
  maxBodyBytes?: number;
  /** Optional risk telemetry. IP is sourced only from Cloudflare's edge header. */
  observeAccountAccess?: (input: { accountId: string; ipAddress: string }) => Promise<void>;
  encryptReferral?: (input: { referralUrl?: string; referralCode?: string }) => Promise<{
    referralUrlCiphertext?: string; referralCodeCiphertext?: string; encryptionKeyRef: string;
  }>;
  decryptReferral?: (input: {
    referralUrlCiphertext?: Buffer;
    referralCodeCiphertext?: Buffer;
    encryptionKeyRef: string;
  }) => Promise<{ referralUrl?: string; referralCode?: string }>;
}

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const json = (status: number, body: Record<string, unknown>): Response =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });

function objectBody(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new HttpError(400, "Request body must be a JSON object");
  }
  return value as Record<string, unknown>;
}

function assertOnlyKeys(body: Record<string, unknown>, allowed: readonly string[]): void {
  const unknown = Object.keys(body).filter(key => !allowed.includes(key));
  if (unknown.length) throw new HttpError(400, "Request contains unsupported fields");
}

const UNSAFE_CONTROL_CHARACTERS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

function requireString(body: Record<string, unknown>, key: string, max = 500): string {
  const value = body[key];
  if (typeof value !== "string" || !value.trim() || value.length > max || UNSAFE_CONTROL_CHARACTERS.test(value)) {
    throw new HttpError(400, `${key} is required and must be at most ${max} characters`);
  }
  return value;
}

function editableString(body: Record<string, unknown>, key: string, max: number, min = 0): string {
  const value = body[key];
  if (typeof value !== "string" || value.length > max || value.trim().length < min || UNSAFE_CONTROL_CHARACTERS.test(value)) {
    throw new HttpError(400, `${key} must be a string between ${min} and ${max} characters`);
  }
  return value;
}

function optionalString(body: Record<string, unknown>, key: string, max: number): string | undefined {
  const value = body[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string" || value.length > max || UNSAFE_CONTROL_CHARACTERS.test(value)) {
    throw new HttpError(400, `${key} must be a string of at most ${max} characters`);
  }
  return value;
}

function decodeCiphertext(value: unknown, key: string): Buffer | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string" || value.length > 16_384 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw new HttpError(400, `${key} must be base64-encoded ciphertext`);
  }
  const decoded = Buffer.from(value, "base64");
  if (decoded.length === 0 || decoded.toString("base64") !== value) throw new HttpError(400, `${key} must contain canonical non-empty base64 ciphertext`);
  return decoded;
}

async function readJson(request: Request, maxBytes: number): Promise<Record<string, unknown>> {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    throw new HttpError(415, "Content-Type must be application/json");
  }
  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  if (declaredLength > maxBytes) throw new HttpError(413, "Request body is too large");
  if (!request.body) throw new HttpError(400, "Request body is required");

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
        throw new HttpError(413, "Request body is too large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
  } catch {
    throw new HttpError(400, "Request body must contain valid UTF-8 JSON");
  }
  return objectBody(parsed);
}

function idempotencyKey(request: Request): string {
  const key = request.headers.get("idempotency-key");
  if (!key || key.trim().length < 8 || key.length > 200) {
    throw new HttpError(400, "A valid Idempotency-Key header (8–200 characters) is required");
  }
  return key;
}

function errorResponse(error: unknown): Response {
  if (error instanceof HttpError) return json(error.status, { error: error.message });
  // Do not leak SQL errors, provider details, tokens, or internal identifiers.
  return json(409, { error: "The marketplace command could not be completed" });
}


async function provisionAuthenticatedAccount(
  options: MarketplaceApiOptions,
  identity: VerifiedMarketplaceIdentity,
  request: Request,
): Promise<string> {
  const accountId = await options.service.provisionAccount({
    authProvider: identity.authProvider,
    verifiedSubjectId: identity.subjectId,
    handle: identity.handle,
    displayName: identity.displayName,
  });
  const ipAddress = request.headers.get("cf-connecting-ip");
  if (ipAddress && options.observeAccountAccess) {
    try {
      await options.observeAccountAccess({ accountId, ipAddress });
    } catch {
      // Risk telemetry is non-blocking and must never prevent legitimate API access.
    }
  }
  return accountId;
}

async function optionalAuthenticatedAccount(
  options: MarketplaceApiOptions,
  request: Request,
): Promise<string | undefined> {
  const header = request.headers.get("authorization");
  if (header === null) return undefined;
  if (!/^Bearer\s+\S+$/i.test(header)) throw new HttpError(401, "Authentication failed");
  let identity: VerifiedMarketplaceIdentity;
  try { identity = await options.authenticator.verifyAuthorizationHeader(header); }
  catch { throw new HttpError(401, "Authentication failed"); }
  if (!identity?.authProvider || !identity.subjectId || !identity.handle || !identity.displayName) {
    throw new HttpError(401, "Authentication did not provide a verified account identity");
  }
  // Discovery reads must not create IP-risk observations; they only resolve the viewer.
  return options.service.provisionAccount({
    authProvider: identity.authProvider,
    verifiedSubjectId: identity.subjectId,
    handle: identity.handle,
    displayName: identity.displayName,
  });
}

/**
 * Framework-neutral HTTP API handler. The injected authenticator MUST verify signature,
 * issuer, audience, expiry and token purpose before returning a subject. No caller-supplied
 * account ID or provider name is trusted.
 */
export function createMarketplaceApiHandler(options: MarketplaceApiOptions): (request: Request) => Promise<Response> {
  const maxBodyBytes = options.maxBodyBytes ?? 32 * 1024;
  if (!Number.isInteger(maxBodyBytes) || maxBodyBytes < 1024 || maxBodyBytes > 256 * 1024) {
    throw new Error("maxBodyBytes must be between 1024 and 262144");
  }

  return async (request: Request): Promise<Response> => {
    try {
      const url = new URL(request.url);
      const path = url.pathname.replace(/\/$/, "") || "/";
      if (request.method === "GET" && path === "/v1/offers") {
        const parsePage = (name: string, fallback: number, max: number): number => {
          const raw = url.searchParams.get(name);
          if (raw === null) return fallback;
          if (!/^\d+$/.test(raw)) throw new HttpError(400, `${name} must be a non-negative integer`);
          const value = Number(raw);
          if (!Number.isSafeInteger(value) || value > max) throw new HttpError(400, `${name} is outside the allowed range`);
          return value;
        };
        const programId = url.searchParams.get("programId") ?? undefined;
        if (programId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(programId)) {
          throw new HttpError(400, "programId must be a UUID");
        }
        const limit = parsePage("limit", 20, 50);
        const offset = parsePage("offset", 0, 10_000);
        const viewerAccountId = await optionalAuthenticatedAccount(options, request);
        const offers = await options.service.listActiveOffers({
          ...(programId ? { programId } : {}),
          ...(viewerAccountId ? { viewerAccountId } : {}),
          limit,
          offset,
        });
        return json(200, { data: { offers } });
      }
      if (request.method === "GET" && path === "/v1/me/offers") {
        const authHeader = request.headers.get("authorization");
        if (!authHeader || !/^Bearer\s+\S+$/i.test(authHeader)) throw new HttpError(401, "Bearer authentication is required");
        let identity: VerifiedMarketplaceIdentity;
        try { identity = await options.authenticator.verifyAuthorizationHeader(authHeader); }
        catch { throw new HttpError(401, "Authentication failed"); }
        if (!identity || !identity.authProvider || !identity.subjectId || !identity.handle || !identity.displayName) {
          throw new HttpError(401, "Authentication did not provide a verified account identity");
        }
        const parsePage = (name: string, fallback: number, max: number): number => {
          const raw = url.searchParams.get(name);
          if (raw === null) return fallback;
          if (!/^\d+$/.test(raw)) throw new HttpError(400, `${name} must be a non-negative integer`);
          const value = Number(raw);
          if (!Number.isSafeInteger(value) || value > max) throw new HttpError(400, `${name} is outside the allowed range`);
          return value;
        };
        const limit = parsePage("limit", 20, 50);
        const offset = parsePage("offset", 0, 10_000);
        const accountId = await provisionAuthenticatedAccount(options, identity, request);
        const offers = await options.service.listMyOffers({ accountId, limit, offset });
        return json(200, { data: { offers } });
      }
      if (request.method === "GET" && path === "/v1/me/exchanges") {
        const authHeader = request.headers.get("authorization");
        if (!authHeader || !/^Bearer\s+\S+$/i.test(authHeader)) throw new HttpError(401, "Bearer authentication is required");
        let identity: VerifiedMarketplaceIdentity;
        try { identity = await options.authenticator.verifyAuthorizationHeader(authHeader); }
        catch { throw new HttpError(401, "Authentication failed"); }
        if (!identity || !identity.authProvider || !identity.subjectId || !identity.handle || !identity.displayName) {
          throw new HttpError(401, "Authentication did not provide a verified account identity");
        }
        const parsePage = (name: string, fallback: number, max: number): number => {
          const raw = url.searchParams.get(name);
          if (raw === null) return fallback;
          if (!/^\d+$/.test(raw)) throw new HttpError(400, `${name} must be a non-negative integer`);
          const value = Number(raw);
          if (!Number.isSafeInteger(value) || value > max) throw new HttpError(400, `${name} is outside the allowed range`);
          return value;
        };
        // Validate every client-controlled query parameter before provisioning an account.
        const limit = parsePage("limit", 20, 50);
        const offset = parsePage("offset", 0, 10_000);
        const accountId = await provisionAuthenticatedAccount(options, identity, request);
        const exchanges = await options.service.listMyExchanges({ accountId, limit, offset });
        return json(200, { data: { exchanges } });
      }
      const referralRoute = path.match(/^\/v1\/me\/exchanges\/([0-9a-f-]{36})\/referral$/i);
      if (request.method === "GET" && referralRoute) {
        const authHeader = request.headers.get("authorization");
        if (!authHeader || !/^Bearer\s+\S+$/i.test(authHeader)) throw new HttpError(401, "Bearer authentication is required");
        let identity: VerifiedMarketplaceIdentity;
        try { identity = await options.authenticator.verifyAuthorizationHeader(authHeader); }
        catch { throw new HttpError(401, "Authentication failed"); }
        if (!identity || !identity.authProvider || !identity.subjectId || !identity.handle || !identity.displayName) {
          throw new HttpError(401, "Authentication did not provide a verified account identity");
        }
        if (!options.decryptReferral) throw new HttpError(503, "Referral decryption is not configured");
        const accountId = await provisionAuthenticatedAccount(options, identity, request);
        const encrypted = await options.service.getReferralForExchange({
          accountId, exchangeId: referralRoute[1]!,
        });
        if (!encrypted) throw new HttpError(404, "Referral is not available for this exchange");
        try {
          const decrypted = await options.decryptReferral(encrypted);
          return json(200, { data: decrypted });
        } catch {
          throw new HttpError(503, "Referral is temporarily unavailable");
        }
      }

      if (request.method === "POST" && path === "/v1/me/provider-proposals") {
        if (!options.providerCatalog) throw new HttpError(503, "Provider catalog is unavailable");
        const authHeader = request.headers.get("authorization");
        if (!authHeader || !/^Bearer\s+\S+$/i.test(authHeader)) throw new HttpError(401, "Bearer authentication is required");
        let identity: VerifiedMarketplaceIdentity;
        try { identity = await options.authenticator.verifyAuthorizationHeader(authHeader); }
        catch { throw new HttpError(401, "Authentication failed"); }
        if (!identity || !identity.authProvider || !identity.subjectId || !identity.handle || !identity.displayName) {
          throw new HttpError(401, "Authentication did not provide a verified account identity");
        }
        const proposalIdempotencyKey = idempotencyKey(request);
        const body = await readJson(request, maxBodyBytes);
        assertOnlyKeys(body, ["providerName", "providerCategory", "officialWebsite", "programName", "countryMarkets",
          "companyDescription", "referralMechanics", "eligibilityAndConditions", "termsUrl", "evidenceUrls", "submitterNote"]);
        if (!Array.isArray(body.countryMarkets) || body.countryMarkets.length < 1 || body.countryMarkets.length > 20) {
          throw new HttpError(400, "countryMarkets must contain between 1 and 20 market variants");
        }
        const countryMarkets = body.countryMarkets.map(item => {
          const market = objectBody(item);
          assertOnlyKeys(market, ["countryCode", "locale", "currency", "rewardType", "rewardValue", "rewardDescription"]);
          return {
            countryCode: requireString(market, "countryCode", 2),
            locale: requireString(market, "locale", 20),
            currency: requireString(market, "currency", 3),
            rewardType: requireString(market, "rewardType", 60),
            rewardValue: optionalString(market, "rewardValue", 160) ?? "",
            rewardDescription: requireString(market, "rewardDescription", 1000),
          };
        });
        if (!Array.isArray(body.evidenceUrls) || body.evidenceUrls.length > 10 ||
            body.evidenceUrls.some(value => typeof value !== "string" || value.length > 2048)) {
          throw new HttpError(400, "evidenceUrls must be an array of at most 10 URLs");
        }
        const accountId = await provisionAuthenticatedAccount(options, identity, request);
        const proposalId = await options.providerCatalog.submitProposal({
          accountId,
          idempotencyKey: proposalIdempotencyKey,
          providerName: requireString(body, "providerName", 160),
          providerCategory: requireString(body, "providerCategory", 80),
          officialWebsite: requireString(body, "officialWebsite", 2048),
          programName: requireString(body, "programName", 160),
          countryMarkets,
          companyDescription: requireString(body, "companyDescription", 3000),
          referralMechanics: requireString(body, "referralMechanics", 4000),
          eligibilityAndConditions: requireString(body, "eligibilityAndConditions", 3000),
          termsUrl: optionalString(body, "termsUrl", 2048),
          evidenceUrls: body.evidenceUrls as string[],
          submitterNote: optionalString(body, "submitterNote", 2000),
        });
        return json(201, { data: { proposalId, status: "pending_review" } });
      }

      if (request.method === "POST" && path === "/v1/me/encrypt-referral") {
        const authHeader = request.headers.get("authorization");
        if (!authHeader || !/^Bearer\s+\S+$/i.test(authHeader)) throw new HttpError(401, "Bearer authentication is required");
        try { await options.authenticator.verifyAuthorizationHeader(authHeader); }
        catch { throw new HttpError(401, "Authentication failed"); }
        if (!options.encryptReferral) throw new HttpError(503, "Referral encryption is not configured");
        const body = await readJson(request, maxBodyBytes);
        assertOnlyKeys(body, ["referralUrl", "referralCode"]);
        const referralUrl = optionalString(body, "referralUrl", 4096);
        const referralCode = optionalString(body, "referralCode", 512);
        if (!referralUrl?.trim() && !referralCode?.trim()) throw new HttpError(400, "At least one referral secret is required");
        if (referralUrl !== undefined) {
          let parsed: URL;
          try { parsed = new URL(referralUrl); } catch { throw new HttpError(400, "referralUrl must be a valid HTTPS URL"); }
          if (parsed.protocol !== "https:" || parsed.username || parsed.password) throw new HttpError(400, "referralUrl must be a credential-free HTTPS URL");
        }
        try {
          const encrypted = await options.encryptReferral({
            ...(referralUrl !== undefined ? { referralUrl } : {}),
            ...(referralCode !== undefined ? { referralCode } : {}),
          });
          return json(200, { data: encrypted });
        } catch {
          throw new HttpError(503, "Referral encryption is temporarily unavailable");
        }
      }



      if (request.method === "GET" && path === "/v1/providers") {
        if (!options.providerCatalog) throw new HttpError(503, "Provider catalog is unavailable");
        return json(200, { data: { providers: await options.providerCatalog.listCatalog() } });
      }
      if (request.method === "GET" && path === "/v1/me/provider-proposals") {
        if (!options.providerCatalog) throw new HttpError(503, "Provider catalog is unavailable");
        const authHeader = request.headers.get("authorization");
        if (!authHeader || !/^Bearer\s+\S+$/i.test(authHeader)) throw new HttpError(401, "Bearer authentication is required");
        let identity: VerifiedMarketplaceIdentity;
        try { identity = await options.authenticator.verifyAuthorizationHeader(authHeader); }
        catch { throw new HttpError(401, "Authentication failed"); }
        if (!identity || !identity.authProvider || !identity.subjectId || !identity.handle || !identity.displayName) {
          throw new HttpError(401, "Authentication did not provide a verified account identity");
        }
        const accountId = await provisionAuthenticatedAccount(options, identity, request);
        return json(200, { data: { proposals: await options.providerCatalog.listMyProposals(accountId) } });
      }

      const adminProposalListRoute = request.method === "GET" && path === "/v1/admin/provider-proposals";
      const adminProposalDecisionRoute = request.method === "POST"
        ? path.match(/^\/v1\/admin\/provider-proposals\/([0-9a-f-]{36})\/decision$/i)
        : null;
      if (adminProposalListRoute || adminProposalDecisionRoute) {
        if (!options.providerCatalog) throw new HttpError(503, "Provider catalog is unavailable");
        const authHeader = request.headers.get("authorization");
        if (!authHeader || !/^Bearer\s+\S+$/i.test(authHeader)) throw new HttpError(401, "Bearer authentication is required");
        let identity: VerifiedMarketplaceIdentity;
        try { identity = await options.authenticator.verifyAuthorizationHeader(authHeader); }
        catch { throw new HttpError(401, "Authentication failed"); }
        if (!identity || !identity.authProvider || !identity.subjectId || !identity.handle || !identity.displayName) {
          throw new HttpError(401, "Authentication did not provide a verified account identity");
        }
        const adminAccountId = await provisionAuthenticatedAccount(options, identity, request);
        if (!await options.service.isMarketplaceAdmin(adminAccountId)) throw new HttpError(403, "Administrator access is required");
        if (adminProposalListRoute) {
          return json(200, { data: { proposals: await options.providerCatalog.listAdminProposals() } });
        }
        const body = await readJson(request, maxBodyBytes);
        assertOnlyKeys(body, ["decision", "note", "mergeProviderId"]);
        const decision = requireString(body, "decision", 32);
        if (!["approve", "needs_changes", "reject"].includes(decision)) throw new HttpError(400, "decision is invalid");
        const note = optionalString(body, "note", 2000) ?? "";
        const mergeProviderId = optionalString(body, "mergeProviderId", 36);
        if (mergeProviderId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(mergeProviderId)) {
          throw new HttpError(400, "mergeProviderId must be a UUID");
        }
        const result = await options.providerCatalog.decideProposal({
          actorAccountId: adminAccountId, proposalId: adminProposalDecisionRoute![1]!,
          decision: decision as "approve" | "needs_changes" | "reject", note,
          ...(mergeProviderId ? { mergeProviderId } : {}),
        });
        return json(200, { data: result });
      }

      const adminAuditRoute = request.method === "GET" && path === "/v1/admin/abuse/audit";
      const adminHistoryRoute = request.method === "GET"
        ? path.match(/^\/v1\/admin\/abuse\/accounts\/([0-9a-f-]{36})\/history$/i)
        : null;
      const adminOverviewRoute = request.method === "GET" && path === "/v1/admin/abuse/overview";
      const adminAccountsRoute = request.method === "GET" && path === "/v1/admin/abuse/accounts";
      const adminConfigRoute = request.method === "PATCH" && path === "/v1/admin/abuse/config";
      const adminReviewRoute = request.method === "PATCH"
        ? path.match(/^\/v1\/admin\/abuse\/accounts\/([0-9a-f-]{36})\/review$/i)
        : null;
      if (adminOverviewRoute || adminAccountsRoute || adminConfigRoute || adminReviewRoute || adminAuditRoute || adminHistoryRoute) {
        const authHeader = request.headers.get("authorization");
        if (!authHeader || !/^Bearer\s+\S+$/i.test(authHeader)) {
          throw new HttpError(401, "Bearer authentication is required");
        }
        let identity: VerifiedMarketplaceIdentity;
        try { identity = await options.authenticator.verifyAuthorizationHeader(authHeader); }
        catch { throw new HttpError(401, "Authentication failed"); }
        if (!identity || !identity.authProvider || !identity.subjectId || !identity.handle || !identity.displayName) {
          throw new HttpError(401, "Authentication did not provide a verified account identity");
        }
        const adminAccountId = await provisionAuthenticatedAccount(options, identity, request);
        if (!await options.service.isMarketplaceAdmin(adminAccountId)) {
          throw new HttpError(403, "Administrator access is required");
        }
        if (adminOverviewRoute) {
          return json(200, { data: await options.service.getAbuseAdminOverview() });
        }
        if (adminAuditRoute) {
          return json(200, { data: { entries: await options.service.listAbuseAdminAuditLog() } });
        }
        if (adminHistoryRoute) {
          return json(200, { data: { history: await options.service.listAbuseRiskHistory(adminHistoryRoute[1]!) } });
        }
        if (adminAccountsRoute) {
          const riskLevel = url.searchParams.get("riskLevel") ?? undefined;
          const reviewStatus = url.searchParams.get("reviewStatus") ?? undefined;
          if (riskLevel && !["low", "review", "step_up", "elevated"].includes(riskLevel)) {
            throw new HttpError(400, "riskLevel is invalid");
          }
          if (reviewStatus && !["unreviewed", "reviewed", "false_positive", "escalated"].includes(reviewStatus)) {
            throw new HttpError(400, "reviewStatus is invalid");
          }
          const accounts = await options.service.listAbuseRiskAccounts({
            ...(riskLevel ? { riskLevel: riskLevel as "low" | "review" | "step_up" | "elevated" } : {}),
            ...(reviewStatus ? { reviewStatus: reviewStatus as "unreviewed" | "reviewed" | "false_positive" | "escalated" } : {}),
          });
          return json(200, { data: { accounts } });
        }
        if (adminConfigRoute) {
          const body = await readJson(request, maxBodyBytes);
          const keys = [
            "review_accounts_1h", "step_up_accounts_1h",
            "review_accounts_24h", "step_up_accounts_24h",
            "review_accounts_7d", "step_up_accounts_7d",
          ] as const;
          assertOnlyKeys(body, keys);
          if (keys.some(key => !Number.isInteger(body[key]) || Number(body[key]) < 2 || Number(body[key]) > 1000)) {
            throw new HttpError(400, "Every threshold must be an integer between 2 and 1000");
          }
          const config = Object.fromEntries(keys.map(key => [key, Number(body[key])])) as unknown as IpRiskThresholds;
          if (config.step_up_accounts_1h <= config.review_accounts_1h ||
              config.step_up_accounts_24h <= config.review_accounts_24h ||
              config.step_up_accounts_7d <= config.review_accounts_7d) {
            throw new HttpError(400, "Each step-up threshold must be higher than its review threshold");
          }
          const updated = await options.service.updateAbuseRiskConfig({ actorAccountId: adminAccountId, config });
          return json(200, { data: { config: updated } });
        }
        if (adminReviewRoute) {
          const body = await readJson(request, maxBodyBytes);
          assertOnlyKeys(body, ["reviewStatus", "note"]);
          const reviewStatus = requireString(body, "reviewStatus", 32);
          if (!["unreviewed", "reviewed", "false_positive", "escalated"].includes(reviewStatus)) {
            throw new HttpError(400, "reviewStatus is invalid");
          }
          const note = body.note === undefined || body.note === null ? null : editableString(body, "note", 1000);
          await options.service.reviewAbuseAccount({
            actorAccountId: adminAccountId,
            targetAccountId: adminReviewRoute[1]!,
            reviewStatus: reviewStatus as "unreviewed" | "reviewed" | "false_positive" | "escalated",
            note,
          });
          return json(200, { data: { accountId: adminReviewRoute[1], reviewStatus } });
        }
      }

      const isOfferPatch = request.method === "PATCH" && /^\/v1\/offers\/[0-9a-f-]{36}$/i.test(path);
      if (request.method !== "POST" && !isOfferPatch) return json(405, { error: "Method not allowed" });
      const authHeader = request.headers.get("authorization");
      if (!authHeader || !/^Bearer\s+\S+$/i.test(authHeader)) throw new HttpError(401, "Bearer authentication is required");

      let identity: VerifiedMarketplaceIdentity;
      try {
        identity = await options.authenticator.verifyAuthorizationHeader(authHeader);
      } catch {
        throw new HttpError(401, "Authentication failed");
      }
      if (!identity || !identity.authProvider || !identity.subjectId || !identity.handle || !identity.displayName) {
        throw new HttpError(401, "Authentication did not provide a verified account identity");
      }

      const key = idempotencyKey(request);
      const body = await readJson(request, maxBodyBytes);
      const match = path.match(/^\/v1\/(offers|exchanges)(?:\/([0-9a-f-]{36}))?(?:\/(publish|pause|close|exchanges|accept|start|confirm-completion|cancel|dispute))?$/i);
      if (path !== "/v1/offers" && !match) throw new HttpError(404, "Route not found");
      if (isOfferPatch && match?.[1] === "offers" && match?.[2] && !match?.[3]) {
        assertOnlyKeys(body, ["title", "description", "rewardSummary"]);
        if (Object.keys(body).length === 0) throw new HttpError(400, "At least one editable field is required");
      } else if (path === "/v1/offers") {
        assertOnlyKeys(body, ["programId", "marketVariantId", "title", "description", "rewardSummary", "referralUrlCiphertext", "referralCodeCiphertext", "encryptionKeyRef"]);
      } else if (match?.[2] && match?.[3]) {
        assertOnlyKeys(body, []);
      } else {
        throw new HttpError(404, "Route not found");
      }

      const accountId = await provisionAuthenticatedAccount(options, identity, request);

      if (isOfferPatch && match?.[1] === "offers" && match?.[2] && !match?.[3]) {
        const update: { actorAccountId: string; idempotencyKey: string; entityId: string; title?: string; description?: string; rewardSummary?: string } = {
          actorAccountId: accountId, idempotencyKey: key, entityId: match[2],
        };
        if (body.title !== undefined) update.title = editableString(body, "title", 120, 3);
        if (body.description !== undefined) update.description = editableString(body, "description", 4000);
        if (body.rewardSummary !== undefined) update.rewardSummary = editableString(body, "rewardSummary", 500);
        const offerId = await options.service.updateOffer(update);
        return json(200, { data: { offerId } });
      }

      if (path === "/v1/offers") {
        const ciphertextUrl = decodeCiphertext(body.referralUrlCiphertext, "referralUrlCiphertext");
        const ciphertextCode = decodeCiphertext(body.referralCodeCiphertext, "referralCodeCiphertext");
        const offerId = await options.service.createOffer({
          actorAccountId: accountId,
          idempotencyKey: key,
          programId: requireString(body, "programId", 36),
          marketVariantId: requireString(body, "marketVariantId", 36),
          title: requireString(body, "title", 120),
          description: optionalString(body, "description", 4000),
          rewardSummary: optionalString(body, "rewardSummary", 500),
          referralUrlCiphertext: ciphertextUrl,
          referralCodeCiphertext: ciphertextCode,
          encryptionKeyRef: optionalString(body, "encryptionKeyRef", 500),
        });
        return json(201, { data: { offerId } });
      }

      if (!match) throw new HttpError(404, "Route not found");
      const [, resource, entityId, action] = match;
      if (!entityId || !action) throw new HttpError(404, "Route not found");
      if (resource === "offers" && action === "publish") {
        const offerId = await options.service.publishOffer({ actorAccountId: accountId, idempotencyKey: key, entityId });
        return json(200, { data: { offerId } });
      }
      if (resource === "offers" && (action === "pause" || action === "close")) {
        const offerId = action === "pause"
          ? await options.service.pauseOffer({ actorAccountId: accountId, idempotencyKey: key, entityId })
          : await options.service.closeOffer({ actorAccountId: accountId, idempotencyKey: key, entityId });
        return json(200, { data: { offerId } });
      }
      if (resource === "offers" && action === "exchanges") {
        const exchangeId = await options.service.requestExchange({ actorAccountId: accountId, idempotencyKey: key, entityId });
        return json(201, { data: { exchangeId } });
      }
      if (resource === "exchanges") {
        const command = {
          actorAccountId: accountId,
          idempotencyKey: key,
          entityId,
        };
        const handlers = {
          accept: options.service.acceptExchange,
          start: options.service.startExchange,
          "confirm-completion": options.service.confirmExchangeCompletion,
          cancel: options.service.cancelExchange,
          dispute: options.service.disputeExchange,
        } as const;
        const handler = action && action in handlers ? handlers[action as keyof typeof handlers] : undefined;
        if (!handler) throw new HttpError(404, "Route not found");
        const exchangeId = await handler.call(options.service, command);
        return json(200, { data: { exchangeId } });
      }
      throw new HttpError(404, "Route not found");
    } catch (error) {
      if (!(error instanceof HttpError)) {
        const dbError = error && typeof error === "object"
          ? error as { name?: unknown; code?: unknown; constraint?: unknown; table?: unknown; column?: unknown }
          : {};
        // Log only structured PostgreSQL diagnostics. Never log request bodies,
        // credentials, SQL text, referral secrets, or raw database messages.
        console.error("marketplace_api_unhandled_error", {
          method: request.method,
          path: new URL(request.url).pathname,
          errorName: typeof dbError.name === "string" ? dbError.name : "Error",
          postgresCode: typeof dbError.code === "string" ? dbError.code : undefined,
          constraint: typeof dbError.constraint === "string" ? dbError.constraint : undefined,
          table: typeof dbError.table === "string" ? dbError.table : undefined,
          column: typeof dbError.column === "string" ? dbError.column : undefined,
        });
      }
      return errorResponse(error);
    }
  };
}
