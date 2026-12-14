import { describe, expect, it } from "vitest";
import { createSimulationRunManifest, transitionSimulationRun } from "../packages/simulation-engine/src/simulation-run-manifest.js";
import { executeLocalMarketplaceJourney, InMemoryMarketplaceAdapter } from "../packages/simulation-engine/src/local-marketplace-journey.js";

const config = {
  runId: "journey-local-001",
  seed: 20261213,
  scenario: "organic_control",
  scenarioVersion: "1.0.0",
  environment: "local" as const,
  accountCount: 10,
  maxActions: 100,
  maxConcurrency: 2,
  simulatedDurationHours: 24,
  asOf: "2026-12-13T10:00:00.000Z",
  dryRun: true as const,
};
const createdAt = "2026-12-13T10:01:00.000Z";
const occurredAt = "2026-12-13T10:02:00.000Z";

function completedManifest() {
  const draft = createSimulationRunManifest(config, createdAt);
  const validated = transitionSimulationRun(draft, "validated", createdAt);
  const running = transitionSimulationRun(validated, "running", createdAt);
  return transitionSimulationRun(running, "completed", createdAt);
}

describe("local Marketplace journey adapter", () => {
  it("executes a complete offer-to-completion journey without persistence", async () => {
    const result = await executeLocalMarketplaceJourney({
      manifest: completedManifest(),
      occurredAt,
      programId: "synthetic-program-fixture",
    });
    expect(result.persisted).toBe(false);
    expect(result.accounts).toHaveLength(2);
    expect(result.accounts.every(account => account.synthetic && account.runId === config.runId)).toBe(true);
    expect(result.offer.status).toBe("active");
    expect(result.exchange.status).toBe("completed");
    expect(result.commandCount).toBe(6);
    expect(result.events.map(event => event.type)).toEqual([
      "referral_offer.created",
      "referral_offer.published",
      "exchange.requested",
      "exchange.accepted",
      "exchange.started",
      "exchange.completed",
    ]);
    expect(result.events.every(event => event.runId === config.runId)).toBe(true);
  });

  it("rejects cross-run synthetic identities and non-synthetic actors", async () => {
    const adapter = new InMemoryMarketplaceAdapter(config.runId, occurredAt);
    expect(() => adapter.provisionSyntheticAccount("sim:another-run:acct:0001", "other")).toThrow(/belong to this run/);
    await expect(adapter.createOffer({
      actorAccountId: "human-account-id",
      idempotencyKey: "create-offer-0001",
      programId: "fixture",
      title: "Test offer",
    })).rejects.toThrow(/outside this run/);
  });

  it("enforces ownership and lifecycle transitions", async () => {
    const adapter = new InMemoryMarketplaceAdapter(config.runId, occurredAt);
    const owner = adapter.provisionSyntheticAccount("sim:journey-local-001:acct:0001", "owner");
    const requester = adapter.provisionSyntheticAccount("sim:journey-local-001:acct:0002", "requester");
    const offerId = await adapter.createOffer({
      actorAccountId: owner.id, idempotencyKey: "create-offer-0001",
      programId: "fixture", title: "Local offer",
    });
    await expect(adapter.acceptExchange({
      actorAccountId: requester.id, idempotencyKey: "accept-before-request",
      entityId: "missing-exchange",
    })).rejects.toThrow();
    await adapter.publishOffer({
      actorAccountId: owner.id, idempotencyKey: "publish-offer-0001", entityId: offerId,
    });
    await expect(adapter.requestExchange({
      actorAccountId: owner.id, idempotencyKey: "request-own-offer-0001", entityId: offerId,
    })).rejects.toThrow(/own offer/);
  });

  it("makes commands idempotent and rejects key reuse with a different payload", async () => {
    const adapter = new InMemoryMarketplaceAdapter(config.runId, occurredAt);
    const owner = adapter.provisionSyntheticAccount("sim:journey-local-001:acct:0001", "owner");
    const input = {
      actorAccountId: owner.id,
      idempotencyKey: "create-offer-0001",
      programId: "fixture",
      title: "Local offer",
    };
    const first = await adapter.createOffer(input);
    const retry = await adapter.createOffer(input);
    expect(retry).toBe(first);
    expect(adapter.offers.size).toBe(1);
    await expect(adapter.createOffer({ ...input, title: "Different offer" })).rejects.toThrow(/Idempotency key reused/);
  });

  it("enforces command budgets and only accepts completed local manifests", async () => {
    const adapter = new InMemoryMarketplaceAdapter(config.runId, occurredAt, 1);
    const owner = adapter.provisionSyntheticAccount("sim:journey-local-001:acct:0001", "owner");
    await adapter.createOffer({
      actorAccountId: owner.id, idempotencyKey: "create-offer-0001",
      programId: "fixture", title: "Local offer",
    });
    await expect(adapter.publishOffer({
      actorAccountId: owner.id, idempotencyKey: "publish-offer-0001",
      entityId: "sim:journey-local-001:offer:00001",
    })).rejects.toThrow(/budget exhausted/);

    const draft = createSimulationRunManifest(config, createdAt);
    await expect(executeLocalMarketplaceJourney({
      manifest: draft, occurredAt, programId: "fixture",
    })).rejects.toThrow(/completed/);
  });
});
