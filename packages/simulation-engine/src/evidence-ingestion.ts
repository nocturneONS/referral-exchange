import { createHash } from "node:crypto";
import type { EventIngestionInput, EventRegistry, EventSource, IngestResult } from "./event-registry.js";
export const EVIDENCE_INGESTION_VERSION = "0.2.0" as const;
export interface EvidenceDeliveryRequest {
  credential: string; payload: unknown; deliveryId: string;
  /** Present for HMAC ingress; rawBody must be the exact UTF-8 request body before JSON parsing. */
  sourceId?: string; timestamp?: string; nonce?: string; rawBody?: string;
}
export interface AuthenticatedEvidenceSource {
  sourceId: string; source: EventSource; active: boolean;
  allowedEventTypes: readonly { eventType: string; eventVersion: number }[];
}
/** Must be implemented by trusted server code (HMAC/mTLS/platform identity); never read identity from payload. */
export interface EvidenceSourceAuthenticator { authenticate(request: EvidenceDeliveryRequest): AuthenticatedEvidenceSource | null }
export interface AsyncEvidenceSourceAuthenticator { authenticate(request: EvidenceDeliveryRequest): Promise<AuthenticatedEvidenceSource | null> }
export interface NormalizedSourceEvidence {
  sourceRecordId: string; eventType: string; eventVersion: number; occurredAt: string;
  subjectReference: string; actorId?: string; derivedFromEventIds?: string[]; correctsEventId?: string;
  canonicalEvidence: Record<string, string | number | boolean | null>;
}
export interface EvidenceSourceNormalizer { normalize(payload: unknown): NormalizedSourceEvidence }
export interface EvidenceSubjectResolver { resolve(sourceId: string, subjectReference: string): string | null }
export interface AsyncEvidenceSubjectResolver { resolve(sourceId: string, subjectReference: string): Promise<string | null> }
export interface EvidenceIngestionDependencies {
  registry: Pick<EventRegistry, "ingest">; authenticator: EvidenceSourceAuthenticator;
  normalizerFor(sourceId: string): EvidenceSourceNormalizer | null; subjectResolver: EvidenceSubjectResolver;
}
export interface AsyncEvidenceIngestionDependencies extends Omit<EvidenceIngestionDependencies, "registry" | "authenticator" | "subjectResolver"> {
  authenticator: EvidenceSourceAuthenticator | AsyncEvidenceSourceAuthenticator;
  subjectResolver: EvidenceSubjectResolver | AsyncEvidenceSubjectResolver;
  registry: { ingest(input: EventIngestionInput): Promise<IngestResult> };
}
export interface EvidenceIngestionResult { sourceId: string; source: EventSource; result: IngestResult; payloadDigest: string }
function required(value: unknown, field: string): asserts value is string {
  if (typeof value !== "string" || !value.trim()) throw new Error(field + " is required");
}
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "undefined";
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  const record = value as Record<string, unknown>;
  return "{" + Object.keys(record).sort().map(key => JSON.stringify(key) + ":" + canonicalJson(record[key])).join(",") + "}";
}
function validateCanonicalEvidence(value: unknown): asserts value is Record<string, string | number | boolean | null> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("canonicalEvidence must be an object");
  for (const [key, item] of Object.entries(value)) {
    required(key, "canonicalEvidence key");
    if (!(item === null || typeof item === "string" || typeof item === "boolean" || (typeof item === "number" && Number.isFinite(item)))) throw new Error("canonicalEvidence contains an unsupported value");
  }
}
function prepareAuthenticatedEvidence(
  dependencies: Omit<EvidenceIngestionDependencies, "registry">,
  request: EvidenceDeliveryRequest,
  authenticatedSource?: AuthenticatedEvidenceSource,
  normalizedEvidence?: NormalizedSourceEvidence,
): { source: AuthenticatedEvidenceSource; input: EventIngestionInput; payloadDigest: string } {
  if (!dependencies || !request || typeof request !== "object") throw new Error("Ingestion dependencies and request are required");
  required(request.deliveryId, "deliveryId"); required(request.credential, "credential");
  const source = authenticatedSource ?? dependencies.authenticator.authenticate(request);
  if (!source || source.active !== true) throw new Error("Evidence source is not authenticated or active");
  required(source.sourceId, "authenticated sourceId");
  if (!["platform", "provider", "moderator", "migration"].includes(source.source)) throw new Error("Authenticated source has an invalid source type");
  if (!Array.isArray(source.allowedEventTypes)) throw new Error("Authenticated source event allow-list is invalid");
  const normalizer = dependencies.normalizerFor(source.sourceId);
  if (!normalizer) throw new Error("No normalizer configured for authenticated source");
  const normalized = normalizedEvidence ?? normalizer.normalize(request.payload);
  if (!normalized || typeof normalized !== "object") throw new Error("Normalizer returned invalid evidence");
  required(normalized.sourceRecordId, "sourceRecordId"); required(normalized.eventType, "eventType"); required(normalized.subjectReference, "subjectReference");
  if (!Number.isInteger(normalized.eventVersion) || normalized.eventVersion < 1) throw new Error("eventVersion must be a positive integer");
  if (!source.allowedEventTypes.some(item => item.eventType === normalized.eventType && item.eventVersion === normalized.eventVersion)) throw new Error("Authenticated source is not allowed to emit this event type/version");
  validateCanonicalEvidence(normalized.canonicalEvidence);
  if (normalized.derivedFromEventIds !== undefined && (!Array.isArray(normalized.derivedFromEventIds) || normalized.derivedFromEventIds.some(id => typeof id !== "string" || !id.trim()))) throw new Error("derivedFromEventIds must contain nonblank event IDs");
  if (normalized.actorId !== undefined) required(normalized.actorId, "actorId");
  if (normalized.correctsEventId !== undefined) required(normalized.correctsEventId, "correctsEventId");
  const subjectId = dependencies.subjectResolver.resolve(source.sourceId, normalized.subjectReference);
  required(subjectId, "resolved subjectId");
  const payloadDigest = "sha256:" + createHash("sha256").update(canonicalJson({
    eventType: normalized.eventType, eventVersion: normalized.eventVersion, occurredAt: normalized.occurredAt,
    subjectReference: normalized.subjectReference, canonicalEvidence: normalized.canonicalEvidence,
  })).digest("hex");
  const input: EventIngestionInput = {
    subjectId, ...(normalized.actorId ? { actorId: normalized.actorId } : {}),
    eventType: normalized.eventType, eventVersion: normalized.eventVersion, occurredAt: normalized.occurredAt,
    source: source.source, sourceId: source.sourceId, sourceRecordId: normalized.sourceRecordId,
    idempotencyKey: request.deliveryId, payloadDigest,
    ...(normalized.derivedFromEventIds ? { derivedFromEventIds: [...normalized.derivedFromEventIds] } : {}),
    ...(normalized.correctsEventId ? { correctsEventId: normalized.correctsEventId } : {}),
  };
  return { source, input, payloadDigest };
}
/** Synchronous variant for the in-memory EventRegistry reference model. */
export function ingestAuthenticatedEvidence(dependencies: EvidenceIngestionDependencies, request: EvidenceDeliveryRequest): EvidenceIngestionResult {
  const prepared = prepareAuthenticatedEvidence(dependencies, request);
  return { sourceId: prepared.source.sourceId, source: prepared.source.source, result: dependencies.registry.ingest(prepared.input), payloadDigest: prepared.payloadDigest };
}
/** Durable variant; accepts PostgresEventStore or another asynchronous EventRegistry-compatible sink. */
export async function ingestAuthenticatedEvidenceAsync(dependencies: AsyncEvidenceIngestionDependencies, request: EvidenceDeliveryRequest): Promise<EvidenceIngestionResult> {
  const authenticated = await dependencies.authenticator.authenticate(request);
  if (!authenticated || authenticated.active !== true) throw new Error("Evidence source is not authenticated or active");
  const normalizer = dependencies.normalizerFor(authenticated.sourceId);
  if (!normalizer) throw new Error("No normalizer configured for authenticated source");
  const normalized = normalizer.normalize(request.payload);
  if (!normalized || typeof normalized !== "object") throw new Error("Normalizer returned invalid evidence");
  const resolvedSubjectId = await dependencies.subjectResolver.resolve(authenticated.sourceId, normalized.subjectReference);
  required(resolvedSubjectId, "resolved subjectId");
  const prepared = prepareAuthenticatedEvidence({
    ...dependencies,
    subjectResolver: { resolve: () => resolvedSubjectId },
    authenticator: { authenticate: () => authenticated },
  }, request, authenticated, normalized);
  const result = await dependencies.registry.ingest(prepared.input);
  return { sourceId: prepared.source.sourceId, source: prepared.source.source, result, payloadDigest: prepared.payloadDigest };
}
