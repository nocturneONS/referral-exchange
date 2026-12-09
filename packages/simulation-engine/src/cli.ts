import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { exportJson, exportMarkdown } from "./export.js";
import { runSimulation } from "./runner.js";
import type { AttackScenarioType } from "../../attack-library/src/index.js";

const args = new Map(process.argv.slice(2).map((arg) => {
  const [key, ...rest] = arg.replace(/^--/, "").split("=");
  return [key!, rest.join("=")];
}));
const numberArg = (key: string, fallback: number) => {
  const raw = args.get(key);
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`Invalid --${key}`);
  return value;
};
const asOf = args.get("as-of") ?? "2026-12-09T10:00:00.000Z";
const runId = args.get("run-id") ?? `local-${numberArg("seed", 20261209)}`;
const scenario = args.get("scenario") as AttackScenarioType | undefined;
const result = runSimulation({
  runId, seed: numberArg("seed", 20261209), totalUsers: numberArg("users", 500),
  foundingUsers: numberArg("founding", 25), exchangesToGenerate: numberArg("exchanges", 1200),
  asOf, ...(scenario ? { scenario } : {}),
});
const outputDir = resolve(args.get("out") ?? "reports");
await mkdir(outputDir, { recursive: true });
await writeFile(resolve(outputDir, `${runId}.json`), exportJson(result), "utf8");
await writeFile(resolve(outputDir, `${runId}.md`), exportMarkdown(result), "utf8");
process.stdout.write(`${JSON.stringify({ ...result.summary, scenario: result.oracle?.scenario ?? "organic_random_baseline" }, null, 2)}\n`);
