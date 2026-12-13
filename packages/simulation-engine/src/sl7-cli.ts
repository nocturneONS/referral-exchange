import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { runSl7DiverseScenarioCampaign, exportSl7Markdown } from "./sl7-diverse-scenario-matrix.js";

const args = new Map(process.argv.slice(2).map(arg => {
  const [key, ...rest] = arg.replace(/^--/, "").split("=");
  return [key!, rest.join("=")];
}));
const numberArg = (key: string, fallback: number) => {
  const value = Number(args.get(key) ?? fallback);
  if (!Number.isInteger(value) || value <= 0) throw new Error("Invalid --" + key);
  return value;
};
const runId = args.get("run-id") ?? "sl7-diverse-scenarios";
const asOf = args.get("as-of") ?? "2026-12-14T10:00:00.000Z";
const seeds = (args.get("seeds") ?? "20261214,20261215,20261216,20261217,20261218").split(",").map(Number);
const out = resolve(args.get("out") ?? "reports");
await mkdir(out, { recursive: true });
const report = runSl7DiverseScenarioCampaign({
  runId, asOf, seeds,
  users: numberArg("users", 500),
  founding: numberArg("founding", 25),
  exchanges: numberArg("exchanges", 1200),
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
