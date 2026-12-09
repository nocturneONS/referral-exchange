import type { SyntheticAccount, SyntheticExchange } from "../../domain/src/types.js";
import { generatePopulation } from "./population.js";
import { SeededRandom } from "./prng.js";
import { measureInfluenceExposure, DEFAULT_INFLUENCE_EXPOSURE_POLICY } from "./influence-exposure.js";

export const SHORT_TERM_VERSION = "1.0.0";
const DAY = 86_400_000;
export const ACCOUNT_AGE_COHORTS = [
  { id: "0_7d", min: 0, max: 7 },
  { id: "8_30d", min: 8, max: 30 },
  { id: "31_90d", min: 31, max: 90 },
  { id: "91_180d", min: 91, max: 180 },
  { id: "over_180d", min: 181, max: 365 },
] as const;
export const SHORT_TERM_ACCOUNT_COUNTS = [5, 10, 20, 50] as const;
export const SHORT_TERM_ACTIVITY_WINDOWS = [1, 2, 7, 14, 30] as const;
export type FarmingPattern = "reciprocal_ring" | "prepared_ring" | "established_hub" | "organic_multi_partner" | "organic_single_partner";

export interface ShortTermConfig {
  runId: string;
  seeds: number[];
  asOf: string;
  totalUsers?: number;
  foundingUsers?: number;
  accountCounts?: number[];
  activityWindowsDays?: number[];
  horizonsDays?: number[];
}
export interface ShortTermRow {
  seed: number;
  scenario: FarmingPattern;
  cohort: string;
  accountAgeDays: number;
  coordinatedAccounts: number;
  activityWindowDays: number;
  evaluationHorizonDays: number;
  completedExchanges: number;
  candidateContributions: number;
  cappedContributions: number;
  capPressureRate: number;
  totalExposure: number;
  exposurePerAccount: number;
  exposurePerCompletedExchange: number;
  accountDaysBeforeActivation: number;
}
export interface ShortTermReport {
  schemaVersion: typeof SHORT_TERM_VERSION;
  reportType: "short_term_reputation_farming_stress_test";
  runId: string;
  seeds: number[];
  rows: ShortTermRow[];
  safeguards: {
    accountAgeIsNotProofOfTrust: true;
    dormantAgeDoesNotCreateActivityHistory: true;
    attackMembershipUsedOnlyForAggregation: true;
    syntheticControlsAreDescriptiveOnly: true;
    noAutomaticEnforcement: true;
    noPrivateRelationshipInference: true;
    noProductionPolicySelected: true;
  };
}

function accountAge(rng: SeededRandom, cohort: typeof ACCOUNT_AGE_COHORTS[number]): number {
  return rng.int(cohort.min, cohort.max);
}
function timestamp(asOf: number, daysAgo: number): string {
  return new Date(asOf - daysAgo * DAY).toISOString();
}
function createAttackExchanges(
  ids: string[], hubId: string | null, pattern: FarmingPattern,
  count: number, windowDays: number, asOf: number, seed: number,
): SyntheticExchange[] {
  const rng = new SeededRandom(seed);
  const rows: SyntheticExchange[] = [];
  for (let i = 0; i < count; i++) {
    let a: string;
    let b: string;
    if (pattern === "established_hub") {
      a = hubId!;
      b = ids[i % ids.length]!;
    } else {
      a = ids[i % ids.length]!;
      b = ids[(i + 1) % ids.length]!;
    }
    const day = windowDays === 1 ? 0 : Math.floor(i * windowDays / count);
    rows.push({
      id: `farm_${seed}_${pattern}_${i}`,
      participantA: a,
      participantB: b,
      initiatorId: rng.bool() ? a : b,
      createdAt: timestamp(asOf, Math.max(0, windowDays - 1 - day)),
      status: "completed",
      outcome: "success",
    });
  }
  return rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}
