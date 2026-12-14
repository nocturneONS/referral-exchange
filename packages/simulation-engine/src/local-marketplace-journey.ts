import type { SimulationRunManifest } from "./simulation-run-manifest.js";

export type LocalOfferStatus = "draft" | "active" | "closed";
export type LocalExchangeStatus = "requested" | "accepted" | "in_progress" | "completed" | "cancelled" | "disputed";

export interface LocalMarketplaceAccount {
  id: string;
  runId: string;
  synthetic: true;
  handle: string;
}

export interface LocalMarketplaceOffer {
  id: string;
  ownerAccountId: string;
  title: string;
  programId: string;
  status: LocalOfferStatus;
}

export interface LocalMarketplaceExchange {
  id: string;
  offerId: string;
  requesterAccountId: string;
  ownerAccountId: string;
  status: LocalExchangeStatus;
}

export interface LocalMarketplaceEvent {
  id: string;
  runId: string;
  sequence: number;
  actorAccountId: string;
  aggregateId: string;
  type: string;
  occurredAt: string;
}

export interface LocalMarketplacePort {
  createOffer(input: { actorAccountId: string; idempotencyKey: string; programId: string; title: string }): Promise<string>;
  publishOffer(input: { actorAccountId: string; idempotencyKey: string; entityId: string }): Promise<string>;
  listActiveOffers(input: { limit: number; offset: number }): Promise<LocalMarketplaceOffer[]>;
  requestExchange(input: { actorAccountId: string; idempotencyKey: string; entityId: string }): Promise<string>;
  acceptExchange(input: { actorAccountId: string; idempotencyKey: string; entityId: string }): Promise<string>;
  startExchange(input: { actorAccountId: string; idempotencyKey: string; entityId: string }): Promise<string>;
  confirmExchangeCompletion(input: { actorAccountId: string; idempotencyKey: string; entityId: string }): Promise<string>;
}

export interface LocalJourneyResult {
  runId: string;
  manifestDigest: string;
  accounts: LocalMarketplaceAccount[];
  offer: LocalMarketplaceOffer;
  exchange: LocalMarketplaceExchange;
  events: LocalMarketplaceEvent[];
  commandCount: number;
  persisted: false;
}

function requireNonblank(value: string, field: string): void {
  if (typeof value !== "string" || !value.trim()) throw new Error(field + " is required");
}

/**
 * In-memory implementation of the Marketplace command port.
 * It intentionally has no database, network, auth, provider, or filesystem dependency.
 */
export class InMemoryMarketplaceAdapter implements LocalMarketplacePort {
  readonly accounts = new Map<string, LocalMarketplaceAccount>();
  readonly offers = new Map<string, LocalMarketplaceOffer>();
  readonly exchanges = new Map<string, LocalMarketplaceExchange>();
  readonly events: LocalMarketplaceEvent[] = [];
  private readonly idempotency = new Map<string, { fingerprint: string; result: string }>();
  private sequence = 0;
  private commandCount = 0;

  constructor(
    readonly runId: string,
    private readonly occurredAt: string,
    private readonly maxCommands = 5000,
  ) {
    requireNonblank(runId, "runId");
    if (!Number.isFinite(Date.parse(occurredAt))) throw new Error("occurredAt must be a valid timestamp");
    if (!Number.isInteger(maxCommands) || maxCommands < 1 || maxCommands > 5000) throw new Error("maxCommands must be between 1 and 5000");
  }

  provisionSyntheticAccount(id: string, handle: string): LocalMarketplaceAccount {
    requireNonblank(id, "synthetic account id");
    requireNonblank(handle, "handle");
    if (!id.startsWith("sim:" + this.runId + ":acct:")) throw new Error("Synthetic account must belong to this run");
    if (this.accounts.has(id)) throw new Error("Synthetic account already exists");
    const account = Object.freeze({ id, runId: this.runId, synthetic: true as const, handle });
    this.accounts.set(id, account);
    return account;
  }

  private command(actorId: string, key: string, action: string, payload: unknown, operation: () => string): string {
    requireNonblank(actorId, "actorAccountId");
    requireNonblank(key, "idempotencyKey");
    if (key.length < 8 || key.length > 200) throw new Error("idempotencyKey must be 8–200 characters");
    const actor = this.accounts.get(actorId);
    if (!actor || actor.runId !== this.runId || actor.synthetic !== true) throw new Error("Synthetic actor is outside this run");
    const fingerprint = JSON.stringify({ action, payload });
    const mapKey = actorId + ":" + key;
    const previous = this.idempotency.get(mapKey);
    if (previous) {
      if (previous.fingerprint !== fingerprint) throw new Error("Idempotency key reused with different command content");
      return previous.result;
    }
    if (this.commandCount >= this.maxCommands) throw new Error("Simulation command budget exhausted");
    const result = operation();
    this.idempotency.set(mapKey, { fingerprint, result });
    this.commandCount += 1;
    return result;
  }

