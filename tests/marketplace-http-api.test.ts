import { describe, expect, it, vi } from "vitest";
import { createMarketplaceApiHandler } from "../packages/simulation-engine/src/marketplace-http-api.js";
import type { PostgresMarketplaceService } from "../packages/simulation-engine/src/postgres-marketplace-service.js";
import type { PostgresProviderCatalogService } from "../packages/simulation-engine/src/postgres-provider-catalog-service.js";

const accountId = "11111111-1111-4111-8111-111111111111";
const offerId = "22222222-2222-4222-8222-222222222222";
const exchangeId = "33333333-3333-4333-8333-333333333333";
const identity = {
  authProvider: "test-issuer",
  subjectId: "verified-subject-123",
  handle: "trusted_handle",
  displayName: "Verified Profile",
};

function setup() {
  const service = {
    provisionAccount: vi.fn().mockResolvedValue(accountId),
    createOffer: vi.fn().mockResolvedValue(offerId),
    publishOffer: vi.fn().mockResolvedValue(offerId),
    pauseOffer: vi.fn().mockResolvedValue(offerId),
    closeOffer: vi.fn().mockResolvedValue(offerId),
    updateOffer: vi.fn().mockResolvedValue(offerId),
    listActiveOffers: vi.fn().mockResolvedValue([{ offerId, title: "Hosting referral" }]),
    listMyExchanges: vi.fn().mockResolvedValue([{ exchangeId, exchangeStatus: "requested" }]),
    listMyOffers: vi.fn().mockResolvedValue([{ offerId, title: "My offer", offerStatus: "active" }]),
    getReferralForExchange: vi.fn().mockResolvedValue(null),
    requestExchange: vi.fn().mockResolvedValue(exchangeId),
    acceptExchange: vi.fn().mockResolvedValue(exchangeId),
    startExchange: vi.fn().mockResolvedValue(exchangeId),
    confirmExchangeCompletion: vi.fn().mockResolvedValue(exchangeId),
    cancelExchange: vi.fn().mockResolvedValue(exchangeId),
    disputeExchange: vi.fn().mockResolvedValue(exchangeId),
    isMarketplaceAdmin: vi.fn().mockResolvedValue(false),
    getAbuseAdminOverview: vi.fn().mockResolvedValue({
      totalAccounts: 8, activeAccounts: 8, assessedAccounts: 1,
      riskCounts: { low: 0, review: 1, step_up: 0 },
      reviewCounts: { unreviewed: 1, reviewed: 0, false_positive: 0, escalated: 0 },
      config: { review_accounts_1h: 3, step_up_accounts_1h: 5, review_accounts_24h: 5, step_up_accounts_24h: 8, review_accounts_7d: 8, step_up_accounts_7d: 12 },
      configUpdatedAt: "2026-12-13T00:00:00.000Z",
    }),
    listAbuseRiskAccounts: vi.fn().mockResolvedValue([]),
    updateAbuseRiskConfig: vi.fn().mockImplementation(async ({ config }) => config),
    reviewAbuseAccount: vi.fn().mockResolvedValue(undefined),
    listAbuseRiskHistory: vi.fn().mockResolvedValue([]),
    listAbuseAdminAuditLog: vi.fn().mockResolvedValue([]),
  };
  const authenticator = {
    verifyAuthorizationHeader: vi.fn().mockResolvedValue(identity),
  };
  const handler = createMarketplaceApiHandler({
    service: service as unknown as PostgresMarketplaceService,
    authenticator,
    encryptReferral: vi.fn().mockImplementation(async (input: { referralUrl?: string; referralCode?: string }) => ({
      ...(input.referralUrl ? { referralUrlCiphertext: "ZW5jcnlwdGVkLXVybA==" } : {}),
      ...(input.referralCode ? { referralCodeCiphertext: "ZW5jcnlwdGVkLWNvZGU=" } : {}),
      encryptionKeyRef: "cloudflare-worker-aes-gcm:v1",
    })),
  });
  return { handler, service, authenticator };
}

