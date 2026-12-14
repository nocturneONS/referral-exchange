import { describe, expect, it, vi } from "vitest";
import { handlePublicReferralDirectory } from "../packages/simulation-engine/src/public-referral-directory-api.js";

const accountId = "11111111-1111-4111-8111-111111111111";
const referralId = "22222222-2222-4222-8222-222222222222";
const reportId = "33333333-3333-4333-8333-333333333333";

function setup(options: { admin?: boolean; query?: ReturnType<typeof vi.fn> } = {}) {
  const query = options.query ?? vi.fn().mockResolvedValue({ rows: [] });
  const deps = {
    db: { query },
    authenticator: {
      verifyAuthorizationHeader: vi.fn().mockResolvedValue({
        authProvider: "test", subjectId: "test-subject", handle: "test-user", displayName: "Test User",
      }),
    },
    marketplace: {
      provisionAccount: vi.fn().mockResolvedValue(accountId),
      isMarketplaceAdmin: vi.fn().mockResolvedValue(Boolean(options.admin)),
    },
    encryptReferral: vi.fn(),
    decryptReferral: vi.fn().mockResolvedValue({}),
  };
  return {
    deps: deps as unknown as Parameters<typeof handlePublicReferralDirectory>[1],
    query,
    marketplace: deps.marketplace,
  };
}

function adminRequest(path: string, method = "GET", body?: unknown) {
  return new Request("https://marketplace.test" + path, {
    method,
    headers: {
      authorization: "Bearer test-token",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

describe("directory moderation and report administration", () => {
  it("denies the referral moderation queue to an authenticated non-admin without querying it", async () => {
    const { deps, query, marketplace } = setup();
    const response = await handlePublicReferralDirectory(
      adminRequest("/v1/admin/directory/referrals"), deps,
    );
    expect(response?.status).toBe(403);
    expect(marketplace.isMarketplaceAdmin).toHaveBeenCalledWith(accountId);
    expect(query).not.toHaveBeenCalled();
  });

  it("lists only pending referrals for an administrator", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ referralId, title: "Synthetic referral", status: "pending_review" }] });
    const { deps } = setup({ admin: true, query });
    const response = await handlePublicReferralDirectory(
      adminRequest("/v1/admin/directory/referrals"), deps,
    );
    expect(response?.status).toBe(200);
    expect(await response!.json()).toMatchObject({
      data: { referrals: [{ referralId, status: "pending_review" }] },
    });
    expect(query.mock.calls[0]![0]).toContain("WHERE r.status='pending_review'");
  });

  it.each([
    ["publish", "published"],
    ["reject", "rejected"],
  ] as const)("lets an administrator %s a pending referral and synchronizes its canonical state", async (decision, expectedStatus) => {
    const query = vi.fn().mockResolvedValue({
      rows: [{ referralId, status: expectedStatus }],
    });
    const { deps } = setup({ admin: true, query });
    const response = await handlePublicReferralDirectory(
      adminRequest(`/v1/admin/directory/referrals/${referralId}/decision`, "POST", {
        decision, note: "Synthetic moderation decision",
      }), deps,
    );
    expect(response?.status).toBe(200);
    expect(await response!.json()).toMatchObject({
      data: { referral: { referralId, status: expectedStatus } },
    });
    const [sql, values] = query.mock.calls[0]!;
    expect(sql).toContain("UPDATE public_referrals");
    expect(sql).toContain("UPDATE referral_entries");
    expect(values).toEqual([referralId, expectedStatus, "Synthetic moderation decision", accountId]);
  });

  it("denies report queue access and report decisions to non-admins", async () => {
    const { deps, query } = setup();
    const list = await handlePublicReferralDirectory(
      adminRequest("/v1/admin/directory/reports"), deps,
    );
    const decision = await handlePublicReferralDirectory(
      adminRequest(`/v1/admin/directory/reports/${reportId}`, "PATCH", { status: "resolved" }), deps,
    );
    expect(list?.status).toBe(403);
    expect(decision?.status).toBe(403);
    expect(query).not.toHaveBeenCalled();
  });

  it("lists open reports and lets an administrator resolve or dismiss them", async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ reportId, referralId, reason: "broken_link", status: "open" }] })
      .mockResolvedValueOnce({ rows: [{ reportId, status: "resolved" }] })
      .mockResolvedValueOnce({ rows: [{ reportId, status: "dismissed" }] });
    const { deps } = setup({ admin: true, query });
    const list = await handlePublicReferralDirectory(
      adminRequest("/v1/admin/directory/reports"), deps,
    );
    expect(list?.status).toBe(200);
    expect(await list!.json()).toMatchObject({
      data: { reports: [{ reportId, status: "open" }] },
    });
    expect(query.mock.calls[0]![0]).toContain("WHERE rp.status='open'");

    const resolved = await handlePublicReferralDirectory(
      adminRequest(`/v1/admin/directory/reports/${reportId}`, "PATCH", { status: "resolved" }), deps,
    );
    expect(resolved?.status).toBe(200);
    expect(await resolved!.json()).toMatchObject({ data: { report: { status: "resolved" } } });

    const dismissed = await handlePublicReferralDirectory(
      adminRequest(`/v1/admin/directory/reports/${reportId}`, "PATCH", { status: "dismissed" }), deps,
    );
    expect(dismissed?.status).toBe(200);
    expect(await dismissed!.json()).toMatchObject({ data: { report: { status: "dismissed" } } });
    expect(query.mock.calls[1]![1]).toEqual([reportId, "resolved"]);
    expect(query.mock.calls[2]![1]).toEqual([reportId, "dismissed"]);
  });

  it("rejects unsupported moderation decisions and report states before database writes", async () => {
    const { deps, query } = setup({ admin: true });
    const badReferralDecision = await handlePublicReferralDirectory(
      adminRequest(`/v1/admin/directory/referrals/${referralId}/decision`, "POST", { decision: "approve" }), deps,
    );
    const badReportDecision = await handlePublicReferralDirectory(
      adminRequest(`/v1/admin/directory/reports/${reportId}`, "PATCH", { status: "deleted" }), deps,
    );
    expect(badReferralDecision?.status).toBe(400);
    expect(badReportDecision?.status).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });
});
