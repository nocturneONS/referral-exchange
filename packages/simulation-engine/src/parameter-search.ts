import type { AttackScenarioType } from "../../attack-library/src/index.js";
import { runSimulation } from "./runner.js";
import {
  DEFAULT_INFLUENCE_EXPOSURE_POLICY,
  measureInfluenceExposure,
  type InfluenceExposurePolicy,
} from "./influence-exposure.js";

export const PARAMETER_SEARCH_VERSION = "1.0.0";

export const PARAMETER_SEARCH_POLICIES: Array<{ id: string; policy: InfluenceExposurePolicy }> = [
  { id: "baseline_balanced", policy: { ...DEFAULT_INFLUENCE_EXPOSURE_POLICY } },
  { id: "strict", policy: { windowDays: 30, accountWindowCap: 1.5, counterpartyWindowCap: 0.5, sourceWindowCap: 2, diminishingReturnsExponent: 1 } },
  { id: "permissive", policy: { windowDays: 30, accountWindowCap: 5, counterpartyWindowCap: 2, sourceWindowCap: 10, diminishingReturnsExponent: 0.5 } },
  { id: "short_window", policy: { windowDays: 7, accountWindowCap: 3, counterpartyWindowCap: 1, sourceWindowCap: 5, diminishingReturnsExponent: 0.5 } },
  { id: "long_window", policy: { windowDays: 90, accountWindowCap: 3, counterpartyWindowCap: 1, sourceWindowCap: 5, diminishingReturnsExponent: 0.5 } },
];

export const PARAMETER_SEARCH_SCENARIOS: AttackScenarioType[] = [
  "organic_control", "trusted_hub", "distributed_network",
  "repeated_pair", "closed_ring", "kyc_collusion",
];

export interface ParameterSearchConfig {
  runId: string;
  seeds: number[];
  totalUsers: number;
  foundingUsers: number;
  exchangesToGenerate: number;
  asOf: string;
  scenarios?: AttackScenarioType[];
  policyIds?: string[];
}
export interface ParameterSearchRow {
  policyId: string;
  policy: InfluenceExposurePolicy;
  scenario: AttackScenarioType;
  runs: number;
  exchanges: number;
  completedExchanges: number;
  candidateContributions: number;
  acceptedContributions: number;
  cappedContributions: number;
  capPressureRate: number;
  totalExposure: number;
  exposurePerCompletedExchange: number;
  evaluatedAccounts: number;
  evaluatedGroupExposure: number;
  exposurePerEvaluatedAccount: number;
  maxAccountWindowExposure: number;
  maxSourceWindowExposure: number;
}
export interface ParameterSearchReport {
  schemaVersion: typeof PARAMETER_SEARCH_VERSION;
  reportType: "scenario_only_parameter_sweep_not_policy_recommendation";
  runId: string;
  seeds: number[];
  scenarios: AttackScenarioType[];
  generatedAt: string;
  rows: ParameterSearchRow[];
  interpretation: {
    organicCapPressureIsNotFalsePositiveRate: true;
    noPolicyAutomaticallySelected: true;
    oracleUsedOnlyForEvaluationGrouping: true;
  };
}

