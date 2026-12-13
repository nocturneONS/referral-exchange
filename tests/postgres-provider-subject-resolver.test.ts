import { describe, expect, it } from "vitest";
import { PostgresProviderSubjectResolver, providerSubjectReferenceDigest } from "../packages/simulation-engine/src/postgres-provider-subject-resolver.js";
import type { PgClient, PgPool, PgQueryResult } from "../packages/simulation-engine/src/postgres-event-store.js";

const key = "mapping-key-for-tests-only-".padEnd(48, "x");
function makePool(rows: { account_id: string }[] = []) {
  const calls: { sql: string; values?: unknown[] }[] = [];
  const client: PgClient = {
    query: async <Row>(sql: string, values?: unknown[]): Promise<PgQueryResult<Row>> => {
      calls.push({ sql, values });
      return { rows: rows as Row[], rowCount: rows.length };
    },
    release: () => undefined,
  };
  return { pool: { connect: async () => client } as PgPool, calls };
}

describe("PostgresProviderSubjectResolver", () => {
  it("uses a source-scoped keyed digest and resolves only an active mapped account", async () => {
    const fake = makePool([{ account_id: "account-uuid-1" }]);
    const resolver = new PostgresProviderSubjectResolver({ pool: fake.pool, mappingKey: key });
    await expect(resolver.resolve("provider-a", "external-customer-123")).resolves.toBe("account-uuid-1");
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0]?.values).toEqual([
      "provider-a",
      providerSubjectReferenceDigest(key, "provider-a", "external-customer-123"),
    ]);
    expect(fake.calls[0]?.sql).toContain("mapping.mapping_status = 'active'");
    expect(fake.calls[0]?.sql).toContain("account.account_status = 'active'");
    expect(fake.calls[0]?.sql).toContain("source.source_type = 'provider'");
  });

  it("does not resolve unknown, revoked, inactive, locked or ambiguous mappings", async () => {
    const fake = makePool([]);
    const resolver = new PostgresProviderSubjectResolver({ pool: fake.pool, mappingKey: key });
    await expect(resolver.resolve("provider-a", "unknown-customer")).resolves.toBeNull();
    expect(fake.calls).toHaveLength(1);
  });

  it("does not allow the same external reference to cross provider namespaces", async () => {
    const fake = makePool([{ account_id: "account-uuid-1" }]);
    const resolver = new PostgresProviderSubjectResolver({ pool: fake.pool, mappingKey: key });
    await resolver.resolve("provider-a", "same-reference");
    await resolver.resolve("provider-b", "same-reference");
    expect(fake.calls[0]?.values?.[1]).not.toBe(fake.calls[1]?.values?.[1]);
  });

  it("fails closed on malformed identifiers and weak mapping keys", async () => {
    expect(() => new PostgresProviderSubjectResolver({ pool: makePool().pool, mappingKey: "weak" })).toThrow(/32 UTF-8 bytes/);
    const resolver = new PostgresProviderSubjectResolver({ pool: makePool().pool, mappingKey: key });
    await expect(resolver.resolve("bad source id", "customer")).resolves.toBeNull();
    await expect(resolver.resolve("provider-a", " padded ")).resolves.toBeNull();
  });
});
