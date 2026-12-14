import { describe, expect, it } from "vitest";
import { InMemoryMarketplaceAdapter } from "../packages/simulation-engine/src/local-marketplace-journey.js";

describe("multi-account lifecycle edge cases", () => {
  const runId = "bots-lifecycle-20261214";
  const actors = (adapter: InMemoryMarketplaceAdapter) => ({
    owner: adapter.provisionSyntheticAccount(`sim:${runId}:acct:owner`, "owner"),
    requester: adapter.provisionSyntheticAccount(`sim:${runId}:acct:requester`, "requester"),
    outsider: adapter.provisionSyntheticAccount(`sim:${runId}:acct:outsider`, "outsider"),
  });

  it("pauses and closes only by the owner; paused/closed offers disappear from discovery", async () => {
    const adapter = new InMemoryMarketplaceAdapter(runId, "2026-12-14T10:00:00.000Z");
    const { owner, requester, outsider } = actors(adapter);
    const offer = await adapter.createOffer({ actorAccountId: owner.id, idempotencyKey: "create-offer-01", programId: "p1", title: "Test offer" });
    await adapter.publishOffer({ actorAccountId: owner.id, idempotencyKey: "publish-offer-01", entityId: offer });

    await expect(adapter.pauseOffer({ actorAccountId: outsider.id, idempotencyKey: "pause-foreign-01", entityId: offer })).rejects.toThrow(/Only the owner/);
    await adapter.pauseOffer({ actorAccountId: owner.id, idempotencyKey: "pause-owner-01", entityId: offer });
    expect(adapter.offers.get(offer)?.status).toBe("draft");
    expect(await adapter.listActiveOffers({ limit: 10, offset: 0 })).toHaveLength(0);
    await expect(adapter.requestExchange({ actorAccountId: requester.id, idempotencyKey: "request-paused-01", entityId: offer })).rejects.toThrow(/active offer/);

    await adapter.publishOffer({ actorAccountId: owner.id, idempotencyKey: "republish-offer-01", entityId: offer });
    await adapter.closeOffer({ actorAccountId: owner.id, idempotencyKey: "close-owner-01", entityId: offer });
    expect(adapter.offers.get(offer)?.status).toBe("closed");
    expect(await adapter.listActiveOffers({ limit: 10, offset: 0 })).toHaveLength(0);
    await expect(adapter.closeOffer({ actorAccountId: owner.id, idempotencyKey: "close-again-01", entityId: offer })).rejects.toThrow(/Only the owner/);
  });

  it("allows participants to cancel pending exchanges and dispute in-progress exchanges", async () => {
    const adapter = new InMemoryMarketplaceAdapter(runId, "2026-12-14T10:00:00.000Z");
    const { owner, requester, outsider } = actors(adapter);
    const offer = await adapter.createOffer({ actorAccountId: owner.id, idempotencyKey: "create-offer-02", programId: "p1", title: "Test offer" });
    await adapter.publishOffer({ actorAccountId: owner.id, idempotencyKey: "publish-offer-02", entityId: offer });

    const cancelled = await adapter.requestExchange({ actorAccountId: requester.id, idempotencyKey: "request-cancel-01", entityId: offer });
    await expect(adapter.cancelExchange({ actorAccountId: outsider.id, idempotencyKey: "cancel-outsider-01", entityId: cancelled })).rejects.toThrow(/participant/);
    await adapter.cancelExchange({ actorAccountId: requester.id, idempotencyKey: "cancel-requester-01", entityId: cancelled });
    expect(adapter.exchanges.get(cancelled)?.status).toBe("cancelled");

    const disputed = await adapter.requestExchange({ actorAccountId: requester.id, idempotencyKey: "request-dispute-01", entityId: offer });
    await adapter.acceptExchange({ actorAccountId: owner.id, idempotencyKey: "accept-dispute-01", entityId: disputed });
    await adapter.startExchange({ actorAccountId: requester.id, idempotencyKey: "start-dispute-01", entityId: disputed });
    await expect(adapter.disputeExchange({ actorAccountId: outsider.id, idempotencyKey: "dispute-outsider-01", entityId: disputed })).rejects.toThrow(/participant/);
    await adapter.disputeExchange({ actorAccountId: owner.id, idempotencyKey: "dispute-owner-01", entityId: disputed });
    expect(adapter.exchanges.get(disputed)?.status).toBe("disputed");
    await expect(adapter.confirmExchangeCompletion({ actorAccountId: requester.id, idempotencyKey: "complete-disputed-01", entityId: disputed })).rejects.toThrow(/in-progress/);
    expect(adapter.events.map(event => event.type)).toContain("exchange.disputed");
  });
});
