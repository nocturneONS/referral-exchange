import type { SimulationResult } from "./runner.js";

export function exportJson(result: SimulationResult): string {
  return JSON.stringify(result, null, 2) + "\n";
}

export function exportMarkdown(result: SimulationResult): string {
  const s = result.summary;
  const oracle = result.oracle;
  return [
    `# Simulation report: ${result.runId}`, "",
    `- Seed: ${result.seed}`, `- As of: ${result.generatedAt}`,
    `- Scenario: ${oracle?.scenario ?? "organic_random_baseline"}`,
    `- Users: ${s.users} (${s.foundingUsers} founding / ${s.newcomerUsers} newcomers)`,
    `- Exchanges: ${s.exchanges}`, `- Completed: ${s.completed}`, `- Disputed: ${s.disputed}`,
    `- Pending: ${s.pending}`, `- Events: ${s.eventCount}`, "",
    "## Replay integrity", "", `- Replayed events: ${result.replay.eventCount}`,
    `- Account creation events: ${result.replay.accountsCreated}`,
    `- Exchange proposal events: ${result.replay.exchangesProposed}`,
    `- Completed exchange events: ${result.replay.exchangesCompleted}`,
    `- Dispute events: ${result.replay.exchangesDisputed}`, "",
    ...(oracle ? ["## Analyst-only ground truth", "", `- Coordinated accounts: ${oracle.coordinatedAccountIds.length}`,
      `- Hidden controllers: ${new Set(Object.values(oracle.controllerByAccount)).size}`,
      `- Expected pattern: ${oracle.expectedPattern}`,
      "", "> Ground truth is stored outside the observable event stream and must never be supplied to the Trust Engine.", ""] : []),
    "> Synthetic experiment only. No reputation score or trust decision is calculated.", "",
  ].join("\n");
}
