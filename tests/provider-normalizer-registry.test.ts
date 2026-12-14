import { describe, expect, it } from "vitest";
import { ProviderNormalizerRegistry } from "../packages/simulation-engine/src/provider-normalizer-registry.js";

const normalizer = { normalize: (payload: unknown) => ({
  sourceRecordId: String((payload as { id?: unknown }).id ?? ""),
  eventType: "referral.attribution_received",
  eventVersion: 1,
  occurredAt: "2026-12-10T10:00:00.000Z",
  subjectReference: "external-subject",
  canonicalEvidence: {},
}) };

describe("ProviderNormalizerRegistry", () => {
  it("resolves only the exact configured provider source", () => {
    const registry = new ProviderNormalizerRegistry({ "provider-a": normalizer });
    expect(registry.size).toBe(1);
    expect(registry.normalizerFor("provider-a")).toBe(normalizer);
    expect(registry.normalizerFor("provider-b")).toBeNull();
    expect(registry.normalizerFor("")).toBeNull();
  });

  it("rejects malformed source IDs and invalid normalizer implementations", () => {
    expect(() => new ProviderNormalizerRegistry({ "provider id": normalizer })).toThrow(/source ID/);
    expect(() => new ProviderNormalizerRegistry({ "provider-a": {} as typeof normalizer })).toThrow(/normalizer/);
  });
});