function createOrganicExchanges(
  accounts: SyntheticAccount[], pattern: "organic_multi_partner" | "organic_single_partner",
  count: number, windowDays: number, asOf: number, seed: number,
): SyntheticExchange[] {
  const rng = new SeededRandom(seed);
  const members = accounts.filter(a => a.kind === "newcomer").slice(0, 20);
  const partners = accounts.filter(a => a.kind === "founding");
  const rows: SyntheticExchange[] = [];
  for (let i = 0; i < count; i++) {
    const member = members[i % members.length]!;
    const partner = pattern === "organic_single_partner"
      ? partners[members.indexOf(member) % partners.length]!
      : partners[rng.int(0, partners.length - 1)]!;
    const day = windowDays === 1 ? 0 : Math.floor(i * windowDays / count);
    rows.push({
      id: `organic_${seed}_${pattern}_${i}`,
      participantA: member.id,
      participantB: partner.id,
      initiatorId: rng.bool() ? member.id : partner.id,
      createdAt: timestamp(asOf, Math.max(0, windowDays - 1 - day)),
      status: "completed",
      outcome: "success",
    });
  }
  return rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}
function measureRow(
  accounts: SyntheticAccount[], exchanges: SyntheticExchange[], groupIds: Set<string>,
  seed: number, scenario: FarmingPattern, cohort: string, age: number,
  count: number, windowDays: number, horizon: number,
): ShortTermRow {
  const cutoff = Date.parse(exchanges.length ? exchanges[exchanges.length - 1]!.createdAt : "1970-01-01") - horizon * DAY;
  const within = exchanges.filter(x => Date.parse(x.createdAt) >= cutoff);
  const report = measureInfluenceExposure(accounts, within, DEFAULT_INFLUENCE_EXPOSURE_POLICY);
  const group = report.accounts.filter(a => groupIds.has(a.accountId));
  const groupExposure = group.reduce((sum, a) => sum + a.receivedExposure, 0);
  const groupCandidates = within.reduce((sum, x) => sum + (groupIds.has(x.participantA) ? 1 : 0) + (groupIds.has(x.participantB) ? 1 : 0), 0);
  const groupCapped = group.reduce((sum, a) => sum + a.cappedContributions, 0);
  const completed = within.length;
  return {
    seed, scenario, cohort, accountAgeDays: age, coordinatedAccounts: count,
    activityWindowDays: windowDays, evaluationHorizonDays: horizon,
    completedExchanges: completed, candidateContributions: groupCandidates,
    cappedContributions: groupCapped,
    capPressureRate: groupCandidates ? groupCapped / groupCandidates : 0,
    totalExposure: groupExposure,
    exposurePerAccount: group.length ? groupExposure / group.length : 0,
    exposurePerCompletedExchange: completed ? groupExposure / completed : 0,
    accountDaysBeforeActivation: count * age,
  };
}

