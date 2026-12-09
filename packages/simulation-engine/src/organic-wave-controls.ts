import type { SyntheticAccount, SyntheticExchange } from "../../domain/src/types.js";
import { SeededRandom } from "./prng.js";
import { measureInfluenceExposure, DEFAULT_INFLUENCE_EXPOSURE_POLICY } from "./influence-exposure.js";

const DAY = 86_400_000;
export const ORGANIC_WAVE_CONTROL_VERSION = "1.0.0";
export const ORGANIC_WAVE_PROFILES = [
  "steady_multi_partner",
  "seasonal_multi_partner",
  "repeat_counterparty",
  "small_community",
] as const;
export type OrganicWaveProfile = typeof ORGANIC_WAVE_PROFILES[number];

export interface OrganicWaveControlConfig {
  runId: string;
  seeds: number[];
  asOf: string;
  accountCounts?: number[];
  intervalsDays?: number[];
  horizonDays?: number;
  ageCohortsDays?: Array<{ id: string; min: number; max: number }>;
}
export interface OrganicWaveControlRow {
  seed: number;
  profile: OrganicWaveProfile;
  ageCohort: string;
  initialAccountAgeDays: number;
  accounts: number;
  intervalDays: number;
  horizonDays: number;
  waveCount: number;
  completedExchanges: number;
  totalExposure: number;
  exposurePerAccount: number;
  exposurePerExchange: number;
  candidateContributions: number;
  cappedContributions: number;
  capPressureRate: number;
  maxAccountWindowExposure: number;
  maxSingleSourceWindowExposure: number;
}
export interface OrganicWaveControlReport {
  schemaVersion: typeof ORGANIC_WAVE_CONTROL_VERSION;
  reportType: "matched_organic_recurring_user_controls";
  runId: string;
  seeds: number[];
  rows: OrganicWaveControlRow[];
  safeguards: {
    profileLabelsAreEvaluationOnly: true;
    noPrivateRelationshipInference: true;
    noAutomaticEnforcement: true;
    noProductionPolicySelected: true;
  };
}

function iso(at: number): string { return new Date(at).toISOString(); }

function buildOrganicScenario(
  seed: number, asOf: number, horizonDays: number, intervalDays: number,
  count: number, age: number, profile: OrganicWaveProfile,
): { accounts: SyntheticAccount[]; exchanges: SyntheticExchange[]; waves: number } {
  const rng = new SeededRandom(seed ^ intervalDays ^ count ^ age ^ profile.length);
  const waves = Math.floor((horizonDays - 1) / intervalDays) + 1;
  const firstActivation = asOf - (waves - 1) * intervalDays * DAY;
  const accounts: SyntheticAccount[] = Array.from({ length: count }, (_, i) => ({
    id: `organic_wave_${seed}_${profile}_${intervalDays}_${count}_${i}`,
    kind: "newcomer",
    createdAt: iso(firstActivation - age * DAY),
    verification: "email",
    archetype: profile === "repeat_counterparty" ? "single_partner" : profile === "seasonal_multi_partner" ? "returning" : "multi_partner",
    cohort: "ordinary",
    activityStartedAt: null,
    completedExchangeCount: 0,
    uniquePartnerCount: 0,
  }));
  const exchanges: SyntheticExchange[] = [];
  for (let wave = 0; wave < waves; wave++) {
    const activation = firstActivation + wave * intervalDays * DAY;
    const order = Array.from({ length: count }, (_, i) => i);
    // Rotate/shuffle the partner order deterministically; profile labels never enter exposure measurement.
    if (profile === "steady_multi_partner" || profile === "seasonal_multi_partner") {
      for (let i = order.length - 1; i > 0; i--) {
        const j = rng.int(0, i);
        [order[i], order[j]] = [order[j]!, order[i]!];
      }
    }
    for (let i = 0; i < count * 3; i++) {
      const actorIndex = order[i % count]!;
      let partnerIndex: number;
      if (profile === "repeat_counterparty") {
        partnerIndex = (actorIndex + 1) % count;
      } else if (profile === "small_community") {
        const groupStart = Math.floor(actorIndex / Math.max(2, Math.ceil(count / 3))) * Math.max(2, Math.ceil(count / 3));
        const groupSize = Math.min(count - groupStart, Math.max(2, Math.ceil(count / 3)));
        partnerIndex = groupStart + ((actorIndex - groupStart + 1 + Math.floor(i / count)) % groupSize);
      } else {
        const offset = profile === "seasonal_multi_partner" ? 1 + ((Math.floor(i / count) + wave) % (count - 1)) : 1 + ((Math.floor(i / count) + wave * 2) % (count - 1));
        partnerIndex = (actorIndex + offset) % count;
      }
      if (partnerIndex === actorIndex) partnerIndex = (partnerIndex + 1) % count;
      const a = accounts[actorIndex]!;
      const b = accounts[partnerIndex]!;
      exchanges.push({
        id: `organic_wave_exchange_${seed}_${profile}_${intervalDays}_${count}_${wave}_${i}`,
        participantA: a.id,
        participantB: b.id,
        initiatorId: rng.bool() ? a.id : b.id,
        createdAt: iso(activation + Math.floor(i / Math.max(1, count * 3)) * DAY),
        status: "completed",
        outcome: "success",
      });
    }
  }
  return { accounts, exchanges, waves };
}

