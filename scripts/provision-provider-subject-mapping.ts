import { createHmac } from "node:crypto";
import { stdin } from "node:process";
import { Client } from "pg";

interface MappingInput {
  sourceId: string;
  subjectReference: string;
  accountId: string;
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stdin) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}

function validate(input: unknown): MappingInput {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("stdin must contain one JSON object");
  }
  const value = input as Record<string, unknown>;
  const { sourceId, subjectReference, accountId } = value;
  if (typeof sourceId !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(sourceId)) {
    throw new Error("Invalid sourceId");
  }
  if (
    typeof subjectReference !== "string" ||
    subjectReference.length < 1 ||
    subjectReference.length > 512 ||
    subjectReference.trim() !== subjectReference
  ) {
    throw new Error("Invalid subjectReference");
  }
  if (
    typeof accountId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(accountId)
  ) {
    throw new Error("Invalid accountId (expected UUID)");
  }
  return { sourceId, subjectReference, accountId };
}

async function main(): Promise<void> {
  const apply = process.argv.includes("--apply");
  if (process.argv.some((arg) => arg !== "--apply" && arg !== process.argv[0] && arg !== process.argv[1])) {
    throw new Error("Usage: npm exec tsx -- scripts/provision-provider-subject-mapping.ts [--apply] < mapping.json");
  }

  const databaseUrl = process.env.DATABASE_URL;
  const mappingKey = process.env.PROVIDER_SUBJECT_MAPPING_KEY;
  if (!databaseUrl) throw new Error("DATABASE_URL is required");
  if (!mappingKey || Buffer.byteLength(mappingKey, "utf8") < 32) {
    throw new Error("PROVIDER_SUBJECT_MAPPING_KEY must contain at least 32 UTF-8 bytes");
  }

  const input = validate(JSON.parse(await readStdin()));
  const digest = createHmac("sha256", mappingKey)
    .update(input.sourceId, "utf8")
    .update("\n", "utf8")
    .update(input.subjectReference, "utf8")
    .digest();

  const client = new Client({ connectionString: databaseUrl, application_name: "referral-exchange-provider-mapping-provisioner" });
  await client.connect();
  try {
    await client.query("BEGIN");
    const eligibility = await client.query(
      `SELECT source.source_id
       FROM evidence_source_registry source
       JOIN accounts account ON account.account_id = $2::uuid
       WHERE source.source_id = $1
         AND source.source_type = 'provider'
         AND source.active = true
         AND account.account_status = 'active'`,
      [input.sourceId, input.accountId],
    );
    if (eligibility.rowCount !== 1) {
      throw new Error("Mapping rejected: provider source or target account is missing or inactive");
    }

    const existing = await client.query(
      `SELECT 1 FROM provider_subject_mappings
       WHERE source_id = $1 AND external_subject_digest = $2`,
      [input.sourceId, digest],
    );
    if (existing.rowCount) throw new Error("Mapping already exists; use a separately reviewed revoke/relink procedure");

    if (apply) {
      await client.query(
        `INSERT INTO provider_subject_mappings
           (source_id, external_subject_digest, account_id, mapping_status)
         VALUES ($1, $2, $3::uuid, 'active')`,
        [input.sourceId, digest, input.accountId],
      );
      await client.query("COMMIT");
      process.stdout.write("Provider subject mapping created. Raw subject reference was not stored.\n");
    } else {
      await client.query("ROLLBACK");
      process.stdout.write("Dry run passed. No mapping was written. Re-run with --apply to commit.\n");
    }
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Unknown provisioning error";
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