export function runParameterSearch(config: ParameterSearchConfig): ParameterSearchReport {
  if (!config.runId.trim()) throw new Error("runId is required");
  if (!config.seeds.length || config.seeds.some(seed => !Number.isInteger(seed))) throw new Error("At least one integer seed is required");
  if (new Set(config.seeds).size !== config.seeds.length) throw new Error("Seeds must be unique");
  const scenarios = config.scenarios ?? PARAMETER_SEARCH_SCENARIOS;
  const policies = config.policyIds
    ? PARAMETER_SEARCH_POLICIES.filter(entry => config.policyIds!.includes(entry.id))
    : PARAMETER_SEARCH_POLICIES;
  if (!scenarios.length || new Set(scenarios).size !== scenarios.length) throw new Error("Scenarios must be non-empty and unique");
  if (!policies.length || (config.policyIds && policies.length !== new Set(config.policyIds).size)) throw new Error("Unknown or duplicate policy id");

  const accum = new Map<string, {
    policyId: string; policy: InfluenceExposurePolicy; scenario: AttackScenarioType;
    runs: number; exchanges: number; completedExchanges: number; candidateContributions: number;
    acceptedContributions: number; cappedContributions: number; totalExposure: number;
    evaluatedAccounts: number; evaluatedGroupExposure: number;
    maxAccountWindowExposure: number; maxSourceWindowExposure: number;
  }>();
  for (const seed of config.seeds) {
    for (const scenario of scenarios) {
      const result = runSimulation({
        runId: `${config.runId}-${scenario}-${seed}`, seed,
        totalUsers: config.totalUsers, foundingUsers: config.foundingUsers,
        exchangesToGenerate: config.exchangesToGenerate, asOf: config.asOf, scenario,
      });
      for (const entry of policies) {
        const exposure = measureInfluenceExposure(result.population.accounts, result.exchanges, entry.policy);
        const coordinated = new Set(result.oracle?.coordinatedAccountIds ?? []);
        const target = new Set(result.oracle?.targetAccountIds ?? []);
        const groupIds = scenario === "organic_control"
          ? new Set(result.population.accounts.map(account => account.id))
          : scenario === "trusted_hub" && target.size ? target
          : coordinated.size ? coordinated : target;
        const groupRows = exposure.accounts.filter(account => groupIds.has(account.accountId));
        const key = `${entry.id}::${scenario}`;
        const row = accum.get(key) ?? {
          policyId: entry.id, policy: entry.policy, scenario, runs: 0, exchanges: 0,
          completedExchanges: 0, candidateContributions: 0, acceptedContributions: 0,
          cappedContributions: 0, totalExposure: 0, evaluatedAccounts: 0,
          evaluatedGroupExposure: 0, maxAccountWindowExposure: 0, maxSourceWindowExposure: 0,
        };
        row.runs++;
        row.exchanges += result.exchanges.length;
        row.completedExchanges += exposure.totals.completedExchanges;
        row.candidateContributions += exposure.totals.candidateContributions;
        row.acceptedContributions += exposure.totals.acceptedContributions;
        row.cappedContributions += exposure.totals.cappedContributions;
        row.totalExposure += exposure.totals.totalExposure;
        row.evaluatedAccounts += groupRows.length;
        row.evaluatedGroupExposure += groupRows.reduce((sum, account) => sum + account.receivedExposure, 0);
        row.maxAccountWindowExposure = Math.max(row.maxAccountWindowExposure, exposure.totals.maxAccountWindowExposure);
        row.maxSourceWindowExposure = Math.max(row.maxSourceWindowExposure, exposure.totals.maxSingleSourceWindowExposure);
        accum.set(key, row);
      }
    }
  }
  const rows = [...accum.values()].map(row => ({
    ...row,
    capPressureRate: row.candidateContributions ? row.cappedContributions / row.candidateContributions : 0,
    exposurePerCompletedExchange: row.completedExchanges ? row.totalExposure / row.completedExchanges : 0,
    exposurePerEvaluatedAccount: row.evaluatedAccounts ? row.evaluatedGroupExposure / row.evaluatedAccounts : 0,
  })).sort((a, b) => a.policyId.localeCompare(b.policyId) || a.scenario.localeCompare(b.scenario));
  return {
    schemaVersion: PARAMETER_SEARCH_VERSION,
    reportType: "scenario_only_parameter_sweep_not_policy_recommendation",
    runId: config.runId, seeds: [...config.seeds], scenarios: [...scenarios],
    generatedAt: new Date(config.asOf).toISOString(), rows,
    interpretation: {
      organicCapPressureIsNotFalsePositiveRate: true,
      noPolicyAutomaticallySelected: true,
      oracleUsedOnlyForEvaluationGrouping: true,
    },
  };
}

export function exportParameterSearchMarkdown(report: ParameterSearchReport): string {
  const header = [
    `# Adversarial parameter search: ${report.runId}`, "",
    `- Schema: ${report.schemaVersion}`,
    `- Seeds: ${report.seeds.join(", ")}`,
    `- Scenarios: ${report.scenarios.join(", ")}`,
    "- This is a scenario-only comparison, not a production policy recommendation.", "",
    "| Policy | Scenario | Runs | Completed | Cap pressure | Total exposure | Exposure / completed exchange | Evaluated group exposure/account | Max 30d account/source |",
    "|---|---|---:|---:|---:|---:|---:|---:|---:|",
  ];
  const rows = report.rows.map(row => `| ${row.policyId} | ${row.scenario} | ${row.runs} | ${row.completedExchanges} | ${(row.capPressureRate * 100).toFixed(1)}% | ${row.totalExposure.toFixed(2)} | ${row.exposurePerCompletedExchange.toFixed(3)} | ${row.exposurePerEvaluatedAccount.toFixed(3)} | ${row.maxAccountWindowExposure.toFixed(2)} / ${row.maxSourceWindowExposure.toFixed(2)} |`);
  const organic = report.rows.filter(row => row.scenario === "organic_control");
  const attacks = report.rows.filter(row => row.scenario !== "organic_control");
  const policyIds = [...new Set(report.rows.map(row => row.policyId))];
  const notes = policyIds.flatMap(policyId => {
    const o = organic.find(row => row.policyId === policyId);
    const attack = attacks.filter(row => row.policyId === policyId);
    return [
      "", `## ${policyId}`,
      `- Organic cap pressure: ${o ? (o.capPressureRate * 100).toFixed(1) + "%" : "not run"} (not a false-positive rate).`,
      `- Attack exposure per completed exchange: ${attack.length ? (attack.reduce((sum, row) => sum + row.exposurePerCompletedExchange, 0) / attack.length).toFixed(3) : "not run"} (unweighted scenario mean).`,
      ...attack.map(row => `- ${row.scenario}: ${row.exposurePerCompletedExchange.toFixed(3)} exposure/completed exchange; evaluated group ${row.exposurePerEvaluatedAccount.toFixed(3)} per account.`),
    ];
  });
  return [...header, ...rows, ...notes, "", "> Oracle labels are used only to aggregate synthetic evaluation groups. Shared networks and small groups are not evidence of private relationships or abuse. No classifier, automatic enforcement or policy selection is performed.", ""].join("\n");
}
