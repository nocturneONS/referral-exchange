import { createHmac } from "node:crypto";
import type { AsyncEvidenceSubjectResolver } from "./evidence-ingestion.js";
import type { PgPool } from "./postgres-event-store.js";

export interface ProviderSubjectMappingResolverOptions {
  pool: PgPool;
  /** Dedicated random secret (at least 32 UTF-8 bytes), separate from provider webhook secrets. */
  mappingKey: string;
}

/**
 * Resolves provider-scoped external subject references without persisting the
 * raw provider identifier. A keyed digest prevents offline dictionary testing
 * against the mapping table. Only active platform accounts can be resolved.
 *
 * Mapping writes are intentionally not implemented here: linking/unlinking is
 * an operator-controlled workflow, never a provider callback operation.
 */
export class PostgresProviderSubjectResolver implements AsyncEvidenceSubjectResolver {
  private readonly mappingKey: string;

  constructor(private readonly options: ProviderSubjectMappingResolverOptions) {
    if (typeof options.mappingKey !== "string" || Buffer.byteLength(options.mappingKey, "utf8") < 32) {
      throw new Error("mappingKey must contain at least 32 UTF-8 bytes");
    }
    this.mappingKey = options.mappingKey;
  }

  async resolve(sourceId: string, subjectReference: string): Promise<string | null> {
    if (typeof sourceId !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(sourceId)) return null;
    if (typeof subjectReference !== "string" || subjectReference.length < 1 || subjectReference.length > 512 || subjectReference.trim() !== subjectReference) return null;

    const digest = createHmac("sha256", this.mappingKey)
      .update(sourceId, "utf8")
      .update("\n", "utf8")
      .update(subjectReference, "utf8")
      .digest("hex");

    const client = await this.options.pool.connect();
    try {
      const result = await client.query<{ account_id: string }>(
        `SELECT mapping.account_id::text AS account_id
         FROM provider_subject_mappings mapping
         JOIN evidence_source_registry source
           ON source.source_id = mapping.source_id
          AND source.source_type = 'provider'
          AND source.active = true
         JOIN accounts account
           ON account.account_id = mapping.account_id
          AND account.account_status = 'active'
         WHERE mapping.source_id = $1
           AND mapping.external_subject_digest = decode($2, 'hex')
           AND mapping.mapping_status = 'active'
         LIMIT 2`,
        [sourceId, digest],
      );
      // A duplicate result should be impossible under the primary key. Fail closed
      // if the schema has drifted or a future query accidentally broadens the match.
      if (result.rows.length !== 1) return null;
      const accountId = result.rows[0]?.account_id;
      return typeof accountId === "string" && accountId.length > 0 ? accountId : null;
    } finally {
      client.release();
    }
  }
}

/** Produces the same digest that trusted mapping-provisioning tooling must store. */
export function providerSubjectReferenceDigest(mappingKey: string, sourceId: string, subjectReference: string): string {
  if (typeof mappingKey !== "string" || Buffer.byteLength(mappingKey, "utf8") < 32) throw new Error("mappingKey must contain at least 32 UTF-8 bytes");
  if (typeof sourceId !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(sourceId)) throw new Error("Invalid sourceId");
  if (typeof subjectReference !== "string" || subjectReference.length < 1 || subjectReference.length > 512 || subjectReference.trim() !== subjectReference) throw new Error("Invalid subjectReference");
  return createHmac("sha256", mappingKey).update(sourceId, "utf8").update("\n", "utf8").update(subjectReference, "utf8").digest("hex");
}
