import type { AttackScenarioType } from "../../attack-library/src/index.js";
import { runSimulation, type SimulationRunConfig, type SimulationResult } from "./runner.js";
import { calculateNetworkMetrics, type NetworkMetrics } from "./network-metrics.js";
import { extractBehaviorFeatures, summarizeFeatureDataset, type FeatureSummary } from "./features.js";

export const DEFAULT_EXPERIMENT_SCENARIOS: AttackScenarioType[] = [
  "organic_control", "trusted_hub", "closed_ring", "sybil_cluster",
  "kyc_collusion", "repeated_pair", "distributed_network",
];

export interface ExperimentMatrixConfig extends Omit<SimulationRunConfig, "runId" | "scenario"> {
  runId: string;
  scenarios?: AttackScenarioType[];
}

export interface ExperimentMatrixRow {
  runId: string;
  scenario: AttackScenarioType;
  summary: SimulationResult["summary"];
  network: NetworkMetrics;
  features: FeatureSummary;
  oracle: {
    coordinatedAccounts: number;
    targetAccounts: number;
    hiddenControllers: number;
  };
}

export interface ExperimentMatrixResult {
  matrixId: string;
  seed: number;
  generatedAt: string;
  rows: ExperimentMatrixRow[];
}

export function runExperimentMatrix(config: ExperimentMatrixConfig): ExperimentMatrixResult {
  const scenarios = config.scenarios ?? DEFAULT_EXPERIMENT_SCENARIOS;
  if (!scenarios.length) throw new Error("Experiment matrix must contain at least one scenario");
  if (new Set(scenarios).size !== scenarios.length) throw new Error("Experiment matrix scenarios must be unique");
  const rows = scenarios.map(scenario => {
    const runId = `${config.runId}-${scenario}`;
    const result = runSimulation({ ...config, runId, scenario });
    const oracle = result.oracle!;
    return {
      runId,
      scenario,
      summary: result.summary,
      network: calculateNetworkMetrics(result.population.accounts, result.exchanges),
      features: summarizeFeatureDataset(extractBehaviorFeatures(result.population.accounts, result.exchanges, config.asOf)),
      oracle: {
        coordinatedAccounts: oracle.coordinatedAccountIds.length,
        targetAccounts: oracle.targetAccountIds.length,
        hiddenControllers: new Set(Object.values(oracle.controllerByAccount)).size,
      },
    };
  });
  return { matrixId: config.runId, seed: config.seed, generatedAt: new Date(config.asOf).toISOString(), rows };
}

export function exportMatrixMarkdown(matrix: ExperimentMatrixResult): string {
  const header = [
    `# Experiment matrix: ${matrix.matrixId}`, "",
    `- Seed: ${matrix.seed}`, `- As of: ${matrix.generatedAt}`, "",
    "| Scenario | Users | Exchanges | Components | Largest component | Mean clustering | Global clustering | Repeated share | Top-account share | Median partner HHI | Mean 7d velocity |",
    "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
  ];
  const rows = matrix.rows.map(r => {
    const n = r.network;
    return `| ${r.scenario} | ${r.summary.users} | ${r.summary.exchanges} | ${n.connectedComponents} | ${(n.largestComponentShare * 100).toFixed(1)}% | ${n.averageLocalClustering.toFixed(3)} | ${n.globalClustering.toFixed(3)} | ${(n.repeatedExchangeShare * 100).toFixed(1)}% | ${(n.topAccountExchangeShare * 100).toFixed(1)}% | ${r.features.medianCounterpartyHhi.toFixed(4)} | ${r.features.meanExchangesLast7d.toFixed(3)} |`;
  });
  const detail = matrix.rows.flatMap(r => [
    "", `## ${r.scenario}`, "",
    `- Coordinated accounts (oracle): ${r.oracle.coordinatedAccounts}`,
    `- Target accounts (oracle): ${r.oracle.targetAccounts}`,
    `- Hidden controllers (oracle): ${r.oracle.hiddenControllers}`,
    `- Isolated accounts: ${r.network.isolatedNodeCount}`,
    `- Unique relationships: ${r.network.edgeCount}`,
    `- Maximum unique degree: ${r.network.maxDegree}`,
    `- Maximum weighted degree: ${r.network.maxWeightedDegree}`,
    `- Median account age (days): ${r.features.medianAccountAgeDays.toFixed(1)}`,
    `- Median activity maturity (days): ${r.features.medianActivityMaturityDays.toFixed(1)}`,
    `- Mean reciprocal partner share: ${r.features.meanReciprocalPartnerShare === null ? "unknown" : r.features.meanReciprocalPartnerShare.toFixed(3)}`,
    `- Directional exchange coverage: ${(r.features.directionalExchangeCoverage * 100).toFixed(1)}%`,
  ]);
  return [...header, ...rows, ...detail, "", "> Synthetic descriptive metrics only. These metrics do not classify accounts as fraudulent and do not calculate reputation.", ""].join("\n");
}