  private emit(actorAccountId: string, aggregateId: string, type: string): void {
    this.events.push(Object.freeze({
      id: "sim:" + this.runId + ":event:" + String(++this.sequence).padStart(6, "0"),
      runId: this.runId, sequence: this.sequence, actorAccountId, aggregateId, type, occurredAt: this.occurredAt,
    }));
  }

  async createOffer(input: { actorAccountId: string; idempotencyKey: string; programId: string; title: string }): Promise<string> {
    requireNonblank(input.programId, "programId");
    if (input.title.trim().length < 3 || input.title.length > 120) throw new Error("title must be 3–120 characters");
    return this.command(input.actorAccountId, input.idempotencyKey, "create_offer", input, () => {
      const id = "sim:" + this.runId + ":offer:" + String(this.offers.size + 1).padStart(5, "0");
      this.offers.set(id, { id, ownerAccountId: input.actorAccountId, title: input.title.trim(), programId: input.programId, status: "draft" });
      this.emit(input.actorAccountId, id, "referral_offer.created");
      return id;
    });
  }

  async publishOffer(input: { actorAccountId: string; idempotencyKey: string; entityId: string }): Promise<string> {
    return this.command(input.actorAccountId, input.idempotencyKey, "publish_offer", input, () => {
      const offer = this.offers.get(input.entityId);
      if (!offer || offer.ownerAccountId !== input.actorAccountId || offer.status !== "draft") throw new Error("Only the owner can publish a draft offer");
      offer.status = "active";
      this.emit(input.actorAccountId, offer.id, "referral_offer.published");
      return offer.id;
    });
  }

  async listActiveOffers(input: { limit: number; offset: number }): Promise<LocalMarketplaceOffer[]> {
    if (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 50 || !Number.isInteger(input.offset) || input.offset < 0) throw new Error("Invalid offer pagination");
    return [...this.offers.values()].filter(x => x.status === "active").slice(input.offset, input.offset + input.limit).map(x => ({ ...x }));
  }

  async requestExchange(input: { actorAccountId: string; idempotencyKey: string; entityId: string }): Promise<string> {
    return this.command(input.actorAccountId, input.idempotencyKey, "request_exchange", input, () => {
      const offer = this.offers.get(input.entityId);
      if (!offer || offer.status !== "active") throw new Error("An active offer is required");
      if (offer.ownerAccountId === input.actorAccountId) throw new Error("Offer owners cannot request their own offer");
      const id = "sim:" + this.runId + ":exchange:" + String(this.exchanges.size + 1).padStart(5, "0");
      this.exchanges.set(id, { id, offerId: offer.id, requesterAccountId: input.actorAccountId, ownerAccountId: offer.ownerAccountId, status: "requested" });
      this.emit(input.actorAccountId, id, "exchange.requested");
      return id;
    });
  }

  async acceptExchange(input: { actorAccountId: string; idempotencyKey: string; entityId: string }): Promise<string> {
    return this.command(input.actorAccountId, input.idempotencyKey, "accept_exchange", input, () => {
      const exchange = this.exchanges.get(input.entityId);
      if (!exchange || exchange.ownerAccountId !== input.actorAccountId || exchange.status !== "requested") throw new Error("Only the offer owner can accept a requested exchange");
      exchange.status = "accepted";
      this.emit(input.actorAccountId, exchange.id, "exchange.accepted");
      return exchange.id;
    });
  }

  async startExchange(input: { actorAccountId: string; idempotencyKey: string; entityId: string }): Promise<string> {
    return this.command(input.actorAccountId, input.idempotencyKey, "start_exchange", input, () => {
      const exchange = this.exchanges.get(input.entityId);
      if (!exchange || exchange.requesterAccountId !== input.actorAccountId || exchange.status !== "accepted") throw new Error("Only the requester can start an accepted exchange");
      exchange.status = "in_progress";
      this.emit(input.actorAccountId, exchange.id, "exchange.started");
      return exchange.id;
    });
  }

  async confirmExchangeCompletion(input: { actorAccountId: string; idempotencyKey: string; entityId: string }): Promise<string> {
    return this.command(input.actorAccountId, input.idempotencyKey, "confirm_completion", input, () => {
      const exchange = this.exchanges.get(input.entityId);
      if (!exchange || ![exchange.requesterAccountId, exchange.ownerAccountId].includes(input.actorAccountId) || exchange.status !== "in_progress") {
        throw new Error("An exchange participant must confirm an in-progress exchange");
      }
      exchange.status = "completed";
      this.emit(input.actorAccountId, exchange.id, "exchange.completed");
      return exchange.id;
    });
  }


