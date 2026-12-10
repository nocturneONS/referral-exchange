import { randomUUID } from "node:crypto";
export const EVENT_REGISTRY_VERSION = "1.0.0" as const;
export type EventDomain = "exchange_behavior" | "exchange_integrity" | "referral_integrity" | "account_lifecycle" | "account_integrity";
export type EventSource = "platform" | "provider" | "moderator" | "migration";
export interface EventTypeDefinition { type: string; version: number; domain: EventDomain; correctionAllowed: boolean }
export const EVENT_TYPE_REGISTRY: readonly EventTypeDefinition[] = Object.freeze([
  { type: "exchange.created", version: 1, domain: "exchange_behavior", correctionAllowed: true },
  { type: "exchange.completed", version: 1, domain: "exchange_integrity", correctionAllowed: true },
  { type: "exchange.reversed", version: 1, domain: "exchange_integrity", correctionAllowed: false },
  { type: "referral.attributed", version: 1, domain: "referral_integrity", correctionAllowed: true },
  { type: "account.created", version: 1, domain: "account_lifecycle", correctionAllowed: true },
  { type: "account.verification_changed", version: 1, domain: "account_integrity", correctionAllowed: true },
].map(row => Object.freeze(row))) as readonly EventTypeDefinition[];
export interface EventIngestionInput {
  subjectId: string; actorId?: string; eventType: string; eventVersion: number; occurredAt: string;
  source: EventSource; sourceId?: string; sourceRecordId: string; idempotencyKey: string; derivedFromEventIds?: string[];
  correctsEventId?: string; payloadDigest: string;
}
export interface LedgerEvent extends EventIngestionInput {
  eventId: string; recordedAt: string; domain: EventDomain; schemaVersion: typeof EVENT_REGISTRY_VERSION;
}
export interface IngestResult { event: LedgerEvent; inserted: boolean }
export interface EventRegistryOptions { idFactory?: () => string; clock?: () => string }
const defaultId = () => randomUUID();
const nonblank = (value: string, field: string) => { if (!value.trim()) throw new Error(field + " is required"); };
const validTime = (value: string, field: string) => {
  if (!/^\d{4}-\d{2}-\d{2}T/.test(value) || !Number.isFinite(Date.parse(value))) throw new Error("Invalid " + field);
};
const canonicalInput = (input: EventIngestionInput) => JSON.stringify({
  subjectId: input.subjectId, actorId: input.actorId ?? null, eventType: input.eventType,
  eventVersion: input.eventVersion, occurredAt: input.occurredAt, source: input.source, sourceId: input.sourceId ?? null,
  sourceRecordId: input.sourceRecordId, derivedFromEventIds: [...(input.derivedFromEventIds ?? [])].sort(),
  correctsEventId: input.correctsEventId ?? null, payloadDigest: input.payloadDigest,
});
/** In-memory reference ledger. Production IDs and provenance must be assigned by trusted server ingestion. */
export class EventRegistry {
  private readonly events: LedgerEvent[] = [];
  private readonly byIdempotency = new Map<string, { fingerprint: string; event: LedgerEvent }>();
  private readonly bySourceRecord = new Map<string, LedgerEvent>();
  private readonly idFactory: () => string;
  private readonly clock: () => string;
  constructor(options: EventRegistryOptions = {}) {
    this.idFactory = options.idFactory ?? defaultId;
    this.clock = options.clock ?? (() => new Date().toISOString());
  }
  ingest(input: EventIngestionInput): IngestResult {
    if (!input || typeof input !== "object") throw new Error("Event input is required");
    if (input.derivedFromEventIds !== undefined && (!Array.isArray(input.derivedFromEventIds) || input.derivedFromEventIds.some(id => typeof id !== "string" || !id.trim()))) {
      throw new Error("derivedFromEventIds must be an array of nonblank event IDs");
    }
    if (input.actorId !== undefined && (typeof input.actorId !== "string" || !input.actorId.trim())) throw new Error("actorId must be a nonblank string when provided");
    if (input.sourceId !== undefined && (typeof input.sourceId !== "string" || !input.sourceId.trim())) throw new Error("sourceId must be a nonblank string when provided");
    for (const [field, value] of Object.entries({
      subjectId: input.subjectId, actorId: input.actorId ?? "optional", eventType: input.eventType,
      sourceRecordId: input.sourceRecordId, idempotencyKey: input.idempotencyKey, payloadDigest: input.payloadDigest,
    })) nonblank(value, field);
    validTime(input.occurredAt, "occurredAt");
    if (!Number.isInteger(input.eventVersion) || input.eventVersion < 1) throw new Error("eventVersion must be a positive integer");
    if (!["platform", "provider", "moderator", "migration"].includes(input.source)) throw new Error("Unknown event source");
    const definition = EVENT_TYPE_REGISTRY.find(row => row.type === input.eventType && row.version === input.eventVersion);
    if (!definition) throw new Error("Unknown event type/version: " + input.eventType + "@" + input.eventVersion);
    const sourceScope = input.sourceId ?? input.source;
    const key = sourceScope + ":" + input.idempotencyKey;
    const fingerprint = canonicalInput(input);
    const prior = this.byIdempotency.get(key);
    if (prior) {
      if (prior.fingerprint !== fingerprint) throw new Error("Idempotency key reused with different event content");
      return { event: structuredClone(prior.event), inserted: false };
    }
    const sourceKey = sourceScope + ":" + input.sourceRecordId;
    const duplicateSource = this.bySourceRecord.get(sourceKey);
    if (duplicateSource) {
      const comparable = { ...input, idempotencyKey: duplicateSource.idempotencyKey };
      if (canonicalInput(comparable) !== canonicalInput(duplicateSource)) throw new Error("Source record already ingested with conflicting content");
      this.byIdempotency.set(key, { fingerprint, event: duplicateSource });
      return { event: structuredClone(duplicateSource), inserted: false };
    }
    const dependencies = input.derivedFromEventIds ?? [];
    if (new Set(dependencies).size !== dependencies.length) throw new Error("Duplicate source event dependency");
    for (const dependency of dependencies) {
      const upstream = this.events.find(event => event.eventId === dependency);
      if (!upstream) throw new Error("Unknown source event dependency: " + dependency);
      if (upstream.subjectId !== input.subjectId) throw new Error("Source event dependency belongs to another subject");
    }
    if (input.correctsEventId) {
      const corrected = this.events.find(event => event.eventId === input.correctsEventId);
      if (!corrected) throw new Error("Correction must reference an existing event");
      if (corrected.subjectId !== input.subjectId) throw new Error("Correction target belongs to another subject");
      const correctedDefinition = EVENT_TYPE_REGISTRY.find(row => row.type === corrected.eventType && row.version === corrected.eventVersion);
      if (!correctedDefinition?.correctionAllowed) throw new Error("This event type cannot be corrected");
    }
    const recordedAt = this.clock(); validTime(recordedAt, "recordedAt");
    const event: LedgerEvent = {
      subjectId: input.subjectId,
      ...(input.actorId ? { actorId: input.actorId } : {}),
      eventType: input.eventType,
      eventVersion: input.eventVersion,
      occurredAt: input.occurredAt,
      source: input.source,
      ...(input.sourceId ? { sourceId: input.sourceId } : {}),
      sourceRecordId: input.sourceRecordId,
      idempotencyKey: input.idempotencyKey,
      payloadDigest: input.payloadDigest,
      ...(input.correctsEventId ? { correctsEventId: input.correctsEventId } : {}),
      eventId: this.idFactory(),
      recordedAt,
      domain: definition.domain,
      schemaVersion: EVENT_REGISTRY_VERSION,
      derivedFromEventIds: [...(input.derivedFromEventIds ?? [])],
    };
    nonblank(event.eventId, "generated eventId");
    if (this.events.some(row => row.eventId === event.eventId)) throw new Error("Generated eventId collision");
    this.events.push(event); this.byIdempotency.set(key, { fingerprint, event }); this.bySourceRecord.set(sourceKey, event);
    return { event: structuredClone(event), inserted: true };
  }
  list(): LedgerEvent[] { return this.events.map(event => structuredClone(event)); }
  get(eventId: string): LedgerEvent | undefined {
    const event = this.events.find(row => row.eventId === eventId);
    return event ? structuredClone(event) : undefined;
  }
  get size(): number { return this.events.length; }
}
