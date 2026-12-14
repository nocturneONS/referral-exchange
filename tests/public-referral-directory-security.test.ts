import { describe, expect, it, vi } from "vitest";
import { handlePublicReferralDirectory } from "../packages/simulation-engine/src/public-referral-directory-api.js";

const accountId = "11111111-1111-4111-8111-111111111111";
const providerId = "22222222-2222-4222-8222-222222222222";
const variantId = "33333333-3333-4333-8333-333333333333";

function setup() {
  const db = { query: vi.fn(async (_sql: string, _values?: unknown[]) => ({ rows: [{ count: "0" }] })) };
  const marketplace = {
    provisionAccount: vi.fn().mockResolvedValue(accountId),
    isMarketplaceAdmin: vi.fn().mockResolvedValue(false),
  };
  const deps = {
    db,
    marketplace,
    authenticator: { verifyAuthorizationHeader: vi.fn().mockResolvedValue({
      authProvider: "test", subjectId: "verified-subject", handle: "tester", displayName: "Tester",
    }) },
    encryptReferral: vi.fn().mockResolvedValue({
      referralUrlCiphertext: "ZW5jcnlwdGVk",
      encryptionKeyRef: "test-key:v1",
    }),
    decryptReferral: vi.fn().mockResolvedValue({}),
  };
  return { deps, db };
}

function post(body: string, headers: Record<string, string> = {}) {
  return new Request("https://example.test/v1/directory/referrals", {
    method: "POST",
    headers: { authorization: "Bearer valid-token", "content-type": "application/json", ...headers },
    body,
  });
}

const valid = {
  providerId, marketVariantId: variantId, title: "Test referral",
  category: "SaaS", description: "A test", referralUrl: "https://example.test/ref",
};

