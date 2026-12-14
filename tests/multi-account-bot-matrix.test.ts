import { describe, expect, it } from "vitest";
import { InMemoryMarketplaceAdapter } from "../packages/simulation-engine/src/local-marketplace-journey.js";

/**
 * Multi-actor bot matrix. This suite is intentionally local and non-persistent:
 * it exercises the same command-port contract without touching the shared E2E
 * Neon branch or production-derived rows.
 */
describe("multi-account bot acceptance matrix", () => {
  const runId = "bots-matrix-20261214";
  const occurredAt = "2026-12-14T10:00:00.000Z";

  function actors(adapter: InMemoryMarketplaceAdapter) {
    return [
      adapter.provisionSyntheticAccount(`sim:${runId}:acct:0001`, "bot_owner"),
      adapter.provisionSyntheticAccount(`sim:${runId}:acct:0002`, "bot_requester"),
      adapter.provisionSyntheticAccount(`sim:${runId}:acct:0003`, "bot_counterparty"),
      adapter.provisionSyntheticAccount(`sim:${runId}:acct:0004`, "bot_observer"),
      adapter.provisionSyntheticAccount(`sim:${runId}:acct:0005`, "bot_second_owner"),
    ];
  }

  it("runs parallel independent bot journeys and preserves actor/record isolation", async () => {
    const adapter = new InMemoryMarketplaceAdapter(runId, occurredAt, 100);
    const [owner, requester, counterparty, observer, secondOwner] = actors(adapter);

    const [offerA, offerB] = await Promise.all([
      adapter.createOffer({ actorAccountId: owner!.id, idempotencyKey: "offer-owner-a-001", programId: "program-a", title: "Synthetic referral A" }),
      adapter.createOffer({ actorAccountId: secondOwner!.id, idempotencyKey: "offer-owner-b-001", programId: "program-b", title: "Synthetic referral B" }),
    ]);
    await Promise.all([
      adapter.publishOffer({ actorAccountId: owner!.id, idempotencyKey: "publish-owner-a-001", entityId: offerA }),
      adapter.publishOffer({ actorAccountId: secondOwner!.id, idempotencyKey: "publish-owner-b-001", entityId: offerB }),
    ]);

    const visible = await adapter.listActiveOffers({ limit: 50, offset: 0 });
    expect(new Set(visible.map(item => item.id))).toEqual(new Set([offerA, offerB]));

    const [exchangeA, exchangeB] = await Promise.all([
      adapter.requestExchange({ actorAccountId: requester!.id, idempotencyKey: "request-bot-a-001", entityId: offerA }),
      adapter.requestExchange({ actorAccountId: counterparty!.id, idempotencyKey: "request-bot-b-001", entityId: offerB }),
    ]);

    await expect(adapter.requestExchange({
      actorAccountId: owner!.id, idempotencyKey: "request-own-offer-001", entityId: offerA,
    })).rejects.toThrow(/own offer/);
    await expect(adapter.acceptExchange({
      actorAccountId: observer!.id, idempotencyKey: "accept-not-owner-001", entityId: exchangeA,
    })).rejects.toThrow(/Only the offer owner/);

    await Promise.all([
      adapter.acceptExchange({ actorAccountId: owner!.id, idempotencyKey: "accept-owner-a-001", entityId: exchangeA }),
      adapter.acceptExchange({ actorAccountId: secondOwner!.id, idempotencyKey: "accept-owner-b-001", entityId: exchangeB }),
    ]);
    await Promise.all([
      adapter.startExchange({ actorAccountId: requester!.id, idempotencyKey: "start-requester-a-001", entityId: exchangeA }),
      adapter.startExchange({ actorAccountId: counterparty!.id, idempotencyKey: "start-requester-b-001", entityId: exchangeB }),
    ]);
    await Promise.all([
      adapter.confirmExchangeCompletion({ actorAccountId: owner!.id, idempotencyKey: "complete-owner-a-001", entityId: exchangeA }),
      adapter.confirmExchangeCompletion({ actorAccountId: counterparty!.id, idempotencyKey: "complete-owner-b-001", entityId: exchangeB }),
    ]);

    expect(adapter.exchanges.get(exchangeA)?.status).toBe("completed");
    expect(adapter.exchanges.get(exchangeB)?.status).toBe("completed");
    expect(adapter.offers.get(offerA)?.ownerAccountId).toBe(owner!.id);
    expect(adapter.offers.get(offerB)?.ownerAccountId).toBe(secondOwner!.id);
    expect(adapter.exchanges.get(exchangeA)?.requesterAccountId).toBe(requester!.id);
    expect(adapter.exchanges.get(exchangeB)?.requesterAccountId).toBe(counterparty!.id);
    expect(adapter.events).toHaveLength(12);
    expect(adapter.events.every(event => event.runId === runId)).toBe(true);
    expect(new Set(adapter.events.map(event => event.id)).size).toBe(adapter.events.length);
    expect(adapter.executedCommandCount).toBe(12);
  });

  it("rejects foreign-run actors, duplicate synthetic identities and cross-owner lifecycle actions", async () => {
    const adapter = new InMemoryMarketplaceAdapter(runId, occurredAt);
    const [owner, requester, , observer] = actors(adapter);

    expect(() => adapter.provisionSyntheticAccount("sim:other-run:acct:0001", "foreign_bot"))
      .toThrow(/belong to this run/);
    expect(() => adapter.provisionSyntheticAccount(`sim:${runId}:acct:0001`, "duplicate_bot"))
      .toThrow(/already exists/);

    const offer = await adapter.createOffer({
      actorAccountId: owner!.id, idempotencyKey: "foreign-owner-offer-001",
      programId: "program", title: "Ownership boundary offer",
    });
    await adapter.publishOffer({ actorAccountId: owner!.id, idempotencyKey: "foreign-owner-publish-001", entityId: offer });
    const exchange = await adapter.requestExchange({
      actorAccountId: requester!.id, idempotencyKey: "foreign-owner-request-001", entityId: offer,
    });

    await expect(adapter.publishOffer({
      actorAccountId: requester!.id, idempotencyKey: "foreign-publish-001", entityId: offer,
    })).rejects.toThrow(/Only the owner/);
    await expect(adapter.startExchange({
      actorAccountId: observer!.id, idempotencyKey: "foreign-start-001", entityId: exchange,
    })).rejects.toThrow(/Only the requester/);
  });

  it("isolates idempotency keys per actor and rejects altered retries", async () => {
    const adapter = new InMemoryMarketplaceAdapter(runId, occurredAt);
    const [owner, requester] = actors(adapter);
    const ownerInput = {
      actorAccountId: owner!.id, idempotencyKey: "shared-key-0001",
      programId: "program", title: "Owner offer",
    };
    const requesterInput = {
      actorAccountId: requester!.id, idempotencyKey: "shared-key-0001",
      programId: "program", title: "Requester offer",
    };

    const ownerOffer = await adapter.createOffer(ownerInput);
    const requesterOffer = await adapter.createOffer(requesterInput);
    expect(ownerOffer).not.toBe(requesterOffer);
    expect(await adapter.createOffer(ownerInput)).toBe(ownerOffer);
    await expect(adapter.createOffer({ ...ownerInput, title: "Tampered retry" }))
      .rejects.toThrow(/Idempotency key reused/);
    expect(adapter.offers.size).toBe(2);
  });
});
