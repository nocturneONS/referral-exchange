import { mkdir, writeFile } from "node:fs/promises";
import { resolve, relative, isAbsolute } from "node:path";
import { runSl7DiverseScenarioCampaign, exportSl7Markdown } from "./sl7-diverse-scenario-matrix.js";

const args = new Map(process.argv.slice(2).map(arg => {
  const [key, ...rest] = arg.replace(/^--/, "").split("=");
  return [key!, rest.join("=")];
}));

const integerArg = (key: string, fallback: number, min: number, max: number) => {
  const raw = args.get(key) ?? String(fallback);
  if (!/^\d+$/.test(raw)) throw new Error("Invalid --" + key + ": expected an integer");
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error("Invalid --" + key + ": allowed range is " + min + ".." + max);
  }
  return value;
};

const runId = args.get("run-id") ?? "sl7-diverse-scenarios";
if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(runId) || runId.includes("..")) {
  throw new Error("Invalid --run-id: use 1-80 safe filename characters and no '..'");
}

const asOf = args.get("as-of") ?? "2026-12-14T10:00:00.000Z";
const parsedAsOf = new Date(asOf);
if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(asOf) ||
    !Number.isFinite(parsedAsOf.getTime()) || parsedAsOf.toISOString() !== asOf) {
  throw new Error("Invalid --as-of: expected a valid ISO-8601 UTC timestamp with milliseconds");
}

const rawSeeds = args.get("seeds") ?? "20261214,20261215,20261216,20261217,20261218";
const seedTokens = rawSeeds.split(",");
if (seedTokens.length < 1 || seedTokens.length > 20 ||
    seedTokens.some(token => !/^\d+$/.test(token))) {
  throw new Error("Invalid --seeds: provide 1-20 comma-separated non-negative integers");
}
const seeds = seedTokens.map(Number);
if (seeds.some(seed => !Number.isSafeInteger(seed) || seed > 0xffffffff) ||
    new Set(seeds).size !== seeds.length) {
  throw new Error("Invalid --seeds: values must be unique 32-bit unsigned integers");
}

// Keep CLI limits aligned with the scenario generator's own hard limits.
const users = integerArg("users", 500, 50, 1000);
const founding = integerArg("founding", 25, 1, users - 1);
const exchanges = integerArg("exchanges", 1200, 1, 5000);
const out = resolve(args.get("out") ?? "reports");
const reportDirectory = resolve("reports");
const outputRelative = relative(reportDirectory, out);
if (outputRelative.startsWith("..") || isAbsolute(outputRelative)) {
  throw new Error("--out must resolve inside the reports directory");
}

await mkdir(out, { recursive: true });
const report = runSl7DiverseScenarioCampaign({
  runId, asOf, seeds, users, founding, exchanges,
});
await writeFile(resolve(out, runId + ".sl7-diverse-scenarios.json"), JSON.stringify(report, null, 2) + "\n", "utf8");
await writeFile(resolve(out, runId + ".sl7-diverse-scenarios.md"), exportSl7Markdown(report), "utf8");
process.stdout.write(JSON.stringify({
  runId,
  scenarioCatalogCount: report.scenarioCatalog.length,
  studyFamilies: report.coverage.length,
  attackTopologyRuns: report.execution.attackTopologies.length,
  temporalPairs: report.execution.temporal.pairCount,
  combinedSignalPairs: report.execution.combinedSignals.pairCount,
  cohortComparisons: report.execution.cohortLifecycle.comparisons.length,
  referralGraphComparisons: report.execution.referralGraphs.comparisons.length,
  admissionResults: report.execution.admission.results.length,
  recommenderResults: report.execution.recommender.results.length,
  evidenceQualityRows: report.execution.evidenceQuality.rows.length,
  moderationCases: report.execution.moderation.cases.length,
}, null, 2) + "\n");
