import type { EvidenceSourceNormalizer } from "./evidence-ingestion.js";

/**
 * Explicit source-ID to normalizer binding. There is deliberately no fallback
 * normalizer: an authenticated provider without a configured adapter is rejected.
 * Provider-specific schema validation belongs inside each registered normalizer.
 */
export class ProviderNormalizerRegistry {
  private readonly normalizers: ReadonlyMap<string, EvidenceSourceNormalizer>;

  constructor(entries: Readonly<Record<string, EvidenceSourceNormalizer>>) {
    const configured = new Map<string, EvidenceSourceNormalizer>();
    for (const [sourceId, normalizer] of Object.entries(entries)) {
      if (!/^[A-Za-z0-9._:-]{1,128}$/.test(sourceId)) throw new Error("Invalid provider source ID in normalizer registry");
      if (!normalizer || typeof normalizer.normalize !== "function") throw new Error("Invalid provider normalizer for source " + sourceId);
      configured.set(sourceId, normalizer);
    }
    this.normalizers = configured;
  }

  normalizerFor(sourceId: string): EvidenceSourceNormalizer | null {
    if (typeof sourceId !== "string") return null;
    return this.normalizers.get(sourceId) ?? null;
  }

  get size(): number {
    return this.normalizers.size;
  }
}
