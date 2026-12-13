import {
  providerSubjectMappingDigest,
  validateProviderSubjectMappingInput,
} from "../packages/simulation-engine/src/provider-subject-mapping-provisioning.js";
import { stdin } from "node:process";
import { Client } from "pg";

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stdin) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== "--apply") || args.filter((arg) => arg === "--apply").length > 1) {
    throw new Error("Usage: npm run revoke:provider-mapping [-- --apply] < mapping.json");
  }
  const apply = args.includes("--apply");

  const databaseUrl = process.env.DATABASE_URL;
  const mappingKey = process.env.PROVIDER_SUBJECT_MAPPING_KEY;
  if (!databaseUrl) throw new Error("DATABASE_URL is required");
  if (!mappingKey || Buffer.byteLength(mappingKey, "utf8") < 32) {
    throw new Error("PROVIDER_SUBJECT_MAPPING_KEY must contain at least 32 UTF-8 bytes");
  }

  const input = validateProviderSubjectMappingInput({
    ...JSON.parse(await readStdin()),
    accountId: "123e4567-e89b-42d3-a456-426614174000",
  });
  const digest = providerSubjectMappingDigest(mappingKey, input.sourceId, input.subjectReference);

  const client = new Client({
    connectionString: databaseUrl,
    application_name: "referral-exchange-provider-mapping-revoker",
  });
  await client.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query(
      `SELECT mapping_status
       FROM provider_subject_mappings
       WHERE source_id = $1 AND external_subject_digest = $2
       FOR UPDATE`,
      [input.sourceId, digest],
    );
    if (result.rowCount !== 1) {
      throw new Error("No mapping exists for the supplied provider subject");
    }
    const status = (result.rows[0] as { mapping_status: string }).mapping_status;
    if (status === "revoked") {
      await client.query("ROLLBACK");
      process.stdout.write("Mapping is already revoked. No change made.\\n");
      return;
    }
    if (status !== "active") throw new Error("Mapping has an unsupported status; no change made");

    if (apply) {
      const updated = await client.query(
        `UPDATE provider_subject_mappings
         SET mapping_status = 'revoked', updated_at = clock_timestamp()
         WHERE source_id = $1
           AND external_subject_digest = $2
           AND mapping_status = 'active'`,
        [input.sourceId, digest],
      );
      if (updated.rowCount !== 1) throw new Error("Mapping changed concurrently; no revocation committed");
      await client.query("COMMIT");
      process.stdout.write("Provider subject mapping revoked. Raw subject reference was not stored.\\n");
    } else {
      await client.query("ROLLBACK");
      process.stdout.write("Dry run passed. No mapping was changed. Re-run with -- --apply to commit.\\n");
    }
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Unknown revocation error";
  process.stderr.write(`${message}\\n`);
  process.exitCode = 1;
});
