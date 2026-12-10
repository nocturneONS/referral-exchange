import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { AuthenticatedEvidenceSource, AsyncEvidenceSourceAuthenticator, EvidenceDeliveryRequest } from "./evidence-ingestion.js";

export interface HmacSourceConfiguration extends AuthenticatedEvidenceSource {
  authMethod: "hmac_sha256";
  secretRef: string;
}
export interface HmacSourceRegistry {
  resolve(sourceId: string): HmacSourceConfiguration | null;
}
export interface HmacSecretResolver {
  resolve(secretRef: string): string | null;
}
export type NonceClaim = "claimed" | "same_delivery" | "conflict";
export interface EvidenceNonceStore {
  claim(input: { sourceId: string; nonce: string; deliveryId: string; requestFingerprint: string; expiresAt: Date }): Promise<NonceClaim>;
}
export interface HmacAuthenticatorOptions {
  registry: HmacSourceRegistry;
  secrets: HmacSecretResolver;
  nonces: EvidenceNonceStore;
  now?: () => number;
  toleranceSeconds?: number;
  nonceTtlSeconds?: number;
  maxBodyBytes?: number;
}
export interface HmacEvidenceDeliveryRequest extends EvidenceDeliveryRequest {
  sourceId: string;
  timestamp: string;
  nonce: string;
  rawBody: string;
}

/**
 * HMAC-SHA256 authenticator for exact HTTP body bytes.
 * credential must be formatted as "sha256=<64 lowercase/uppercase hex chars>".
 * The raw secret is resolved from an external secret manager and never persisted here.
 */
export class HmacEvidenceSourceAuthenticator implements AsyncEvidenceSourceAuthenticator {
  private readonly now: () => number;
  private readonly toleranceSeconds: number;
  private readonly nonceTtlSeconds: number;
  private readonly maxBodyBytes: number;
  constructor(private readonly options: HmacAuthenticatorOptions) {
    this.now = options.now ?? Date.now;
    this.toleranceSeconds = options.toleranceSeconds ?? 300;
    this.nonceTtlSeconds = options.nonceTtlSeconds ?? 600;
    this.maxBodyBytes = options.maxBodyBytes ?? 1_048_576;
    if (!Number.isInteger(this.maxBodyBytes) || this.maxBodyBytes < 1) throw new Error("maxBodyBytes must be a positive integer");
    if (!Number.isInteger(this.toleranceSeconds) || this.toleranceSeconds < 1) throw new Error("toleranceSeconds must be a positive integer");
    if (!Number.isInteger(this.nonceTtlSeconds) || this.nonceTtlSeconds < this.toleranceSeconds) throw new Error("nonceTtlSeconds must be at least toleranceSeconds");
  }

  async authenticate(request: EvidenceDeliveryRequest): Promise<AuthenticatedEvidenceSource | null> {
    const candidate = request as HmacEvidenceDeliveryRequest;
    if (!candidate || typeof candidate !== "object") return null;
    const { sourceId, timestamp, nonce, rawBody, deliveryId, credential } = candidate;
    if (![sourceId, timestamp, nonce, rawBody, deliveryId, credential].every(value => typeof value === "string" && value.length > 0)) return null;
    if (!/^[A-Za-z0-9._:-]{1,128}$/.test(sourceId) || !/^[A-Za-z0-9._:-]{1,128}$/.test(nonce) || !/^[A-Za-z0-9._:-]{1,200}$/.test(deliveryId)) return null;
    if (!/^[0-9]{10}$/.test(timestamp)) return null;
    const timestampSeconds = Number(timestamp);
    const nowSeconds = Math.floor(this.now() / 1000);
    if (!Number.isSafeInteger(timestampSeconds) || Math.abs(nowSeconds - timestampSeconds) > this.toleranceSeconds) return null;

    if (Buffer.byteLength(rawBody, "utf8") > this.maxBodyBytes) return null;
    const source = this.options.registry.resolve(sourceId);
    if (!source || source.active !== true || source.authMethod !== "hmac_sha256" || !source.secretRef) return null;
    const secret = this.options.secrets.resolve(source.secretRef);
    if (typeof secret !== "string" || secret.length < 32) return null;

    const supplied = /^sha256=([a-fA-F0-9]{64})$/.exec(credential);
    if (!supplied) return null;
    const message = timestamp + "\n" + nonce + "\n" + deliveryId + "\n" + rawBody;
    const expected = createHmac("sha256", secret).update(message, "utf8").digest();
    const actual = Buffer.from(supplied[1]!, "hex");
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;

    // Parse only after authenticating the bounded body, then bind it to the caller's parsed payload.
    let parsedBody: unknown;
    try { parsedBody = JSON.parse(rawBody); } catch { return null; }
    if (canonicalJson(parsedBody) !== canonicalJson(candidate.payload)) return null;

    const requestFingerprint = createHash("sha256").update(rawBody, "utf8").digest("hex");
    const claim = await this.options.nonces.claim({
      sourceId, nonce, deliveryId, requestFingerprint,
      expiresAt: new Date(this.now() + this.nonceTtlSeconds * 1000),
    });
    if (claim === "conflict") return null;
    return {
      sourceId: source.sourceId, source: source.source, active: true,
      allowedEventTypes: source.allowedEventTypes,
    };
  }
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "undefined";
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  const record = value as Record<string, unknown>;
  return "{" + Object.keys(record).sort().map(key => JSON.stringify(key) + ":" + canonicalJson(record[key])).join(",") + "}";
}