function request(path: string, body: unknown = {}, headers: Record<string, string> = {}) {
  return new Request("https://marketplace.test" + path, {
    method: "POST",
    headers: {
      authorization: "Bearer signed-token",
      "content-type": "application/json",
      "idempotency-key": "test-command-0001",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

describe("marketplace HTTP command API", () => {
  it("reveals referral data only to an authenticated exchange participant after acceptance", async () => {
    const { handler, service } = setup();
    service.getReferralForExchange = vi.fn().mockResolvedValue({
      referralUrlCiphertext: Buffer.from("encrypted-url"),
      encryptionKeyRef: "cloudflare-worker-aes-gcm:v1",
    });
    const decryptReferral = vi.fn().mockResolvedValue({ referralUrl: "https://example.com/ref/private" });
    const securedHandler = createMarketplaceApiHandler({
      service: service as unknown as PostgresMarketplaceService,
      authenticator: { verifyAuthorizationHeader: vi.fn().mockResolvedValue(identity) },
      decryptReferral,
    });
    const response = await securedHandler(new Request(`https://marketplace.test/v1/me/exchanges/${exchangeId}/referral`, {
      headers: { authorization: "Bearer signed-token" },
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { referralUrl: "https://example.com/ref/private" } });
    expect(service.provisionAccount).toHaveBeenCalledWith({
      authProvider: identity.authProvider, verifiedSubjectId: identity.subjectId,
      handle: identity.handle, displayName: identity.displayName,
    });
    expect(service.getReferralForExchange).toHaveBeenCalledWith({ accountId, exchangeId });
    expect(decryptReferral).toHaveBeenCalledOnce();
  });

  it("does not reveal referral data when the exchange is not eligible", async () => {
    const { service } = setup();
    service.getReferralForExchange = vi.fn().mockResolvedValue(null);
    const decryptReferral = vi.fn();
    const handler = createMarketplaceApiHandler({
      service: service as unknown as PostgresMarketplaceService,
      authenticator: { verifyAuthorizationHeader: vi.fn().mockResolvedValue(identity) },
      decryptReferral,
    });
    const response = await handler(new Request(`https://marketplace.test/v1/me/exchanges/${exchangeId}/referral`, {
      headers: { authorization: "Bearer signed-token" },
    }));
    expect(response.status).toBe(404);
    expect(decryptReferral).not.toHaveBeenCalled();
  });

  it("does not reveal referral data to a different authenticated account", async () => {
    const { service } = setup();
    const outsiderAccountId = "44444444-4444-4444-8444-444444444444";
    service.provisionAccount = vi.fn().mockResolvedValue(outsiderAccountId);
    service.getReferralForExchange = vi.fn().mockResolvedValue(null);
    const decryptReferral = vi.fn();
    const handler = createMarketplaceApiHandler({
      service: service as unknown as PostgresMarketplaceService,
      authenticator: { verifyAuthorizationHeader: vi.fn().mockResolvedValue({
        ...identity, subjectId: "different-verified-subject",
      }) },
      decryptReferral,
    });
    const response = await handler(new Request(`https://marketplace.test/v1/me/exchanges/${exchangeId}/referral`, {
      headers: { authorization: "Bearer outsider-token" },
    }));
    expect(response.status).toBe(404);
    expect(service.getReferralForExchange).toHaveBeenCalledWith({
      accountId: outsiderAccountId, exchangeId,
    });
    expect(decryptReferral).not.toHaveBeenCalled();
  });

  it("encrypts referral secrets only for an authenticated HTTPS request", async () => {
    const { handler, authenticator } = setup();
    const response = await handler(request("/v1/me/encrypt-referral", {
      referralUrl: "https://example.com/ref/abc",
      referralCode: "ABC123",
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: {
      referralUrlCiphertext: "ZW5jcnlwdGVkLXVybA==",
      referralCodeCiphertext: "ZW5jcnlwdGVkLWNvZGU=",
      encryptionKeyRef: "cloudflare-worker-aes-gcm:v1",
    } });
    expect(authenticator.verifyAuthorizationHeader).toHaveBeenCalledOnce();
  });

  it("rejects referral encryption without authentication and rejects non-HTTPS URLs", async () => {
    const { handler, authenticator } = setup();
    authenticator.verifyAuthorizationHeader.mockRejectedValueOnce(new Error("invalid token"));
    const unauthenticated = await handler(request("/v1/me/encrypt-referral", { referralCode: "ABC123" }));
    expect(unauthenticated.status).toBe(401);
    const invalidUrl = await handler(request("/v1/me/encrypt-referral", { referralUrl: "http://example.com/ref" }));
    expect(invalidUrl.status).toBe(400);
  });

  it("serves public offer discovery without exposing referral ciphertext", async () => {
    const { handler, service } = setup();
    const response = await handler(new Request("https://marketplace.test/v1/offers?limit=10&offset=0"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { offers: [{ offerId, title: "Hosting referral" }] } });
    expect(service.listActiveOffers).toHaveBeenCalledWith({ limit: 10, offset: 0 });
    expect(service.provisionAccount).not.toHaveBeenCalled();
    const invalidPage = await handler(new Request("https://marketplace.test/v1/offers?limit=500"));
    expect(invalidPage.status).toBe(400);
    expect(service.listActiveOffers).toHaveBeenCalledTimes(1);
  });

  it("personalizes public offer discovery when an optional verified bearer token is supplied", async () => {
    const { handler, service, authenticator } = setup();
    const response = await handler(new Request("https://marketplace.test/v1/offers?limit=9&offset=3", {
      headers: { authorization: "Bearer signed-token" },
    }));
    expect(response.status).toBe(200);
    expect(authenticator.verifyAuthorizationHeader).toHaveBeenCalledWith("Bearer signed-token");
    expect(service.provisionAccount).toHaveBeenCalledWith({
      authProvider: identity.authProvider,
      verifiedSubjectId: identity.subjectId,
      handle: identity.handle,
      displayName: identity.displayName,
    });
    expect(service.listActiveOffers).toHaveBeenCalledWith({
      viewerAccountId: accountId, limit: 9, offset: 3,
    });
  });

  it("fails closed when a public discovery request supplies an invalid bearer token", async () => {
    const { handler, service, authenticator } = setup();
    authenticator.verifyAuthorizationHeader.mockRejectedValueOnce(new Error("invalid token"));
    const response = await handler(new Request("https://marketplace.test/v1/offers", {
      headers: { authorization: "Bearer invalid-token" },
    }));
    expect(response.status).toBe(401);
    expect(service.provisionAccount).not.toHaveBeenCalled();
    expect(service.listActiveOffers).not.toHaveBeenCalled();
  });

  it("serves only the authenticated account's own offers with bounded pagination", async () => {
    const { handler, service } = setup();
    const response = await handler(new Request("https://marketplace.test/v1/me/offers?limit=7&offset=2", {
      headers: { authorization: "Bearer signed-token" },
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { offers: [{ offerId, title: "My offer", offerStatus: "active" }] } });
    expect(service.provisionAccount).toHaveBeenCalledWith({
      authProvider: identity.authProvider, verifiedSubjectId: identity.subjectId,
      handle: identity.handle, displayName: identity.displayName,
    });
    expect(service.listMyOffers).toHaveBeenCalledWith({ accountId, limit: 7, offset: 2 });
    const unauthenticated = await handler(new Request("https://marketplace.test/v1/me/offers"));
    expect(unauthenticated.status).toBe(401);
    const invalid = await handler(new Request("https://marketplace.test/v1/me/offers?limit=51", {
      headers: { authorization: "Bearer signed-token" },
    }));
    expect(invalid.status).toBe(400);
  });

  it("serves only the authenticated account's exchanges", async () => {
    const { handler, service } = setup();
    const response = await handler(new Request("https://marketplace.test/v1/me/exchanges?limit=5", {
      headers: { authorization: "Bearer signed-token" },
    }));
    expect(response.status).toBe(200);
    expect(service.listMyExchanges).toHaveBeenCalledWith({ accountId, limit: 5, offset: 0 });
    expect(service.provisionAccount).toHaveBeenCalledTimes(1);
  });

  it("rejects invalid private-history pagination before provisioning an account", async () => {
    const { handler, service } = setup();
    const response = await handler(new Request("https://marketplace.test/v1/me/exchanges?limit=51", {
      headers: { authorization: "Bearer signed-token" },
    }));
    expect(response.status).toBe(400);
    expect(service.provisionAccount).not.toHaveBeenCalled();
    expect(service.listMyExchanges).not.toHaveBeenCalled();
  });

  it("provisions from verified server-side identity and creates an offer using ciphertext only", async () => {
    const { handler, service } = setup();
    const response = await handler(request("/v1/offers", {
      programId: "44444444-4444-4444-8444-444444444444",
      marketVariantId: "55555555-5555-4555-8555-555555555555",
      title: "Hosting referral",
      referralUrlCiphertext: Buffer.from("encrypted-secret").toString("base64"),
      encryptionKeyRef: "kms://test/key-v1",
    }));
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ data: { offerId } });
    expect(service.provisionAccount).toHaveBeenCalledWith({
      authProvider: identity.authProvider,
      verifiedSubjectId: identity.subjectId,
      handle: identity.handle,
      displayName: identity.displayName,
    });
    expect(service.createOffer).toHaveBeenCalledWith(expect.objectContaining({
      actorAccountId: accountId,
      idempotencyKey: "test-command-0001",
      referralUrlCiphertext: Buffer.from("encrypted-secret"),
      encryptionKeyRef: "kms://test/key-v1",
    }));
    const spoofedIdentity = await handler(request("/v1/offers", {
      programId: "44444444-4444-4444-8444-444444444444",
      marketVariantId: "55555555-5555-4555-8555-555555555555",
      title: "Spoofed identity",
      accountId: "99999999-9999-4999-8999-999999999999",
      authProvider: "attacker-controlled",
    }, { "idempotency-key": "test-command-0003" }));
    expect(spoofedIdentity.status).toBe(400);
    expect(service.provisionAccount).toHaveBeenCalledTimes(1);
  });

  it("accepts a different provider adapter without changing Marketplace API code", async () => {
    const service = {
      provisionAccount: vi.fn().mockResolvedValue(accountId),
      createOffer: vi.fn().mockResolvedValue(offerId),
      publishOffer: vi.fn().mockResolvedValue(offerId),
      pauseOffer: vi.fn().mockResolvedValue(offerId),
      closeOffer: vi.fn().mockResolvedValue(offerId),
      updateOffer: vi.fn().mockResolvedValue(offerId),
      listActiveOffers: vi.fn().mockResolvedValue([]),
      listMyExchanges: vi.fn().mockResolvedValue([]),
      requestExchange: vi.fn().mockResolvedValue(exchangeId),
      acceptExchange: vi.fn().mockResolvedValue(exchangeId),
      startExchange: vi.fn().mockResolvedValue(exchangeId),
      cancelExchange: vi.fn().mockResolvedValue(exchangeId),
      disputeExchange: vi.fn().mockResolvedValue(exchangeId),
    };
    const externalIdentity = {
      authProvider: "example-oidc:https://identity.example",
      subjectId: "provider-subject-987",
      handle: "external_member",
      displayName: "External Member",
    };
    const authenticator = {
      verifyAuthorizationHeader: vi.fn().mockResolvedValue(externalIdentity),
    };
    const handler = createMarketplaceApiHandler({
      service: service as unknown as PostgresMarketplaceService,
      authenticator,
    });
    const response = await handler(request("/v1/offers", {
      programId: "44444444-4444-4444-8444-444444444444",
      marketVariantId: "55555555-5555-4555-8555-555555555555",
      title: "Provider-neutral test",
    }));
    expect(response.status).toBe(201);
    expect(service.provisionAccount).toHaveBeenCalledWith({
      authProvider: externalIdentity.authProvider,
      verifiedSubjectId: externalIdentity.subjectId,
      handle: externalIdentity.handle,
      displayName: externalIdentity.displayName,
    });
  });

  it("rejects requests without bearer authentication and does not provision an account", async () => {
    const { handler, service } = setup();
    const response = await handler(new Request("https://marketplace.test/v1/offers", {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": "test-command-0001" },
      body: "{}",
    }));
    expect(response.status).toBe(401);
    expect(service.provisionAccount).not.toHaveBeenCalled();
  });

  it("rejects an invalid provider token without exposing provider details", async () => {
    const { handler, service, authenticator } = setup();
    authenticator.verifyAuthorizationHeader.mockRejectedValue(new Error("sensitive provider diagnostic"));
    const response = await handler(request("/v1/offers", {}));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Authentication failed" });
    expect(service.provisionAccount).not.toHaveBeenCalled();
  });

  it("requires an idempotency key and valid JSON content type", async () => {
    const { handler, service } = setup();
    const noKey = await handler(request("/v1/offers", {}, { "idempotency-key": "" }));
    expect(noKey.status).toBe(400);
    const wrongType = await handler(new Request("https://marketplace.test/v1/offers", {
      method: "POST",
      headers: { authorization: "Bearer signed-token", "idempotency-key": "test-command-0002", "content-type": "text/plain" },
      body: "{}",
    }));
    expect(wrongType.status).toBe(415);
    expect(service.provisionAccount).not.toHaveBeenCalled();
  });

  it("rejects plaintext referral secrets and malformed base64", async () => {
    const { handler, service } = setup();
    const response = await handler(request("/v1/offers", {
      programId: "44444444-4444-4444-8444-444444444444",
      marketVariantId: "55555555-5555-4555-8555-555555555555",
      title: "Unsafe plaintext",
      referralUrl: "https://provider.example/ref/secret",
      referralUrlCiphertext: "not-base64!",
    }));
    expect(response.status).toBe(400);
    expect(service.createOffer).not.toHaveBeenCalled();
    const plaintextOnly = await handler(request("/v1/offers", {
      programId: "44444444-4444-4444-8444-444444444444",
      marketVariantId: "55555555-5555-4555-8555-555555555555",
      title: "Plaintext must not be accepted",
      referralUrl: "https://provider.example/ref/secret",
    }));
    expect(plaintextOnly.status).toBe(400);
    expect(service.createOffer).not.toHaveBeenCalled();
  });

  it("rejects unsafe control characters in offer text while preserving ordinary SQL-looking text as data", async () => {
    const { handler, service } = setup();
    const base = {
      programId: "44444444-4444-4444-8444-444444444444",
      marketVariantId: "55555555-5555-4555-8555-555555555555",
      referralCodeCiphertext: Buffer.from("encrypted-secret").toString("base64"),
      encryptionKeyRef: "kms://test/key-v1",
    };
    const controlCharacter = await handler(request("/v1/offers", {
      ...base, title: "Valid title\u0000<script>",
    }, { "idempotency-key": "control-test-0001" }));
    expect(controlCharacter.status).toBe(400);
    expect(service.createOffer).not.toHaveBeenCalled();

    const sqlLookingTitle = "Referral'); DROP TABLE referral_offers; --";
    const accepted = await handler(request("/v1/offers", {
      ...base, title: sqlLookingTitle,
    }, { "idempotency-key": "sql-text-test-0001" }));
    expect(accepted.status).toBe(201);
    expect(service.createOffer).toHaveBeenCalledWith(expect.objectContaining({ title: sqlLookingTitle }));
  });

  it("routes offer publication and exchange lifecycle commands through the authenticated account", async () => {
    const { handler, service } = setup();
    expect((await handler(request(`/v1/offers/${offerId}/publish`))).status).toBe(200);
    expect((await handler(request(`/v1/offers/${offerId}/exchanges`))).status).toBe(201);
    expect((await handler(request(`/v1/exchanges/${exchangeId}/accept`))).status).toBe(200);
    expect((await handler(request(`/v1/exchanges/${exchangeId}/start`))).status).toBe(200);
    expect((await handler(request(`/v1/exchanges/${exchangeId}/confirm-completion`))).status).toBe(200);
    expect((await handler(request(`/v1/exchanges/${exchangeId}/cancel`))).status).toBe(200);
    expect((await handler(request(`/v1/exchanges/${exchangeId}/dispute`))).status).toBe(200);
    expect(service.publishOffer).toHaveBeenCalledWith({ actorAccountId: accountId, idempotencyKey: "test-command-0001", entityId: offerId });
    expect(service.acceptExchange).toHaveBeenCalledWith({ actorAccountId: accountId, idempotencyKey: "test-command-0001", entityId: exchangeId });
    expect(service.confirmExchangeCompletion).toHaveBeenCalledWith({ actorAccountId: accountId, idempotencyKey: "test-command-0001", entityId: exchangeId });
  });

  it("allows an owner-scoped metadata PATCH with an idempotency key", async () => {
    const { handler, service } = setup();
    const response = await handler(new Request(`https://marketplace.test/v1/offers/${offerId}`, {
      method: "PATCH",
      headers: {
        authorization: "Bearer signed-token",
        "content-type": "application/json",
        "idempotency-key": "offer-edit-0001",
      },
      body: JSON.stringify({ title: "Updated referral", description: "" }),
    }));
    expect(response.status).toBe(200);
    expect(service.updateOffer).toHaveBeenCalledWith({
      actorAccountId: accountId, idempotencyKey: "offer-edit-0001",
      entityId: offerId, title: "Updated referral", description: "",
    });
  });

  it("routes owner pause and close commands through the authenticated account", async () => {
    const { handler, service } = setup();
    expect((await handler(request(`/v1/offers/${offerId}/pause`))).status).toBe(200);
    expect((await handler(request(`/v1/offers/${offerId}/close`))).status).toBe(200);
    expect(service.pauseOffer).toHaveBeenCalledWith({ actorAccountId: accountId, idempotencyKey: "test-command-0001", entityId: offerId });
    expect(service.closeOffer).toHaveBeenCalledWith({ actorAccountId: accountId, idempotencyKey: "test-command-0001", entityId: offerId });
  });

  it("does not provision an account for unknown routes and hides internal service errors", async () => {
    const { handler, service } = setup();
    const missing = await handler(request("/v1/admin/anything"));
    expect(missing.status).toBe(404);
    expect(service.provisionAccount).not.toHaveBeenCalled();

    service.publishOffer.mockRejectedValue(new Error("postgres://secret-host/private-database"));
    const failed = await handler(request(`/v1/offers/${offerId}/publish`));
    expect(failed.status).toBe(409);
    expect(await failed.text()).not.toContain("secret-host");
  });

  it("observes only the trusted edge IP after a verified account is provisioned", async () => {
    const { service, authenticator } = setup();
    const observeAccountAccess = vi.fn().mockResolvedValue(undefined);
    const handler = createMarketplaceApiHandler({
      service: service as unknown as PostgresMarketplaceService,
      authenticator,
      observeAccountAccess,
    });
    const response = await handler(new Request("https://marketplace.test/v1/me/offers", {
      headers: {
        authorization: "Bearer signed-token",
        "cf-connecting-ip": "203.0.113.8",
      },
    }));
    expect(response.status).toBe(200);
    expect(observeAccountAccess).toHaveBeenCalledOnce();
    expect(observeAccountAccess).toHaveBeenCalledWith({
      accountId,
      ipAddress: "203.0.113.8",
    });
  });


  it("denies abuse administration to authenticated non-admin accounts", async () => {
    const { handler, service } = setup();
    const response = await handler(new Request("https://marketplace.test/v1/admin/abuse/overview", {
      headers: { authorization: "Bearer signed-token" },
    }));
    expect(response.status).toBe(403);
    expect(service.isMarketplaceAdmin).toHaveBeenCalledWith(accountId);
    expect(service.getAbuseAdminOverview).not.toHaveBeenCalled();
  });

  it("serves abuse administration only after the server-side admin check", async () => {
    const { service, authenticator } = setup();
    service.isMarketplaceAdmin.mockResolvedValue(true);
    const handler = createMarketplaceApiHandler({
      service: service as unknown as PostgresMarketplaceService,
      authenticator,
    });
    const overview = await handler(new Request("https://marketplace.test/v1/admin/abuse/overview", {
      headers: { authorization: "Bearer signed-token" },
    }));
    expect(overview.status).toBe(200);
    expect((await overview.json()).data.totalAccounts).toBe(8);
    const accounts = await handler(new Request("https://marketplace.test/v1/admin/abuse/accounts?riskLevel=review&reviewStatus=unreviewed", {
      headers: { authorization: "Bearer signed-token" },
    }));
    expect(accounts.status).toBe(200);
    expect(service.listAbuseRiskAccounts).toHaveBeenCalledWith({ riskLevel: "review", reviewStatus: "unreviewed" });
    const audit = await handler(new Request("https://marketplace.test/v1/admin/abuse/audit", {
      headers: { authorization: "Bearer signed-token" },
    }));
    expect(audit.status).toBe(200);
    const history = await handler(new Request("https://marketplace.test/v1/admin/abuse/accounts/22222222-2222-4222-8222-222222222222/history", {
      headers: { authorization: "Bearer signed-token" },
    }));
    expect(history.status).toBe(200);
    expect(service.listAbuseRiskHistory).toHaveBeenCalledWith(offerId);
  });

  it("validates and audits admin threshold updates and account review actions", async () => {
    const { service, authenticator } = setup();
    service.isMarketplaceAdmin.mockResolvedValue(true);
    const handler = createMarketplaceApiHandler({
      service: service as unknown as PostgresMarketplaceService,
      authenticator,
    });
    const config = {
      review_accounts_1h: 4, step_up_accounts_1h: 6,
      review_accounts_24h: 6, step_up_accounts_24h: 9,
      review_accounts_7d: 9, step_up_accounts_7d: 13,
    };
    const saved = await handler(new Request("https://marketplace.test/v1/admin/abuse/config", {
      method: "PATCH",
      headers: { authorization: "Bearer signed-token", "content-type": "application/json" },
      body: JSON.stringify(config),
    }));
    expect(saved.status).toBe(200);
    expect(service.updateAbuseRiskConfig).toHaveBeenCalledWith({ actorAccountId: accountId, config });
    const invalid = await handler(new Request("https://marketplace.test/v1/admin/abuse/config", {
      method: "PATCH",
      headers: { authorization: "Bearer signed-token", "content-type": "application/json" },
      body: JSON.stringify({ ...config, step_up_accounts_1h: 4 }),
    }));
    expect(invalid.status).toBe(400);
    const reviewed = await handler(new Request(`https://marketplace.test/v1/admin/abuse/accounts/${offerId}/review`, {
      method: "PATCH",
      headers: { authorization: "Bearer signed-token", "content-type": "application/json" },
      body: JSON.stringify({ reviewStatus: "false_positive", note: "Shared household connection" }),
    }));
    expect(reviewed.status).toBe(200);
    expect(service.reviewAbuseAccount).toHaveBeenCalledWith({
      actorAccountId: accountId, targetAccountId: offerId,
      reviewStatus: "false_positive", note: "Shared household connection",
    });
  });


  it("submits provider proposals only for the verified account and enforces the 20-market API limit", async () => {
    const { service, authenticator } = setup();
    const providerCatalog = {
      submitProposal: vi.fn().mockResolvedValue("proposal-123"),
      listMyProposals: vi.fn().mockResolvedValue([]), listCatalog: vi.fn().mockResolvedValue([]),
      listAdminProposals: vi.fn().mockResolvedValue([]),
      decideProposal: vi.fn().mockResolvedValue({ proposalId: "proposal-123" }),
    };
    const handler = createMarketplaceApiHandler({
      service: service as unknown as PostgresMarketplaceService,
      providerCatalog: providerCatalog as unknown as PostgresProviderCatalogService, authenticator,
    });
    const body = {
      providerName: "Example Provider", providerCategory: "Finance",
      officialWebsite: "https://example.com", programName: "Invite friends",
      countryMarkets: [{ countryCode: "PL", locale: "pl-PL", currency: "PLN",
        rewardType: "cash", rewardValue: "50 PLN", rewardDescription: "Bonus after verification" }],
      companyDescription: "Example company description",
      referralMechanics: "Invite a new customer using a referral link.",
      eligibilityAndConditions: "New customers only.",
      termsUrl: "https://example.com/terms", evidenceUrls: ["https://example.com/help/referrals"],
    };
    const unauthorized = await handler(new Request("https://marketplace.test/v1/me/provider-proposals", {
      method: "POST", headers: { "content-type": "application/json", "idempotency-key": "proposal-test-0001" },
      body: JSON.stringify(body),
    }));
    expect(unauthorized.status).toBe(401);
    expect(providerCatalog.submitProposal).not.toHaveBeenCalled();
    const submitted = await handler(request("/v1/me/provider-proposals", body, { "idempotency-key": "proposal-test-0002" }));
    expect(submitted.status).toBe(201);
    expect(await submitted.json()).toEqual({ data: { proposalId: "proposal-123", status: "pending_review" } });
    expect(providerCatalog.submitProposal).toHaveBeenCalledWith(expect.objectContaining({
      accountId, idempotencyKey: "proposal-test-0002", providerName: "Example Provider", programName: "Invite friends", countryMarkets: body.countryMarkets,
    }));
    const tooManyMarkets = await handler(request("/v1/me/provider-proposals", {
      ...body, countryMarkets: Array.from({ length: 21 }, (_, index) => ({
        ...body.countryMarkets[0], countryCode: "A" + String(index).padStart(1, "0"), locale: "x-" + index,
      })),
    }, { "idempotency-key": "proposal-test-0003" }));
    expect(tooManyMarkets.status).toBe(400);
    expect(providerCatalog.submitProposal).toHaveBeenCalledOnce();
  });

  it("keeps proposal history private and protects admin proposal routes with a server-side role check", async () => {
    const { service, authenticator } = setup();
    const providerCatalog = {
      submitProposal: vi.fn().mockResolvedValue("proposal-123"),
      listMyProposals: vi.fn().mockResolvedValue([{ proposalId: "mine" }]), listCatalog: vi.fn().mockResolvedValue([]),
      listAdminProposals: vi.fn().mockResolvedValue([{ proposalId: "pending" }]),
      decideProposal: vi.fn().mockResolvedValue({ proposalId: "pending" }),
    };
    const handler = createMarketplaceApiHandler({
      service: service as unknown as PostgresMarketplaceService,
      providerCatalog: providerCatalog as unknown as PostgresProviderCatalogService, authenticator,
    });
    const mine = await handler(new Request("https://marketplace.test/v1/me/provider-proposals", {
      headers: { authorization: "Bearer signed-token" },
    }));
    expect(mine.status).toBe(200);
    expect(providerCatalog.listMyProposals).toHaveBeenCalledWith(accountId);
    const deniedList = await handler(new Request("https://marketplace.test/v1/admin/provider-proposals", {
      headers: { authorization: "Bearer signed-token" },
    }));
    expect(deniedList.status).toBe(403);
    expect(providerCatalog.listAdminProposals).not.toHaveBeenCalled();
    service.isMarketplaceAdmin.mockResolvedValue(true);
    const adminList = await handler(new Request("https://marketplace.test/v1/admin/provider-proposals", {
      headers: { authorization: "Bearer signed-token" },
    }));
    expect(adminList.status).toBe(200);
    expect(providerCatalog.listAdminProposals).toHaveBeenCalledOnce();
    const decision = await handler(request("/v1/admin/provider-proposals/22222222-2222-4222-8222-222222222222/decision", {
      decision: "approve", note: "Looks good",
    }));
    expect(decision.status).toBe(200);
    expect(providerCatalog.decideProposal).toHaveBeenCalledWith(expect.objectContaining({
      actorAccountId: accountId, proposalId: "22222222-2222-4222-8222-222222222222", decision: "approve",
    }));
  });


});


describe("provider proposal HTTP routes", () => {
  const validProposal = {
    providerName: "Synthetic Partner",
    providerCategory: "retail",
    officialWebsite: "https://synthetic-partner.example",
    programName: "Synthetic Rewards",
    countryMarkets: [{
      countryCode: "PL", locale: "pl-PL", currency: "PLN",
      rewardType: "percentage", rewardValue: "10", rewardDescription: "10% reward",
    }],
    companyDescription: "Synthetic company for API tests.",
    referralMechanics: "Share a referral link.",
    eligibilityAndConditions: "New customers only.",
    termsUrl: "https://synthetic-partner.example/terms",
    evidenceUrls: ["https://synthetic-partner.example/help"],
    submitterNote: "Please review.",
  };

  function providerHandler(isAdmin: boolean) {
    const { service, authenticator } = setup();
    service.isMarketplaceAdmin.mockResolvedValue(isAdmin);
    const providerCatalog = {
      submitProposal: vi.fn().mockResolvedValue("55555555-5555-4555-8555-555555555555"),
      listMyProposals: vi.fn().mockResolvedValue([{ proposalId: "55555555-5555-4555-8555-555555555555", status: "pending_review" }]),
      listAdminProposals: vi.fn().mockResolvedValue([{ proposalId: "55555555-5555-4555-8555-555555555555", status: "pending_review" }]),
      decideProposal: vi.fn().mockResolvedValue({ proposalId: "55555555-5555-4555-8555-555555555555" }),
    };
    const handler = createMarketplaceApiHandler({
      service: service as unknown as PostgresMarketplaceService,
      authenticator,
      providerCatalog: providerCatalog as unknown as PostgresProviderCatalogService,
    });
    return { handler, service, providerCatalog };
  }

  it("submits a provider proposal for the authenticated submitter with a stable idempotency key", async () => {
    const { handler, providerCatalog, service } = providerHandler(false);
    const response = await handler(request("/v1/me/provider-proposals", validProposal, {
      "idempotency-key": "provider-http-test-001",
    }));
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      data: { proposalId: "55555555-5555-4555-8555-555555555555", status: "pending_review" },
    });
    expect(providerCatalog.submitProposal).toHaveBeenCalledWith(expect.objectContaining({
      accountId, idempotencyKey: "provider-http-test-001",
      providerName: "Synthetic Partner", officialWebsite: "https://synthetic-partner.example",
    }));
    expect(service.provisionAccount).toHaveBeenCalledOnce();
  });

  it("rejects unknown fields and malformed market variants before calling the proposal service", async () => {
    const { handler, providerCatalog } = providerHandler(false);
    const unknownField = await handler(request("/v1/me/provider-proposals", {
      ...validProposal, admin: true,
    }, { "idempotency-key": "provider-http-test-002" }));
    const malformedMarket = await handler(request("/v1/me/provider-proposals", {
      ...validProposal, countryMarkets: [{ ...validProposal.countryMarkets[0], unexpected: "x" }],
    }, { "idempotency-key": "provider-http-test-003" }));
    expect(unknownField.status).toBe(400);
    expect(malformedMarket.status).toBe(400);
    expect(providerCatalog.submitProposal).not.toHaveBeenCalled();
  });

  it("denies provider moderation queue and decisions to ordinary users", async () => {
    const { handler, providerCatalog, service } = providerHandler(false);
    const list = await handler(new Request("https://marketplace.test/v1/admin/provider-proposals", {
      headers: { authorization: "Bearer signed-token" },
    }));
    const decision = await handler(request(
      "/v1/admin/provider-proposals/55555555-5555-4555-8555-555555555555/decision",
      { decision: "approve", note: "No." },
    ));
    expect(list.status).toBe(403);
    expect(decision.status).toBe(403);
    expect(providerCatalog.listAdminProposals).not.toHaveBeenCalled();
    expect(providerCatalog.decideProposal).not.toHaveBeenCalled();
    expect(service.isMarketplaceAdmin).toHaveBeenCalledTimes(2);
  });

  it("allows an administrator to list proposals and decide one", async () => {
    const { handler, providerCatalog } = providerHandler(true);
    const list = await handler(new Request("https://marketplace.test/v1/admin/provider-proposals", {
      headers: { authorization: "Bearer signed-token" },
    }));
    const decision = await handler(request(
      "/v1/admin/provider-proposals/55555555-5555-4555-8555-555555555555/decision",
      { decision: "needs_changes", note: "Please add current terms." },
    ));
    expect(list.status).toBe(200);
    expect(await list.json()).toMatchObject({ data: { proposals: [{ status: "pending_review" }] } });
    expect(decision.status).toBe(200);
    expect(providerCatalog.decideProposal).toHaveBeenCalledWith(expect.objectContaining({
      actorAccountId: accountId,
      proposalId: "55555555-5555-4555-8555-555555555555",
      decision: "needs_changes",
      note: "Please add current terms.",
    }));
  });
});
