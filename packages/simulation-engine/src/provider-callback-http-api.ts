import type { AsyncEvidenceIngestionDependencies, AuthenticatedEvidenceSource, EvidenceDeliveryRequest } from "./evidence-ingestion.js";
import { ingestAuthenticatedEvidenceAsync } from "./evidence-ingestion.js";

export interface ProviderCallbackHttpApiOptions {
  ingestion: AsyncEvidenceIngestionDependencies;
  maxBodyBytes?: number;
}
const json = (status: number, body: Record<string, unknown>): Response =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });

export function createProviderCallbackHandler(options: ProviderCallbackHttpApiOptions): (request: Request) => Promise<Response> {
  const maxBodyBytes = options.maxBodyBytes ?? 256 * 1024;
  if (!Number.isInteger(maxBodyBytes) || maxBodyBytes < 1024 || maxBodyBytes > 1_048_576) {
    throw new Error("maxBodyBytes must be between 1024 and 1048576");
  }
  return async request => {
    try {
      if (request.method !== "POST") return json(405, { error: "Method not allowed" });
      if (new URL(request.url).pathname !== "/v1/provider-callbacks") return json(404, { error: "Route not found" });
      if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
        return json(415, { error: "Content-Type must be application/json" });
      }
      const declaredLength = Number(request.headers.get("content-length") ?? 0);
      if (declaredLength > maxBodyBytes) return json(413, { error: "Request body is too large" });
      if (!request.body) return json(400, { error: "Request body is required" });
      const header = (name: string, pattern: RegExp): string => {
        const value = request.headers.get(name);
        if (!value || !pattern.test(value)) throw new Error("invalid_headers");
        return value;
      };
      const sourceId = header("x-provider-source", /^[A-Za-z0-9._:-]{1,128}$/);
      const timestamp = header("x-provider-timestamp", /^[0-9]{10}$/);
      const nonce = header("x-provider-nonce", /^[A-Za-z0-9._:-]{1,128}$/);
      const deliveryId = header("x-provider-delivery", /^[A-Za-z0-9._:-]{1,200}$/);
      const credential = header("x-provider-signature", /^sha256=[a-fA-F0-9]{64}$/);
      const reader = request.body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > maxBodyBytes) {
            await reader.cancel();
            return json(413, { error: "Request body is too large" });
          }
          chunks.push(value);
        }
      } finally {
        reader.releaseLock();
      }
      let rawBody: string;
      let payload: unknown;
      try {
        rawBody = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
        payload = JSON.parse(rawBody);
      } catch {
        return json(400, { error: "Request body must contain valid UTF-8 JSON" });
      }
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
        return json(400, { error: "Request body must be a JSON object" });
      }
      const delivery: EvidenceDeliveryRequest = { sourceId, timestamp, nonce, deliveryId, credential, rawBody, payload };
      let authenticated: AuthenticatedEvidenceSource | null;
      try {
        authenticated = await options.ingestion.authenticator.authenticate(delivery);
      } catch {
        return json(401, { error: "Provider authentication failed" });
      }
      if (!authenticated || authenticated.active !== true || authenticated.source !== "provider" || authenticated.sourceId !== sourceId) {
        return json(401, { error: "Provider authentication failed" });
      }
      const result = await ingestAuthenticatedEvidenceAsync({
        ...options.ingestion,
        authenticator: { authenticate: async () => authenticated },
      }, delivery);
      return json(202, { data: {
        sourceId: result.sourceId, eventId: result.result.event.eventId,
        inserted: result.result.inserted, payloadDigest: result.payloadDigest,
      } });
    } catch (error) {
      return json(400, { error: error instanceof Error && error.message === "invalid_headers"
        ? "Required provider callback headers are invalid"
        : "Provider callback could not be accepted" });
    }
  };
}