describe("public directory input security", () => {
  it("rejects unknown object properties instead of silently accepting mass assignment", async () => {
    const { deps, db } = setup();
    const response = await handlePublicReferralDirectory(post(JSON.stringify({ ...valid, ownerAccountId: accountId })), deps as Parameters<typeof handlePublicReferralDirectory>[1]);
    expect(response?.status).toBe(400);
    expect(db.query).not.toHaveBeenCalled();
  });

  it("rejects control characters in text fields", async () => {
    const { deps, db } = setup();
    const response = await handlePublicReferralDirectory(post(JSON.stringify({ ...valid, title: "safe\u0000<script>" })), deps as Parameters<typeof handlePublicReferralDirectory>[1]);
    expect(response?.status).toBe(400);
    expect(db.query).not.toHaveBeenCalled();
  });

  it("enforces the body byte limit while streaming, even without Content-Length", async () => {
    const { deps, db } = setup();
    const payload = new Uint8Array(16_385).fill(0x20);
    const request = new Request("https://example.test/v1/directory/referrals", {
      method: "POST",
      headers: { authorization: "Bearer valid-token", "content-type": "application/json" },
      body: new ReadableStream({ start(controller) { controller.enqueue(payload); controller.close(); } }),
      // Node's Request implementation requires duplex for stream bodies.
      duplex: "half",
    } as RequestInit);
    const response = await handlePublicReferralDirectory(request, deps as Parameters<typeof handlePublicReferralDirectory>[1]);
    expect(response?.status).toBe(413);
    expect(db.query).not.toHaveBeenCalled();
  });

  it("keeps SQL-looking text as a bound search parameter, not executable SQL", async () => {
    const { deps, db } = setup();
    db.query.mockResolvedValueOnce({ rows: [] });
    const injection = "' OR 1=1; DROP TABLE public_referrals; --";
    const response = await handlePublicReferralDirectory(
      new Request("https://example.test/v1/directory/referrals?q=" + encodeURIComponent(injection)),
      deps as Parameters<typeof handlePublicReferralDirectory>[1],
    );
    expect(response?.status).toBe(200);
    const [sql, values] = db.query.mock.calls[0]!;
    expect(sql).not.toContain(injection);
    expect(values?.[0]).toBe(injection);
  });

  it("scopes private referral management updates to the verified owner account", async () => {
    const { deps, db } = setup();
    db.query.mockResolvedValueOnce({ rows: [] });
    const response = await handlePublicReferralDirectory(new Request(
      `https://example.test/v1/directory/me/referrals/${providerId}`,
      {
        method: "PATCH",
        headers: { authorization: "Bearer valid-token", "content-type": "application/json" },
        body: JSON.stringify({ status: "paused" }),
      },
    ), deps as Parameters<typeof handlePublicReferralDirectory>[1]);
    expect(response?.status).toBe(404);
    const [sql, values] = db.query.mock.calls[0]!;
    expect(sql).toContain("owner_account_id=$2");
    expect(values).toEqual([providerId, accountId, "paused"]);
  });

  it("denies directory moderation and report access to non-admin identities before querying protected records", async () => {
    const { deps, db } = setup();
    const paths = [
      ["GET", "https://example.test/v1/admin/directory/referrals"],
      ["GET", "https://example.test/v1/admin/directory/reports"],
      ["PATCH", "https://example.test/v1/admin/directory/reports/44444444-4444-4444-8444-444444444444"],
      ["POST", "https://example.test/v1/admin/directory/referrals/44444444-4444-4444-8444-444444444444/decision"],
    ] as const;
    for (const [method, url] of paths) {
      const response = await handlePublicReferralDirectory(new Request(url, {
        method,
        headers: {
          authorization: "Bearer valid-token",
          ...(method !== "GET" ? { "content-type": "application/json" } : {}),
        },
        ...(method === "PATCH" ? { body: JSON.stringify({ status: "resolved" }) } : {}),
        ...(method === "POST" ? { body: JSON.stringify({ decision: "reject" }) } : {}),
      }), deps as Parameters<typeof handlePublicReferralDirectory>[1]);
      expect(response?.status).toBe(403);
    }
    expect(deps.marketplace.isMarketplaceAdmin).toHaveBeenCalledTimes(4);
    expect(db.query).not.toHaveBeenCalled();
  });

  it("does not return pending or rejected referral records through the public detail endpoint", async () => {
    const { deps, db } = setup();
    db.query.mockResolvedValueOnce({ rows: [] });
    const response = await handlePublicReferralDirectory(new Request(
      `https://example.test/v1/directory/referrals/${providerId}`,
    ), deps as Parameters<typeof handlePublicReferralDirectory>[1]);
    expect(response?.status).toBe(404);
    const [sql, values] = db.query.mock.calls[0]!;
    expect(sql).toContain("r.status='published'");
    expect(sql).toContain("p.status='active'");
    expect(sql).toContain("v.status='active'");
    expect(sql).toContain("account_referral_provider_memberships");
    expect(values).toEqual([providerId, null]);
    expect(deps.decryptReferral).not.toHaveBeenCalled();
  });

  it("applies My Referrals filtering to direct catalog detail requests", async () => {
    const { deps, db } = setup();
    db.query.mockResolvedValueOnce({ rows: [] });
    const response = await handlePublicReferralDirectory(new Request(
      `https://example.test/v1/directory/referrals/${providerId}`,
      { headers: { authorization: "Bearer valid-token" } },
    ), deps as Parameters<typeof handlePublicReferralDirectory>[1]);
    expect(response?.status).toBe(404);
    const [sql, values] = db.query.mock.calls[0]!;
    expect(sql).toContain("account_referral_provider_memberships");
    expect(values).toEqual([providerId, accountId]);
    expect(deps.decryptReferral).not.toHaveBeenCalled();
  });

  it("applies the My Referrals provider exclusion in SQL for anonymous and authenticated directory discovery", async () => {
    const { deps, db } = setup();
    db.query.mockResolvedValueOnce({ rows: [] });
    const anonymous = await handlePublicReferralDirectory(new Request(
      "https://example.test/v1/directory/referrals?limit=12&offset=4",
    ), deps as Parameters<typeof handlePublicReferralDirectory>[1]);
    expect(anonymous?.status).toBe(200);
    const [anonymousSql, anonymousValues] = db.query.mock.calls[0]!;
    expect(anonymousSql).toContain("account_referral_provider_memberships");
    expect(anonymousValues).toEqual(["", "", "", "", null, 12, 4]);
    expect(deps.authenticator.verifyAuthorizationHeader).not.toHaveBeenCalled();

    db.query.mockClear();
    db.query.mockResolvedValueOnce({ rows: [] });
    const authenticated = await handlePublicReferralDirectory(new Request(
      "https://example.test/v1/directory/referrals",
      { headers: { authorization: "Bearer valid-token" } },
    ), deps as Parameters<typeof handlePublicReferralDirectory>[1]);
    expect(authenticated?.status).toBe(200);
    expect(deps.authenticator.verifyAuthorizationHeader).toHaveBeenCalledWith("Bearer valid-token");
    expect(deps.marketplace.provisionAccount).toHaveBeenCalled();
    const [authenticatedSql, authenticatedValues] = db.query.mock.calls[0]!;
    expect(authenticatedSql).toContain("account_referral_provider_memberships");
    expect(authenticatedValues).toEqual(["", "", "", "", accountId, 20, 0]);
  });

  it("does not fall back to anonymous discovery when an optional bearer token is invalid", async () => {
    const { deps, db } = setup();
    deps.authenticator.verifyAuthorizationHeader.mockRejectedValueOnce(new Error("invalid token"));
    const response = await handlePublicReferralDirectory(new Request(
      "https://example.test/v1/directory/referrals",
      { headers: { authorization: "Bearer invalid-token" } },
    ), deps as Parameters<typeof handlePublicReferralDirectory>[1]);
    expect(response?.status).toBe(401);
    expect(db.query).not.toHaveBeenCalled();
  });
});
