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
});