  async pauseOffer(input: { actorAccountId: string; idempotencyKey: string; entityId: string }): Promise<string> {
    return this.command(input.actorAccountId, input.idempotencyKey, "pause_offer", input, () => {
      const offer = this.offers.get(input.entityId);
      if (!offer || offer.ownerAccountId !== input.actorAccountId || offer.status !== "active") throw new Error("Only the owner can pause an active offer");
      offer.status = "draft";
      this.emit(input.actorAccountId, offer.id, "referral_offer.paused");
      return offer.id;
    });
  }

  async closeOffer(input: { actorAccountId: string; idempotencyKey: string; entityId: string }): Promise<string> {
    return this.command(input.actorAccountId, input.idempotencyKey, "close_offer", input, () => {
      const offer = this.offers.get(input.entityId);
      if (!offer || offer.ownerAccountId !== input.actorAccountId || offer.status === "closed") throw new Error("Only the owner can close an open offer");
      offer.status = "closed";
      this.emit(input.actorAccountId, offer.id, "referral_offer.closed");
      return offer.id;
    });
  }

  async cancelExchange(input: { actorAccountId: string; idempotencyKey: string; entityId: string }): Promise<string> {
    return this.command(input.actorAccountId, input.idempotencyKey, "cancel_exchange", input, () => {
      const exchange = this.exchanges.get(input.entityId);
      if (!exchange || ![exchange.requesterAccountId, exchange.ownerAccountId].includes(input.actorAccountId) || !["requested", "accepted"].includes(exchange.status)) {
        throw new Error("Only an exchange participant can cancel a pending exchange");
      }
      exchange.status = "cancelled";
      this.emit(input.actorAccountId, exchange.id, "exchange.cancelled");
      return exchange.id;
    });
  }

  async disputeExchange(input: { actorAccountId: string; idempotencyKey: string; entityId: string }): Promise<string> {
    return this.command(input.actorAccountId, input.idempotencyKey, "dispute_exchange", input, () => {
      const exchange = this.exchanges.get(input.entityId);
      if (!exchange || ![exchange.requesterAccountId, exchange.ownerAccountId].includes(input.actorAccountId) || exchange.status !== "in_progress") {
        throw new Error("Only an exchange participant can dispute an in-progress exchange");
      }
      exchange.status = "disputed";
      this.emit(input.actorAccountId, exchange.id, "exchange.disputed");
      return exchange.id;
    });
  }

  get executedCommandCount(): number { return this.commandCount; }
}

/** Runs a complete offer-to-completion journey using the local Marketplace command port. */
export async function executeLocalMarketplaceJourney(input: {
  manifest: SimulationRunManifest;
  occurredAt: string;
  programId: string;
  maxCommands?: number;
}): Promise<LocalJourneyResult> {
  const { manifest } = input;
  if (manifest.status !== "completed") throw new Error("Only a completed, validated local simulation manifest can start a journey");
  if (manifest.config.environment !== "local" || manifest.config.dryRun !== true) throw new Error("Marketplace journeys are local dry-run only");
  if (manifest.syntheticSubjects.length < 2) throw new Error("At least two synthetic accounts are required");
  const adapter = new InMemoryMarketplaceAdapter(manifest.runId, input.occurredAt, input.maxCommands);
  const [ownerId, requesterId] = manifest.syntheticSubjects;
  const owner = adapter.provisionSyntheticAccount(ownerId!, "sim_owner");
  adapter.provisionSyntheticAccount(requesterId!, "sim_requester");
  const offerId = await adapter.createOffer({ actorAccountId: owner.id, idempotencyKey: "journey-create-offer", programId: input.programId, title: "Simulation Lab test offer" });
  await adapter.publishOffer({ actorAccountId: owner.id, idempotencyKey: "journey-publish-offer", entityId: offerId });
  const [discovered] = await adapter.listActiveOffers({ limit: 10, offset: 0 });
  if (!discovered || discovered.id !== offerId) throw new Error("Published offer was not discoverable");
  const exchangeId = await adapter.requestExchange({ actorAccountId: requesterId!, idempotencyKey: "journey-request-exchange", entityId: offerId });
  await adapter.acceptExchange({ actorAccountId: owner.id, idempotencyKey: "journey-accept-exchange", entityId: exchangeId });
  await adapter.startExchange({ actorAccountId: requesterId!, idempotencyKey: "journey-start-exchange", entityId: exchangeId });
  await adapter.confirmExchangeCompletion({ actorAccountId: owner.id, idempotencyKey: "journey-confirm-completion", entityId: exchangeId });
  const offer = adapter.offers.get(offerId)!;
  const exchange = adapter.exchanges.get(exchangeId)!;
  return {
    runId: manifest.runId,
    manifestDigest: manifest.configDigest,
    accounts: [owner, adapter.accounts.get(requesterId!)!],
    offer: { ...offer },
    exchange: { ...exchange },
    events: [...adapter.events],
    commandCount: adapter.executedCommandCount,
    persisted: false,
  };
}
