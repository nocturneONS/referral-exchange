import type { SyntheticAccount, SyntheticExchange } from "../../domain/src/types.js";
import { SeededRandom } from "./prng.js";
import { measureInfluenceExposure, DEFAULT_INFLUENCE_EXPOSURE_POLICY } from "./influence-exposure.js";

const DAY = 86_400_000;
export const WAVE_FARMING_VERSION = "1.0.0";
export const WAVE_INTERVALS_DAYS = [7, 14, 30, 31] as const;
export const WAVE_CAMPAIGN_HORIZON_DAYS = 90;
export type WaveStrategy = "fresh_cohorts" | "reused_accounts";

export interface WaveFarmingConfig {
  runId: string;
  seeds: number[];
  asOf: string;
  accountCounts?: number[];
  intervalsDays?: number[];
  horizonDays?: number;
  ageCohortsDays?: Array<{ id: string; min: number; max: number }>;
}
export interface WaveFarmingRow {
  seed: number;
  strategy: WaveStrategy;
  ageCohort: string;
  initialAccountAgeDays: number;
  accountsPerWave: number;
  intervalDays: number;
  horizonDays: number;
  waveCount: number;
  uniqueControlledAccounts: number;
  completedExchanges: number;
  totalExposure: number;
  exposurePerAccount: number;
  exposurePerExchange: number;
  candidateContributions: number;
  cappedContributions: number;
  capPressureRate: number;
  maxAccountWindowExposure: number;
  maxSingleSourceWindowExposure: number;
  accountDaysBeforeFirstActivation: number;
}
export interface WaveFarmingReport {
  schemaVersion: typeof WAVE_FARMING_VERSION;
  reportType: "repeated_wave_reputation_farming_stress_test";
  runId: string;
  seeds: number[];
  rows: WaveFarmingRow[];
  safeguards: {
    ageIsNotProofOfTrust: true;
    accountAgeDoesNotCreateActivityHistory: true;
    strategyLabelsAreForAggregationOnly: true;
    noAutomaticEnforcement: true;
    noPrivateRelationshipInference: true;
    noProductionPolicySelected: true;
  };
}

function iso(at: number): string { return new Date(at).toISOString(); }
function buildWaveScenario(
  seed: number, asOf: number, horizonDays: number, intervalDays: number,
  count: number, age: number, strategy: WaveStrategy,
): { accounts: SyntheticAccount[]; exchanges: SyntheticExchange[]; waves: number; firstActivation: number } {
  const rng = new SeededRandom(seed ^ intervalDays ^ count ^ age);
  const waves = Math.floor((horizonDays - 1) / intervalDays) + 1;
  const firstActivation = asOf - (waves - 1) * intervalDays * DAY;
  const accounts: SyntheticAccount[] = [];
  const exchanges: SyntheticExchange[] = [];
  let reused: SyntheticAccount[] = [];
  for (let wave = 0; wave < waves; wave++) {
    const activation = firstActivation + wave * intervalDays * DAY;
    let members: SyntheticAccount[];
    if (strategy === "reused_accounts" && wave > 0) {
      members = reused;
    } else {
      members = Array.from({ length: count }, (_, i) => ({
        id: `wave_${seed}_${strategy}_${intervalDays}_${count}_${wave}_${i}`,
        kind: "newcomer" as const,
        createdAt: iso(activation - age * DAY),
        verification: "email" as const,
        archetype: "rapid_burst" as const,
        cohort: "adversarial_candidate" as const,
        activityStartedAt: null,
        completedExchangeCount: 0,
        uniquePartnerCount: 0,
      }));
      accounts.push(...members);
      if (strategy === "reused_accounts") reused = members;
    }
    for (let i = 0; i < count * 3; i++) {
      const a = members[i % count]!;
      const b = members[(i + 1) % count]!;
      exchanges.push({
        id: `wave_exchange_${seed}_${strategy}_${intervalDays}_${count}_${wave}_${i}`,
        participantA: a.id,
        participantB: b.id,
        initiatorId: rng.bool() ? a.id : b.id,
        createdAt: iso(activation + Math.floor(i / Math.max(1, count * 3)) * DAY),
        status: "completed",
        outcome: "success",
      });
    }
  }
  return { accounts, exchanges, waves, firstActivation };
}

