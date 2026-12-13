import { describe, expect, it, vi } from "vitest";
import { handlePublicReferralDirectory } from "../packages/simulation-engine/src/public-referral-directory-api.js";

const accountId = "11111111-1111-4111-8111-111111111111";
const providerId = "22222222-2222-4222-8222-222222222222";
const variantId = "33333333-3333-4333-8333-333333333333";

function setup(query = vi.fn().mockResolvedValue({ rows: [] })) {
  const db = { query };
  const authenticator = {
    verifyAuthorizationHeader: vi.fn().mockResolvedValue({
      authProvider: "test", subjectId: "subject-1", handle: "member", displayName: "Member",
    }),
  };
  const marketplace = {
    provisionAccount: vi.fn().mockResolvedValue(accountId),
    isMarketplaceAdmin: vi.fn().mockResolvedValue(false),
  };
  const deps = {
    db, authenticator, marketplace,
    encryptReferral: vi.fn().mockResolvedValue({
      referralUrlCiphertext: Buffer.from("encrypted-url").toString("base64"),
      encryptionKeyRef: "test-key",
    }),
    decryptReferral: vi.fn().mockResolvedValue({}),
  };
  return { deps, db, authenticator, marketplace };
}

function post(body: unknown): Request {
  return new Request("https://marketplace.test/v1/directory/referrals", {
    method: "POST",
    headers: {
      authorization: "Bearer valid-test-token",
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

describe("public referral directory input security", () => {
  it("enforces the body limit while streaming instead of buffering an unbounded request", async () => {
    const { deps, db } = setup();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(16_385).fill(65));
        controller.close();
      },
    });
    const request = new Request("https://marketplace.test/v1/directory/referrals", {
      method: "POST",
      headers: { authorization: "Bearer valid-test-token", "content-type": "application/json" },
      body,
      duplex: "half",
    } as RequestInit);
    const response = await handlePublicReferralDirectory(request, deps);
    expect(response?.status).toBe(413);
    expect(db.query).not.toHaveBeenCalled();
  });

  it("rejects unsupported fields rather than silently accepting mass-assignment payloads", async () => {
    const { deps, db } = setup();
    const response = await handlePublicReferralDirectory(post({
      providerId, marketVariantId: variantId, title: "Valid title", category: "Finanse",
      referralCode: "SAVE10", ownerAccountId: "attacker-controlled",
    }), deps);
    expect(response?.status).toBe(400);
    expect(db.query).not.toHaveBeenCalled();
  });

  it("keeps SQL metacharacters in bound values and never interpolates them into SQL", async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ count: "0" }] })
      .mockResolvedValueOnce({ rows: [{ referralId: "44444444-4444-4444-8444-444444444444", status: "pending_review" }] });
    const { deps } = setup(query);
    const title = "Promo'); DROP TABLE public_referrals; --";
    const response = await handlePublicReferralDirectory(post({
      providerId, marketVariantId: variantId, title, category: "Finanse", referralCode: "SAVE10",
    }), deps);
    expect(response?.status).toBe(201);
    const insertCall = query.mock.calls[1]!;
    expect(insertCall[0]).not.toContain(title);
    expect(insertCall[1]).toContain(title);
  });

  it("rejects invalid UUIDs in owner and moderation routes before querying the database", async () => {
    const { deps, db } = setup();
    const request = new Request("https://marketplace.test/v1/directory/me/referrals/00000000-0000-0000-0000-000000000000", {
      method: "PATCH",
      headers: {
        authorization: "Bearer valid-test-token",
        "content-type": "application/json",
      },
      body: JSON.stringify({ status: "paused" }),
    });
    const response = await handlePublicReferralDirectory(request, deps);
    expect(response?.status).toBe(400);
    expect(db.query).not.toHaveBeenCalled();
  });
});
