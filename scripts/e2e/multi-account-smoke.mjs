#!/usr/bin/env node
/**
 * Read-only multi-account E2E smoke runner.
 *
 * Uses short-lived, independently issued Neon Auth JWTs. It deliberately does not
 * create, update or delete marketplace data. Mutating lifecycle scenarios are added
 * only after bot identity provisioning and cleanup are wired to the isolated branch.
 */
import process from "node:process";

const API = process.env.REFERRAL_EXCHANGE_E2E_API
  || "https://referral-exchange-api-test.psz3ola4.workers.dev";
const ALLOWED_API = "https://referral-exchange-api-test.psz3ola4.workers.dev";

if (API !== ALLOWED_API) {
  throw new Error(`Refusing to run: API must be exactly ${ALLOWED_API}`);
}
const actors = {
  owner: process.env.E2E_BOT_OWNER_TOKEN,
  requester: process.env.E2E_BOT_REQUESTER_TOKEN,
  moderator: process.env.E2E_ADMIN_MODERATOR_TOKEN,
};
for (const [name, token] of Object.entries(actors)) {
  if (!token || token.length < 40) throw new Error(`Missing/invalid short-lived JWT for actor: ${name}`);
}
if (new Set(Object.values(actors)).size !== 3) {
  throw new Error("Each bot/admin must use a distinct JWT; shared identities are not accepted.");
}
function decodeJwtPayload(token) {
  const part = token.split(".")[1];
  if (!part) throw new Error("Actor token is not a JWT.");
  return JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
}
const claims = Object.entries(actors).map(([role, token]) => ({ role, ...decodeJwtPayload(token) }));
if (claims.some(claim => typeof claim.sub !== "string" || !claim.sub || typeof claim.iss !== "string")) {
  throw new Error("Every actor JWT must contain issuer and subject claims.");
}
if (new Set(claims.map(claim => claim.sub)).size !== 3) {
  throw new Error("Bot/admin JWTs resolve to fewer than three distinct Neon Auth subjects.");
}
if (new Set(claims.map(claim => claim.iss)).size !== 1) {
  throw new Error("Bot/admin JWTs must be issued by the same test Neon Auth instance.");
}
if (claims.some(claim => typeof claim.exp !== "number" || claim.exp <= Math.floor(Date.now() / 1000))) {
  throw new Error("One or more actor JWTs are expired.");
}

const results = [];
let failures = 0;
const runId = `e2e-readonly-${new Date().toISOString().replace(/[:.]/g, "-")}`;

async function request(actor, path, expectedStatus, label) {
  const token = actor ? actors[actor] : null;
  let response;
  try {
    response = await fetch(new URL(path, API), {
      method: "GET",
      headers: {
        accept: "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        "cache-control": "no-store",
        "x-e2e-run-id": runId,
      },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    record(label, false, `network error: ${error.message}`);
    return null;
  }
  let body = null;
  try { body = await response.json(); } catch {}
  const ok = response.status === expectedStatus;
  record(label, ok, `expected HTTP ${expectedStatus}, received ${response.status}`);
  return { response, body };
}

function record(name, ok, detail) {
  results.push({ name, status: ok ? "passed" : "failed", detail });
  if (!ok) failures++;
}

function listFrom(body, key) {
  const value = body?.data?.[key];
  return Array.isArray(value) ? value : [];
}
function ids(items, key) {
  return new Set(items.map(item => item?.[key]).filter(v => typeof v === "string"));
}
function assertDisjoint(label, left, right) {
  const overlap = [...left].filter(id => right.has(id));
  record(label, overlap.length === 0, overlap.length ? `private records leaked across actors: ${overlap.length}` : "no shared private record IDs");
}
function containsSecret(value) {
  if (!value || typeof value !== "object") return false;
  if (Array.isArray(value)) return value.some(containsSecret);
  return Object.entries(value).some(([key, child]) =>
    /ciphertext|encryptionkeyref/i.test(key) || containsSecret(child));
}

const ownerExchanges = await request("owner", "/v1/me/exchanges", 200, "owner can read My Exchanges");
const requesterExchanges = await request("requester", "/v1/me/exchanges", 200, "requester can read My Exchanges");
const ownerRefs = await request("owner", "/v1/directory/me/referrals", 200, "owner can read My Referrals");
const requesterRefs = await request("requester", "/v1/directory/me/referrals", 200, "requester can read My Referrals");
const ownerOffers = await request("owner", "/v1/me/offers", 200, "owner can read own offers");
const requesterOffers = await request("requester", "/v1/me/offers", 200, "requester can read own offers");

if (ownerExchanges && requesterExchanges) {
  assertDisjoint("My Exchanges are isolated between users",
    ids(listFrom(ownerExchanges.body, "exchanges"), "exchangeId"),
    ids(listFrom(requesterExchanges.body, "exchanges"), "exchangeId"));
}
if (ownerRefs && requesterRefs) {
  assertDisjoint("My Referrals are isolated between users",
    ids(listFrom(ownerRefs.body, "referrals"), "referralId"),
    ids(listFrom(requesterRefs.body, "referrals"), "referralId"));
}
if (ownerOffers && requesterOffers) {
  assertDisjoint("My Offers are isolated between users",
    ids(listFrom(ownerOffers.body, "offers"), "offerId"),
    ids(listFrom(requesterOffers.body, "offers"), "offerId"));
}

const publicSearch = await request(null,
  "/v1/directory/referrals?q=" + encodeURIComponent("synthetic referral"),
  200, "public directory search works without login");
if (publicSearch) {
  record("public directory does not expose ciphertext or encryption-key metadata",
    !containsSecret(publicSearch.body), "public response checked recursively");
}
const hostileSearch = await request(null,
  "/v1/directory/referrals?q=" + encodeURIComponent("' OR 1=1; --"),
  200, "SQL-looking search input is treated as ordinary data");
const ownerAdminQueue = await request("owner", "/v1/admin/directory/referrals", 403,
  "ordinary user cannot read admin moderation queue");
const requesterAdminReports = await request("requester", "/v1/admin/directory/reports", 403,
  "ordinary user cannot read admin reports");
const adminQueue = await request("moderator", "/v1/admin/directory/referrals", 200,
  "moderator can read referral moderation queue");
const adminReports = await request("moderator", "/v1/admin/directory/reports", 200,
  "moderator can read report queue");

const report = {
  runId,
  environment: "private-e2e",
  api: API,
  mode: "read-only-multi-identity-smoke",
  generatedAt: new Date().toISOString(),
  summary: { total: results.length, passed: results.length - failures, failed: failures },
  results,
  limitations: [
    "No accounts are created by this runner; JWTs must belong to three separately provisioned test identities.",
    "This initial runner is read-only. Referral creation, moderation decisions, exchange lifecycle, reports and provider proposal mutations require run-scoped fixture creation and verified cleanup.",
    "A distinct formal user appeal workflow is not confirmed by the current API audit."
  ],
};
console.log(JSON.stringify(report, null, 2));
if (failures) process.exitCode = 1;