export function runOrganicWaveControlSimulation(config: OrganicWaveControlConfig): OrganicWaveControlReport {
  if (!config.runId.trim() || !config.seeds.length || config.seeds.some(x => !Number.isInteger(x))) throw new Error("A runId and integer seeds are required");
  const asOf = Date.parse(config.asOf);
  if (!Number.isFinite(asOf)) throw new Error("Invalid asOf timestamp");
  const horizon = config.horizonDays ?? 90;
  const counts = config.accountCounts ?? [5, 10, 20, 50];
  const intervals = config.intervalsDays ?? [7, 14, 30, 31];
  const cohorts = config.ageCohortsDays ?? [
    { id: "0_7d", min: 0, max: 7 }, { id: "8_30d", min: 8, max: 30 },
    { id: "31_90d", min: 31, max: 90 }, { id: "91_180d", min: 91, max: 180 },
    { id: "over_180d", min: 181, max: 365 },
  ];
  if (!Number.isInteger(horizon) || horizon < 1 || horizon > 365 ||
      counts.some(x => !Number.isInteger(x) || x < 3 || x > 50) ||
      intervals.some(x => !Number.isInteger(x) || x < 1 || x > horizon) ||
      cohorts.some(x => !x.id || !Number.isInteger(x.min) || !Number.isInteger(x.max) || x.min < 0 || x.max < x.min)) {
    throw new RangeError("Invalid organic wave simulation dimensions");
  }
  const rows: OrganicWaveControlRow[] = [];
  for (const seed of config.seeds) for (const cohort of cohorts) for (const count of counts)
    for (const interval of intervals) for (const profile of ORGANIC_WAVE_PROFILES) {
      const rng = new SeededRandom(seed + count * 31 + interval * 17 + cohort.min + profile.length);
      const age = rng.int(cohort.min, cohort.max);
      const scenario = buildOrganicScenario(seed, asOf, horizon, interval, count, age, profile);
      const exposure = measureInfluenceExposure(scenario.accounts, scenario.exchanges, DEFAULT_INFLUENCE_EXPOSURE_POLICY);
      const total = exposure.totals.totalExposure;
      const candidates = exposure.totals.candidateContributions;
      rows.push({
        seed, profile, ageCohort: cohort.id, initialAccountAgeDays: age, accounts: count,
        intervalDays: interval, horizonDays: horizon, waveCount: scenario.waves,
        completedExchanges: exposure.totals.completedExchanges, totalExposure: total,
        exposurePerAccount: total / count,
        exposurePerExchange: exposure.totals.completedExchanges ? total / exposure.totals.completedExchanges : 0,
        candidateContributions: candidates, cappedContributions: exposure.totals.cappedContributions,
        capPressureRate: candidates ? exposure.totals.cappedContributions / candidates : 0,
        maxAccountWindowExposure: exposure.totals.maxAccountWindowExposure,
        maxSingleSourceWindowExposure: exposure.totals.maxSingleSourceWindowExposure,
      });
    }
  return {
    schemaVersion: ORGANIC_WAVE_CONTROL_VERSION, reportType: "matched_organic_recurring_user_controls",
    runId: config.runId, seeds: [...config.seeds], rows,
    safeguards: {
      profileLabelsAreEvaluationOnly: true, noPrivateRelationshipInference: true,
      noAutomaticEnforcement: true, noProductionPolicySelected: true,
    },
  };
}

export function exportOrganicWaveControlMarkdown(report: OrganicWaveControlReport): string {
  return [
    `# Matched organic recurring-user controls: ${report.runId}`, "",
    `- Seeds: ${report.seeds.join(", ")}`, `- Experiment rows: ${report.rows.length}`,
    "- Each control is volume-matched to the wave attack: three completed exchanges per account per wave.",
    "- Profile labels are evaluation-only; the exposure calculation receives only accounts and completed exchanges.",
    "- Cap pressure is a constrained-contribution share, not a false-positive rate or evidence of abuse.", "",
    "| Profile | Age cohort | Accounts | Interval | Waves | Exchanges | Exposure/account | Exposure/exchange | Cap pressure |",
    "|---|---|---:|---:|---:|---:|---:|---:|---:|",
    ...report.rows.map(r => `| ${r.profile} | ${r.ageCohort} | ${r.accounts} | ${r.intervalDays}d | ${r.waveCount} | ${r.completedExchanges} | ${r.exposurePerAccount.toFixed(3)} | ${r.exposurePerExchange.toFixed(3)} | ${(r.capPressureRate * 100).toFixed(1)}% |`),
    "", "## Control profiles",
    "- steady_multi_partner: recurring exchanges with partner rotation across waves.",
    "- seasonal_multi_partner: burst-like returns at the same intervals, with a rotating set of counterparties.",
    "- repeat_counterparty: repeated counterparties; included to test overlap, not to imply a private relationship.",
    "- small_community: repeated activity inside small synthetic groups; group membership is not a relationship inference.",
    "", "## Interpretation limits",
    "- These are deliberately synthetic recurring patterns, not a representative estimate of real-user prevalence.",
    "- A 31-day return is not inherently suspicious; seasonal honest activity can have the same cadence as a rolling-window evasion test.",
    "- No classifier, automatic KYC, penalty, moderation, ban, relationship inference, or production policy is introduced.", "",
  ].join("\n");
}