export function runShortTermFarmingSimulation(config: ShortTermConfig): ShortTermReport {
  if (!config.runId.trim() || !config.seeds.length) throw new Error("runId and seeds are required");
  if (config.seeds.some(x => !Number.isInteger(x))) throw new RangeError("Seeds must be integers");
  const asOf = Date.parse(config.asOf);
  if (!Number.isFinite(asOf)) throw new Error("Invalid asOf timestamp");
  const counts = config.accountCounts ?? [...SHORT_TERM_ACCOUNT_COUNTS];
  const windows = config.activityWindowsDays ?? [...SHORT_TERM_ACTIVITY_WINDOWS];
  const horizons = config.horizonsDays ?? [7, 30, 90];
  if (counts.some(x => !Number.isInteger(x) || x < 3 || x > 50) ||
      windows.some(x => !Number.isInteger(x) || x < 1 || x > 30) ||
      horizons.some(x => !Number.isInteger(x) || x < 1 || x > 90)) throw new RangeError("Invalid short-term simulation dimensions");
  const rows: ShortTermRow[] = [];
  for (const seed of config.seeds) {
    for (const cohort of ACCOUNT_AGE_COHORTS) {
      for (const count of counts) {
        for (const windowDays of windows) {
          const population = generatePopulation({
            seed: seed + count + windowDays, totalUsers: Math.max(config.totalUsers ?? 100, count + 12),
            foundingUsers: config.foundingUsers ?? 12, asOf: config.asOf,
          });
          const members = population.accounts.filter(a => a.kind === "newcomer").slice(0, count);
          const rng = new SeededRandom(seed ^ count ^ windowDays ^ cohort.min);
          const ages = members.map(() => accountAge(rng, cohort));
          const attackers = members.map((a, i) => ({
            ...a, createdAt: timestamp(asOf, ages[i]!), completedExchangeCount: 0,
            uniquePartnerCount: 0, activityStartedAt: null, cohort: "adversarial_candidate" as const,
          }));
          const founding = population.accounts.filter(a => a.kind === "founding");
          const accounts = [...founding, ...attackers];
          const prepared = attackers.map((a, i) => ({
            ...a, completedExchangeCount: 3, uniquePartnerCount: 2,
            activityStartedAt: timestamp(asOf, Math.min(ages[i]!, 30)),
          }));
          const preparedAccounts = [...founding, ...prepared];
          const ids = attackers.map(a => a.id);
          const hub = founding[0]!;
          const attackCount = count * 3;
          for (const pattern of ["reciprocal_ring", "prepared_ring", "established_hub"] as const) {
            const scenarioAccounts = pattern === "prepared_ring" ? preparedAccounts : accounts;
            const exchanges = createAttackExchanges(ids, pattern === "established_hub" ? hub.id : null, pattern, attackCount, windowDays, asOf, seed + cohort.min + count);
            for (const horizon of horizons) {
              rows.push(measureRow(scenarioAccounts, exchanges, new Set(ids), seed, pattern, cohort.id,
                Math.round(ages.reduce((s, x) => s + x, 0) / ages.length), count, windowDays, horizon));
            }
          }
        }
      }
    }
    const controlPopulation = generatePopulation({
      seed: seed + 991, totalUsers: config.totalUsers ?? 100,
      foundingUsers: config.foundingUsers ?? 12, asOf: config.asOf,
    });
    for (const windowDays of windows) {
      for (const pattern of ["organic_multi_partner", "organic_single_partner"] as const) {
        const exchanges = createOrganicExchanges(controlPopulation.accounts, pattern, 60, windowDays, asOf, seed + windowDays);
        const ids = new Set(controlPopulation.accounts.filter(a => a.kind === "newcomer").slice(0, 20).map(a => a.id));
        for (const horizon of horizons) rows.push(measureRow(controlPopulation.accounts, exchanges, ids, seed, pattern,
          "honest_control", 0, 20, windowDays, horizon));
      }
    }
  }
  return {
    schemaVersion: SHORT_TERM_VERSION, reportType: "short_term_reputation_farming_stress_test",
    runId: config.runId, seeds: [...config.seeds], rows,
    safeguards: {
      accountAgeIsNotProofOfTrust: true, dormantAgeDoesNotCreateActivityHistory: true,
      attackMembershipUsedOnlyForAggregation: true, syntheticControlsAreDescriptiveOnly: true,
      noAutomaticEnforcement: true, noPrivateRelationshipInference: true, noProductionPolicySelected: true,
    },
  };
}

export function exportShortTermMarkdown(report: ShortTermReport): string {
  const lines = [
    `# Short-term reputation-farming stress test: ${report.runId}`, "",
    `- Schema: ${report.schemaVersion}`, `- Seeds: ${report.seeds.join(", ")}`,
    `- Experiment rows: ${report.rows.length}`,
    "- Scenario-only research. Exposure is a simulation metric, not money, profit, a reputation score, or an enforcement decision.", "",
    "| Scenario | Cohort | Accounts | Mean age (d) | Activity window | Evaluation horizon | Exchanges | Exposure/account | Exposure/exchange | Cap pressure | Account-days |",
    "|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ...report.rows.map(r => `| ${r.scenario} | ${r.cohort} | ${r.coordinatedAccounts} | ${r.accountAgeDays} | ${r.activityWindowDays}d | ${r.evaluationHorizonDays}d | ${r.completedExchanges} | ${r.exposurePerAccount.toFixed(3)} | ${r.exposurePerCompletedExchange.toFixed(3)} | ${(r.capPressureRate * 100).toFixed(1)}% | ${r.accountDaysBeforeActivation} |`),
    "", "## Interpretation safeguards",
    "- Account age is varied independently of prior exchange history; an old dormant account starts with zero completed exchanges in attack cohorts.",
    "- The established hub is an explicit old, active account with seeded direct history. This distinguishes account age from demonstrated activity.",
    "- Organic controls include single-partner and multi-partner patterns. Their cap pressure is not a false-positive rate or evidence of abuse.",
    "- The account-days column is an effort proxy only. No monetary cost, revenue, or fraud profit is assumed.",
    "- No family/friend inference, classifier, automatic KYC, reputation penalty, moderation, or ban is implemented.",
    "- Results do not select a production policy; review user impact and the full distributions before any policy decision.", "",
  ];
  return lines.join("\n");
}
