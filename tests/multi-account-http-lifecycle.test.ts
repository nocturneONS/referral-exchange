import { describe, expect, it, vi } from "vitest";
import { createMarketplaceApiHandler } from "../packages/simulation-engine/src/marketplace-http-api.js";
import type { PostgresMarketplaceService } from "../packages/simulation-engine/src/postgres-marketplace-service.js";

const ownerId = "11111111-1111-4111-8111-111111111111";
const requesterId = "22222222-2222-4222-8222-222222222222";
const offerId = "33333333-3333-4333-8333-333333333333";
const exchangeId = "44444444-4444-4444-8444-444444444444";
const ownerIdentity = {
  authProvider: "test-issuer", subjectId: "bot-owner-subject",
  handle: "bot_owner", displayName: "Bot Owner",
};
const requesterIdentity = {
  authProvider: "test-issuer", subjectId: "bot-requester-subject",
  handle: "bot_requester", displayName: "Bot Requester",
};

function makeRequest(path: string, token: string, sequence: number, body: unknown = {}) {
  return new Request("https://marketplace.test" + path, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "idempotency-key": `multi-actor-http-${sequence.toString().padStart(4, "0")}`,
    },
    body: JSON.stringify(body),
  });
}

describe("multi-account HTTP lifecycle contract", () => {
  it("keeps ownership and participant identity intact across a complete two-bot journey", async () => {
    const identityByToken = new Map([
      ["owner-token", ownerIdentity],
      ["requester-token", requesterIdentity],
    ]);
    const accountBySubject = new Map([
      [ownerIdentity.subjectId, ownerId],
      [requesterIdentity.subjectId, requesterId],
    ]);
    const service = {
      provisionAccount: vi.fn(async ({ verifiedSubjectId }: { verifiedSubjectId: string }) => {
        const id = accountBySubject.get(verifiedSubjectId);
        if (!id) throw new Error("unknown synthetic actor");
        return id;
      }),
      createOffer: vi.fn().mockResolvedValue(offerId),
      publishOffer: vi.fn().mockResolvedValue(offerId),
      pauseOffer: vi.fn().mockResolvedValue(offerId),
      closeOffer: vi.fn().mockResolvedValue(offerId),
      updateOffer: vi.fn().mockResolvedValue(offerId),
      listActiveOffers: vi.fn().mockResolvedValue([]),
      listMyExchanges: vi.fn().mockResolvedValue([]),
      listMyOffers: vi.fn().mockResolvedValue([]),
      getReferralForExchange: vi.fn().mockResolvedValue(null),
      requestExchange: vi.fn().mockResolvedValue(exchangeId),
      acceptExchange: vi.fn().mockResolvedValue(exchangeId),
      startExchange: vi.fn().mockResolvedValue(exchangeId),
      confirmExchangeCompletion: vi.fn().mockResolvedValue(exchangeId),
      cancelExchange: vi.fn().mockResolvedValue(exchangeId),
      disputeExchange: vi.fn().mockResolvedValue(exchangeId),
      isMarketplaceAdmin: vi.fn().mockResolvedValue(false),
      getAbuseAdminOverview: vi.fn().mockResolvedValue({}),
      listAbuseRiskAccounts: vi.fn().mockResolvedValue([]),
      updateAbuseRiskConfig: vi.fn(),
      reviewAbuseAccount: vi.fn(),
      listAbuseRiskHistory: vi.fn().mockResolvedValue([]),
      listAbuseAdminAuditLog: vi.fn().mockResolvedValue([]),
    };
    const authenticator = {
      verifyAuthorizationHeader: vi.fn(async (header: string) => {
        const token = header.replace(/^Bearer\\s+/i, "");
        const identity = identityByToken.get(token);
        if (!identity) throw new Error("unknown test token");
        return identity;
      }),
    };
    const handler = createMarketplaceApiHandler({
      service: service as unknown as PostgresMarketplaceService,
      authenticator,
    });

    const create = await handler(makeRequest("/v1/offers", "owner-token", 1, {
      programId: "program-test", marketVariantId: "market-pl",
      title: "Synthetic bot offer", description: "Run-scoped test fixture",
    }));
    expect(create.status).toBe(201);
    expect(service.createOffer).toHaveBeenCalledWith(expect.objectContaining({
      actorAccountId: ownerId, idempotencyKey: "multi-actor-http-0001",
    }));

    const publish = await handler(makeRequest(`/v1/offers/${offerId}/publish`, "owner-token", 2));
    expect(publish.status).toBe(200);
    expect(service.publishOffer).toHaveBeenCalledWith({
      actorAccountId: ownerId, idempotencyKey: "multi-actor-http-0002", entityId: offerId,
    });

    const requestExchange = await handler(makeRequest(`/v1/offers/${offerId}/exchanges`, "requester-token", 3));
    expect(requestExchange.status).toBe(201);
    expect(service.requestExchange).toHaveBeenCalledWith({
      actorAccountId: requesterId, idempotencyKey: "multi-actor-http-0003", entityId: offerId,
    });

    const accept = await handler(makeRequest(`/v1/exchanges/${exchangeId}/accept`, "owner-token", 4));
    const start = await handler(makeRequest(`/v1/exchanges/${exchangeId}/start`, "requester-token", 5));
    const complete = await handler(makeRequest(`/v1/exchanges/${exchangeId}/confirm-completion`, "owner-token", 6));
    expect([accept.status, start.status, complete.status]).toEqual([200, 200, 200]);
    expect(service.acceptExchange).toHaveBeenCalledWith({
      actorAccountId: ownerId, idempotencyKey: "multi-actor-http-0004", entityId: exchangeId,
    });
    expect(service.startExchange).toHaveBeenCalledWith({
      actorAccountId: requesterId, idempotencyKey: "multi-actor-http-0005", entityId: exchangeId,
    });
    expect(service.confirmExchangeCompletion).toHaveBeenCalledWith({
      actorAccountId: ownerId, idempotencyKey: "multi-actor-http-0006", entityId: exchangeId,
    });

    const pause = await handler(makeRequest(`/v1/offers/${offerId}/pause`, "owner-token", 7));
    const close = await handler(makeRequest(`/v1/offers/${offerId}/close`, "owner-token", 8));
    expect([pause.status, close.status]).toEqual([200, 200]);
    expect(service.pauseOffer).toHaveBeenCalledWith({
      actorAccountId: ownerId, idempotencyKey: "multi-actor-http-0007", entityId: offerId,
    });
    expect(service.closeOffer).toHaveBeenCalledWith({
      actorAccountId: ownerId, idempotencyKey: "multi-actor-http-0008", entityId: offerId,
    });
  });

  it("rejects unknown identities before any marketplace mutation", async () => {
    const service = {
      provisionAccount: vi.fn(),
      createOffer: vi.fn(),
      publishOffer: vi.fn(),
      pauseOffer: vi.fn(),
      closeOffer: vi.fn(),
      updateOffer: vi.fn(),
      listActiveOffers: vi.fn(),
      listMyExchanges: vi.fn(),
      listMyOffers: vi.fn(),
      getReferralForExchange: vi.fn(),
      requestExchange: vi.fn(),
      acceptExchange: vi.fn(),
      startExchange: vi.fn(),
      confirmExchangeCompletion: vi.fn(),
      cancelExchange: vi.fn(),
      disputeExchange: vi.fn(),
      isMarketplaceAdmin: vi.fn(),
      getAbuseAdminOverview: vi.fn(),
      listAbuseRiskAccounts: vi.fn(),
      updateAbuseRiskConfig: vi.fn(),
      reviewAbuseAccount: vi.fn(),
      listAbuseRiskHistory: vi.fn(),
      listAbuseAdminAuditLog: vi.fn(),
    };
    const handler = createMarketplaceApiHandler({
      service: service as unknown as PostgresMarketplaceService,
      authenticator: { verifyAuthorizationHeader: vi.fn().mockRejectedValue(new Error("invalid token")) },
    });
    const response = await handler(makeRequest("/v1/offers", "forged-token", 9, {
      programId: "program-test", marketVariantId: "market-pl", title: "Must not exist",
    }));
    expect(response.status).toBe(401);
    expect(service.provisionAccount).not.toHaveBeenCalled();
    expect(service.createOffer).not.toHaveBeenCalled();
  });
});