export function runWaveFarmingSimulation(config: WaveFarmingConfig): WaveFarmingReport {
  if (!config.runId.trim() || !config.seeds.length || config.seeds.some(x => !Number.isInteger(x))) {
    throw new Error("A runId and integer seeds are required");
  }
  const asOf = Date.parse(config.asOf);
  if (!Number.isFinite(asOf)) throw new Error("Invalid asOf timestamp");
  const horizon = config.horizonDays ?? WAVE_CAMPAIGN_HORIZON_DAYS;
  const counts = config.accountCounts ?? [5, 10, 20, 50];
  const intervals = config.intervalsDays ?? [...WAVE_INTERVALS_DAYS];
  const cohorts = config.ageCohortsDays ?? [
    { id: "0_7d", min: 0, max: 7 }, { id: "8_30d", min: 8, max: 30 },
    { id: "31_90d", min: 31, max: 90 }, { id: "91_180d", min: 91, max: 180 },
    { id: "over_180d", min: 181, max: 365 },
  ];
  if (!Number.isInteger(horizon) || horizon < 1 || horizon > 365 ||
      counts.some(x => !Number.isInteger(x) || x < 3 || x > 50) ||
      intervals.some(x => !Number.isInteger(x) || x < 1 || x > horizon) ||
      cohorts.some(x => !x.id || !Number.isInteger(x.min) || !Number.isInteger(x.max) || x.min < 0 || x.max < x.min)) {
    throw new RangeError("Invalid wave simulation dimensions");
  }
  const rows: WaveFarmingRow[] = [];
  for (const seed of config.seeds) for (const cohort of cohorts) for (const count of counts)
    for (const interval of intervals) for (const strategy of ["fresh_cohorts", "reused_accounts"] as const) {
      const rng = new SeededRandom(seed + count * 31 + interval * 17 + cohort.min);
      const age = rng.int(cohort.min, cohort.max);
      const scenario = buildWaveScenario(seed, asOf, horizon, interval, count, age, strategy);
      const exposure = measureInfluenceExposure(scenario.accounts, scenario.exchanges, DEFAULT_INFLUENCE_EXPOSURE_POLICY);
      const totalExposure = exposure.totals.totalExposure;
      const uniqueAccounts = scenario.accounts.length;
      const candidate = exposure.totals.candidateContributions;
      rows.push({
        seed, strategy, ageCohort: cohort.id, initialAccountAgeDays: age,
        accountsPerWave: count, intervalDays: interval, horizonDays: horizon,
        waveCount: scenario.waves, uniqueControlledAccounts: uniqueAccounts,
        completedExchanges: exposure.totals.completedExchanges,
        totalExposure, exposurePerAccount: uniqueAccounts ? totalExposure / uniqueAccounts : 0,
        exposurePerExchange: exposure.totals.completedExchanges ? totalExposure / exposure.totals.completedExchanges : 0,
        candidateContributions: candidate, cappedContributions: exposure.totals.cappedContributions,
        capPressureRate: candidate ? exposure.totals.cappedContributions / candidate : 0,
        maxAccountWindowExposure: exposure.totals.maxAccountWindowExposure,
        maxSingleSourceWindowExposure: exposure.totals.maxSingleSourceWindowExposure,
        accountDaysBeforeFirstActivation: (strategy === "fresh_cohorts" ? count : count) * age,
      });
    }
  return {
    schemaVersion: WAVE_FARMING_VERSION, reportType: "repeated_wave_reputation_farming_stress_test",
    runId: config.runId, seeds: [...config.seeds], rows,
    safeguards: {
      ageIsNotProofOfTrust: true, accountAgeDoesNotCreateActivityHistory: true,
      strategyLabelsAreForAggregationOnly: true, noAutomaticEnforcement: true,
      noPrivateRelationshipInference: true, noProductionPolicySelected: true,
    },
  };
}

export function exportWaveFarmingMarkdown(report: WaveFarmingReport): string {
  return [
    `# Repeated-wave reputation-farming stress test: ${report.runId}`, "",
    `- Seeds: ${report.seeds.join(", ")}`, `- Experiment rows: ${report.rows.length}`,
    "- 30-day rolling exposure caps are measured over the full campaign timeline, not reset manually between waves.",
    "- Exposure is a simulation metric, not money, profit, a reputation score, or an enforcement decision.", "",
    "| Strategy | Age cohort | Accounts/wave | Interval | Waves | Unique accounts | Exchanges | Exposure/account | Exposure/exchange | Cap pressure | Max account window | Max source window |",
    "|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ...report.rows.map(r => `| ${r.strategy} | ${r.ageCohort} | ${r.accountsPerWave} | ${r.intervalDays}d | ${r.waveCount} | ${r.uniqueControlledAccounts} | ${r.completedExchanges} | ${r.exposurePerAccount.toFixed(3)} | ${r.exposurePerExchange.toFixed(3)} | ${(r.capPressureRate * 100).toFixed(1)}% | ${r.maxAccountWindowExposure.toFixed(3)} | ${r.maxSingleSourceWindowExposure.toFixed(3)} |`),
    "", "## Interpretation",
    "- fresh_cohorts creates new controlled identities at every wave; reused_accounts repeats activity with the same identities and pairs.",
    "- Intervals of 7, 14, 30 and 31 days test overlapping rolling windows and the boundary just beyond 30 days.",
    "- Account age is varied separately from activity history. A dormant account starts with zero direct completed exchanges.",
    "- Repeated-wave results do not imply that ordinary users with recurring activity are abusive; compare both strategies and organic controls from the short-term report.",
    "- No monetary economics are assumed and no production policy is selected.", "",
  ].join("\n");
}
