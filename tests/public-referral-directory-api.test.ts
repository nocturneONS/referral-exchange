import { describe, expect, it, vi } from "vitest";
import { handlePublicReferralDirectory } from "../packages/simulation-engine/src/public-referral-directory-api.js";

const accountId = "11111111-1111-4111-8111-111111111111";
const providerId = "22222222-2222-4222-8222-222222222222";
const variantId = "33333333-3333-4333-8333-333333333333";
const programId = "77777777-7777-4777-8777-777777777777";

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
  it("uses canonical archive state for catalog list and direct-detail discovery", async () => {
    const { deps, db } = setup();
    const listResponse = await handlePublicReferralDirectory(
      new Request("https://marketplace.test/v1/directory/referrals"),
      deps,
    );
    expect(listResponse?.status).toBe(200);
    expect(db.query.mock.calls[0]?.[0]).toContain("canonical.archived_at IS NOT NULL");
    expect(db.query.mock.calls[0]?.[0]).toContain("canonical.catalog_status <> 'published'");

    const detailResponse = await handlePublicReferralDirectory(
      new Request("https://marketplace.test/v1/directory/referrals/44444444-4444-4444-8444-444444444444"),
      deps,
    );
    expect(detailResponse?.status).toBe(404);
    expect(db.query.mock.calls[1]?.[0]).toContain("canonical.archived_at IS NOT NULL");
    expect(db.query.mock.calls[1]?.[0]).toContain("canonical.catalog_status <> 'published'");
  });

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
      .mockResolvedValueOnce({ rows: [] }) // no admin-approved rule: keep the entry private for review
      .mockResolvedValueOnce({ rows: [{
        referralId: "44444444-4444-4444-8444-444444444444",
        referralEntryId: "55555555-5555-4555-8555-555555555555",
        status: "pending_review", validationStatus: "review_required", catalogStatus: "pending_review",
      }] });
    const { deps } = setup(query);
    const title = "Promo'); DROP TABLE public_referrals; --";
    const response = await handlePublicReferralDirectory(post({
      providerId, marketVariantId: variantId, title, category: "Finanse", referralCode: "SAVE10",
    }), deps);
    expect(response?.status).toBe(201);
    const insertCall = query.mock.calls[2]!;
    expect(insertCall[0]).toContain("INSERT INTO referral_entries");
    expect(insertCall[0]).toContain("INSERT INTO referral_link_validation_events");
    expect(insertCall[0]).not.toContain(title);
    expect(insertCall[1]).toContain(title);
    expect(insertCall[1]).toContain("review_required");
    expect(insertCall[1]).toContain("pending_review");
  });



  it("creates an Exchange listing from a verified canonical referral and records wanted providers", async () => {
    const wantedProviderId = "88888888-8888-4888-8888-888888888888";
    const referralEntryId = "55555555-5555-4555-8555-555555555555";
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ count: 1 }] })
      .mockResolvedValueOnce({ rows: [{
        listingId: "99999999-9999-4999-8999-999999999999",
        referralEntryId, offerId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        listingStatus: "active", matchingMode: "wanted_providers",
      }] });
    const { deps } = setup(query);
    const response = await handlePublicReferralDirectory(
      new Request(`https://marketplace.test/v1/directory/me/referrals/${referralEntryId}/listing`, {
        method: "POST",
        headers: { authorization: "Bearer valid-test-token", "content-type": "application/json" },
        body: JSON.stringify({ matchingMode: "wanted_providers", wantedProviderIds: [wantedProviderId] }),
      }),
      deps,
    );
    expect(response?.status).toBe(201);
    const payload = await response!.json() as { data: { listing: Record<string, unknown> } };
    expect(payload.data.listing).toMatchObject({ listingStatus: "active", matchingMode: "wanted_providers" });
    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[0]?.[0]).toContain("provider_id = ANY($1::uuid[])");
    const saveCall = query.mock.calls[1]!;
    expect(saveCall[0]).toContain("validation_status IN ('verified','legacy_moderated')");
    expect(saveCall[0]).toContain("catalog_status='published'");
    expect(saveCall[0]).toContain("archived_at IS NULL");
    expect(saveCall[0]).toContain("INSERT INTO referral_offers");
    expect(saveCall[0]).toContain("INSERT INTO marketplace_listings");
    expect(saveCall[0]).toContain("marketplace_listing_wanted_providers");
    expect(saveCall[0]).toContain("referral_entry_activity");
    expect(saveCall[1]?.[3]).toContain(wantedProviderId);
  });

  it("rejects malformed or duplicate wanted-provider IDs before database writes", async () => {
    const query = vi.fn();
    const { deps } = setup(query);
    const referralEntryId = "55555555-5555-4555-8555-555555555555";
    const wantedProviderId = "88888888-8888-4888-8888-888888888888";
    const response = await handlePublicReferralDirectory(
      new Request(`https://marketplace.test/v1/directory/me/referrals/${referralEntryId}/listing`, {
        method: "POST",
        headers: { authorization: "Bearer valid-test-token", "content-type": "application/json" },
        body: JSON.stringify({ matchingMode: "wanted_providers", wantedProviderIds: [wantedProviderId, wantedProviderId] }),
      }),
      deps,
    );
    expect(response?.status).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });

  it("pauses or closes only the owner's Exchange listing and its compatibility offer", async () => {
    const query = vi.fn().mockResolvedValueOnce({ rows: [{
      listingId: "99999999-9999-4999-8999-999999999999",
      referralEntryId: "55555555-5555-4555-8555-555555555555",
      offerId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      listingStatus: "paused",
    }] });
    const { deps } = setup(query);
    const response = await handlePublicReferralDirectory(
      new Request("https://marketplace.test/v1/directory/me/referrals/55555555-5555-4555-8555-555555555555/listing", {
        method: "PATCH",
        headers: { authorization: "Bearer valid-test-token", "content-type": "application/json" },
        body: JSON.stringify({ status: "paused" }),
      }),
      deps,
    );
    expect(response?.status).toBe(200);
    expect(query.mock.calls[0]?.[0]).toContain("UPDATE marketplace_listings");
    expect(query.mock.calls[0]?.[0]).toContain("UPDATE referral_offers");
    expect(query.mock.calls[0]?.[0]).toContain("entry.owner_account_id=$1");
  });

  it("automatically publishes a canonical entry only when an admin-approved provider rule verifies the URL", async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ count: "0" }] })
      .mockResolvedValueOnce({ rows: [{
        rule_id: "66666666-6666-4666-8666-666666666666",
        program_id: "77777777-7777-4777-8777-777777777777",
        rule_version: 3,
        allowed_hosts: ["example.test"],
        allowed_path_prefixes: ["/"],
        required_query_keys: [],
        required_path_prefixes: ["/ref"],
        allow_host_only: false,
        allow_code_only: false,
      }] })
      .mockResolvedValueOnce({ rows: [{
        referralId: "44444444-4444-4444-8444-444444444444",
        referralEntryId: "55555555-5555-4555-8555-555555555555",
        status: "published", validationStatus: "verified", catalogStatus: "published",
      }] });
    const { deps } = setup(query);
    const response = await handlePublicReferralDirectory(post({
      providerId, marketVariantId: variantId, title: "Verified referral", category: "SaaS",
      referralUrl: "https://example.test/ref/abc",
    }), deps);
    expect(response?.status).toBe(201);
    const payload = await response!.json() as { data: { referral: Record<string, unknown> } };
    expect(payload.data.referral).toMatchObject({
      validationStatus: "verified", catalogStatus: "published", status: "published",
    });
    const insertCall = query.mock.calls[2]!;
    expect(insertCall[0]).toContain("INSERT INTO referral_entries");
    expect(insertCall[0]).toContain("INSERT INTO public_referrals");
    expect(insertCall[1]).toContain("verified");
    expect(insertCall[1]).toContain("published");
    expect(insertCall[1]).toContain("66666666-6666-4666-8666-666666666666");
  });

  it("creates an Exchange listing in wanted-provider mode only for a verified owned referral", async () => {
    const referralEntryId = "55555555-5555-4555-8555-555555555555";
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ count: 1 }] })
      .mockResolvedValueOnce({ rows: [{
        listingId: "99999999-9999-4999-8999-999999999999",
        referralEntryId, offerId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        listingStatus: "active", matchingMode: "wanted_providers",
      }] });
    const { deps } = setup(query);
    const response = await handlePublicReferralDirectory(new Request(
      `https://marketplace.test/v1/directory/me/referrals/${referralEntryId}/listing`,
      {
        method: "POST",
        headers: {
          authorization: "Bearer valid-test-token",
          "content-type": "application/json",
        },
        body: JSON.stringify({ matchingMode: "wanted_providers", wantedProviderIds: [providerId] }),
      },
    ), deps);
    expect(response?.status).toBe(201);
    const payload = await response!.json() as { data: { listing: { matchingMode: string; listingStatus: string } } };
    expect(payload.data.listing).toMatchObject({ matchingMode: "wanted_providers", listingStatus: "active" });
    const [sql, values] = query.mock.calls[1]!;
    expect(sql).toContain("validation_status IN ('verified','legacy_moderated')");
    expect(sql).toContain("catalog_status='published'");
    expect(sql).toContain("owner_account_id=$1");
    expect(values).toEqual([accountId, referralEntryId, "wanted_providers", [providerId]]);
  });

  it("does not allow open Exchange listings to carry provider restrictions", async () => {
    const { deps, db } = setup();
    const response = await handlePublicReferralDirectory(new Request(
      "https://marketplace.test/v1/directory/me/referrals/55555555-5555-4555-8555-555555555555/listing",
      {
        method: "POST",
        headers: {
          authorization: "Bearer valid-test-token",
          "content-type": "application/json",
        },
        body: JSON.stringify({ matchingMode: "open_to_proposals", wantedProviderIds: [providerId] }),
      },
    ), deps);
    expect(response?.status).toBe(400);
    expect(db.query).not.toHaveBeenCalled();
  });

  it("allows only administrators to inspect provider link rules", async () => {
    const { deps, db, marketplace } = setup();
    const response = await handlePublicReferralDirectory(new Request(
      "https://marketplace.test/v1/admin/directory/link-rules",
      { headers: { authorization: "Bearer valid-test-token" } },
    ), deps);
    expect(response?.status).toBe(403);
    expect(marketplace.isMarketplaceAdmin).toHaveBeenCalledWith(accountId);
    expect(db.query).not.toHaveBeenCalled();
  });

  it("creates a versioned active link rule with exact host and path allowlists", async () => {
    const query = vi.fn().mockResolvedValueOnce({ rows: [{
      ruleId: "88888888-8888-4888-8888-888888888888",
      providerId, programId, ruleVersion: 1, status: "active",
      allowedHosts: ["refer.example.com"], allowedPathPrefixes: ["/invite"],
      requiredQueryKeys: ["code"], requiredPathPrefixes: [],
      allowHostOnly: false, allowCodeOnly: false,
    }] });
    const { deps, marketplace } = setup(query);
    marketplace.isMarketplaceAdmin.mockResolvedValue(true);
    const response = await handlePublicReferralDirectory(new Request(
      "https://marketplace.test/v1/admin/directory/link-rules",
      {
        method: "POST",
        headers: {
          authorization: "Bearer valid-test-token",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          providerId, programId,
          allowedHosts: ["refer.example.com"],
          allowedPathPrefixes: ["/invite"],
          requiredQueryKeys: ["code"],
          requiredPathPrefixes: [],
          allowHostOnly: false,
          allowCodeOnly: false,
          adminNotes: "Zatwierdzony link programu",
        }),
      },
    ), deps);
    expect(response?.status).toBe(201);
    const payload = await response!.json() as { data: { rule: { status: string; ruleVersion: number } } };
    expect(payload.data.rule).toMatchObject({ status: "active", ruleVersion: 1 });
    expect(query).toHaveBeenCalledOnce();
    const [sql, values] = query.mock.calls[0]!;
    expect(sql).toContain("UPDATE provider_referral_link_rules");
    expect(sql).toContain("approved_by");
    expect(sql).toContain("FOR UPDATE");
    expect(values).toEqual([
      programId, providerId, ["refer.example.com"], ["/invite"], ["code"], [],
      false, false, "Zatwierdzony link programu", accountId,
    ]);
  });

  it("rejects wildcard hosts and path traversal in administrator rules", async () => {
    const { deps, db, marketplace } = setup();
    marketplace.isMarketplaceAdmin.mockResolvedValue(true);
    const response = await handlePublicReferralDirectory(new Request(
      "https://marketplace.test/v1/admin/directory/link-rules",
      {
        method: "POST",
        headers: {
          authorization: "Bearer valid-test-token",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          providerId, programId,
          allowedHosts: ["*.example.com"],
          allowedPathPrefixes: ["/invite/../admin"],
          requiredQueryKeys: ["code"],
        }),
      },
    ), deps);
    expect(response?.status).toBe(400);
    expect(db.query).not.toHaveBeenCalled();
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
