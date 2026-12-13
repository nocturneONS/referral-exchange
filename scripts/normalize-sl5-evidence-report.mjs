import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const runId = process.argv[2];
if (!runId || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(runId)) {
  throw new Error("Pass a safe --run-id value as the first argument");
}
const reportDir = resolve("reports");
const markdownPath = resolve(reportDir, `${runId}.sl5-scenario-evidence.md`);
const jsonPath = resolve(reportDir, `${runId}.sl5-scenario-evidence.json`);
const markdown = await readFile(markdownPath, "utf8");
const json = await readFile(jsonPath, "utf8");
await writeFile(markdownPath, markdown.replaceAll("\\n", "\n"), "utf8");
await writeFile(jsonPath, json.replace(/\\\\n$/, "\n"), "utf8");
