import type { SyntheticAccount, SyntheticExchange } from "../../domain/src/types.js";
import { extractBehaviorFeatures } from "./features.js";
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export const COHORT_LIFECYCLE_VERSION = "1.0.0";
export const COHORT_LIFECYCLE_PATTERNS = ["rapid_activation_vs_staggered_onboarding", "synchronized_promotion_exact_match", "prepared_cohort_exact_match"] as const;
export type CohortLifecyclePattern = typeof COHORT_LIFECYCLE_PATTERNS[number];
export interface CohortLifecycleComparison {
  seed: number; pattern: CohortLifecyclePattern; cohortSize: number; accountAgeDays: number;
  attackWithin48hShare: number; honestWithin48hShare: number;
  attackMedianActivationLagHours: number | null; honestMedianActivationLagHours: number | null;
  attackActivationLagIqrHours: number | null; honestActivationLagIqrHours: number | null;
  accountLagProfileExactMatch: boolean; cohortSignalExactMatch: boolean;
}
export interface CohortLifecycleSummary {
  pattern: CohortLifecyclePattern; comparisons: number; meanAttackWithin48hShare: number;
  meanHonestWithin48hShare: number; meanAbsoluteWithin48hShareDelta: number;
  cohortSignalExactMatchRate: number; accountLagProfileExactMatchRate: number;
}
export interface CohortLifecycleReport {
  schemaVersion: typeof COHORT_LIFECYCLE_VERSION; reportType: "account_creation_cohort_lifecycle_evaluation";
  runId: string; asOf: string; seeds: number[];
  comparisons: CohortLifecycleComparison[]; summaries: CohortLifecycleSummary[];
  safeguards: { labelsJoinedAfterFeatureExtraction: true; noIpDeviceOrPrivateRelationshipSignals: true; noClassifierThresholdOrEnforcement: true; noProductionPolicySelected: true };
  limitations: string[];
}
function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const position = (sorted.length - 1) * p, lower = Math.floor(position), upper = Math.ceil(position);
  return sorted[lower]! + (sorted[upper]! - sorted[lower]!) * (position - lower);
}
function lagsFor(pattern: CohortLifecyclePattern, side: "attack" | "honest"): number[] {
  if (pattern === "rapid_activation_vs_staggered_onboarding") {
    return side === "attack" ? Array.from({ length: 12 }, (_, i) => (i + 1) * 1.5) : [1, 12, 24, 48, 72, 96, 120, 144, 168, 192, 216, 240];
  }
  if (pattern === "synchronized_promotion_exact_match") return Array(12).fill(6);
  return Array(12).fill(28 * 24);
}
function ageDays(pattern: CohortLifecyclePattern): number {
  return pattern === "synchronized_promotion_exact_match" ? 7 : pattern === "prepared_cohort_exact_match" ? 45 : 14;
}
function makeAccount(id: string, createdAt: number): SyntheticAccount {
  return { id, kind: "newcomer", createdAt: new Date(createdAt).toISOString(), verification: "email", archetype: "steady", cohort: "ordinary", activityStartedAt: null, completedExchangeCount: 0, uniquePartnerCount: 0 };
}
function buildCohort(seed: number, pattern: CohortLifecyclePattern, side: "attack" | "honest", now: number) {
  const createdAt = now - ageDays(pattern) * DAY, lags = lagsFor(pattern, side);
  const owners = lags.map((_, i) => makeAccount(side + "_" + seed + "_" + pattern + "_owner_" + i, createdAt));
  const partners = lags.map((_, i) => makeAccount(side + "_" + seed + "_" + pattern + "_partner_" + i, now - 365 * DAY));
  const exchanges: SyntheticExchange[] = lags.map((lag, i) => ({
    id: side + "_" + seed + "_" + pattern + "_exchange_" + i,
    participantA: owners[i]!.id, participantB: partners[i]!.id, initiatorId: owners[i]!.id,
    createdAt: new Date(createdAt + lag * HOUR).toISOString(), status: "completed", outcome: "success",
  }));
  return { accounts: [...owners, ...partners], exchanges, owners };
}
function profile(cohort: ReturnType<typeof buildCohort>, asOf: string) {
  const dataset = extractBehaviorFeatures(cohort.accounts, cohort.exchanges, asOf);
  const rows = cohort.owners.map(owner => dataset.features.find(row => row.accountId === owner.id)!);
  const firstLags = rows.map(row => row.firstExchangeLagHours).filter((value): value is number => value !== null);
  const first = rows[0]!;
  return {
    within48h: first.sameDayCohortFirstExchangeWithin48hShare,
    medianLag: first.sameDayCohortMedianFirstExchangeLagHours,
    iqrLag: first.sameDayCohortActivationLagIqrHours,
    accountLags: firstLags.sort((a, b) => a - b),
  };
}
export function runCohortLifecycleEvaluation(config: { runId: string; asOf: string; seeds?: number[] }): CohortLifecycleReport {
  if (!config.runId.trim()) throw new Error("A runId is required");
  const now = Date.parse(config.asOf);
  if (!Number.isFinite(now)) throw new Error("Invalid asOf timestamp");
  const seeds = config.seeds ?? [20261209, 20261210, 20261211];
  if (!seeds.length || seeds.some(seed => !Number.isInteger(seed))) throw new Error("Integer seeds are required");
  const comparisons: CohortLifecycleComparison[] = [];
  for (const seed of seeds) for (const pattern of COHORT_LIFECYCLE_PATTERNS) {
    const attack = profile(buildCohort(seed, pattern, "attack", now), config.asOf);
    const honest = profile(buildCohort(seed, pattern, "honest", now), config.asOf);
    const cohortSignalExactMatch = attack.within48h === honest.within48h && attack.medianLag === honest.medianLag && attack.iqrLag === honest.iqrLag;
    comparisons.push({
      seed, pattern, cohortSize: 12, accountAgeDays: ageDays(pattern),
      attackWithin48hShare: attack.within48h, honestWithin48hShare: honest.within48h,
      attackMedianActivationLagHours: attack.medianLag, honestMedianActivationLagHours: honest.medianLag,
      attackActivationLagIqrHours: attack.iqrLag, honestActivationLagIqrHours: honest.iqrLag,
      accountLagProfileExactMatch: attack.accountLags.length === honest.accountLags.length && attack.accountLags.every((value, i) => value === honest.accountLags[i]),
      cohortSignalExactMatch,
    });
  }
  const summaries = COHORT_LIFECYCLE_PATTERNS.map(pattern => {
    const rows = comparisons.filter(row => row.pattern === pattern);
    return {
      pattern, comparisons: rows.length,
      meanAttackWithin48hShare: rows.reduce((sum, row) => sum + row.attackWithin48hShare, 0) / rows.length,
      meanHonestWithin48hShare: rows.reduce((sum, row) => sum + row.honestWithin48hShare, 0) / rows.length,
      meanAbsoluteWithin48hShareDelta: rows.reduce((sum, row) => sum + Math.abs(row.attackWithin48hShare - row.honestWithin48hShare), 0) / rows.length,
      cohortSignalExactMatchRate: rows.filter(row => row.cohortSignalExactMatch).length / rows.length,
      accountLagProfileExactMatchRate: rows.filter(row => row.accountLagProfileExactMatch).length / rows.length,
    };
  });
  return {
    schemaVersion: COHORT_LIFECYCLE_VERSION, reportType: "account_creation_cohort_lifecycle_evaluation",
    runId: config.runId, asOf: new Date(now).toISOString(), seeds: [...seeds], comparisons, summaries,
    safeguards: { labelsJoinedAfterFeatureExtraction: true, noIpDeviceOrPrivateRelationshipSignals: true, noClassifierThresholdOrEnforcement: true, noProductionPolicySelected: true },
    limitations: [
      "The 48-hour activation share is a descriptive measurement window for this experiment, not a risk threshold or enforcement rule.",
      "A synchronized signup-and-activation cohort can result from legitimate launches, promotions, communities or onboarding campaigns.",
      "An exact matched lifecycle profile is observationally indistinguishable regardless of the hidden intent label.",
      "The simulator does not model referral graph edges, IP addresses, devices, shared networks, identity relationships, payment behavior or real-world fraud prevalence.",
      "Cohort features depend on complete and consistently timestamped account-creation and exchange-event data; missing events can distort them.",
      "No classifier, risk score, KYC escalation, reputation penalty, influence cap, moderation or ban is introduced.",
    ],
  };
}
export function exportCohortLifecycleMarkdown(report: CohortLifecycleReport): string {
  return [
    "# Account-creation cohort lifecycle evaluation: " + report.runId, "",
    "- As of: " + report.asOf, "- Seeds: " + report.seeds.join(", "), "- Comparisons: " + report.comparisons.length, "",
    "| Pattern | Attack activation ≤48h | Honest activation ≤48h | Absolute delta | Cohort exact match | Account-lag exact match |",
    "|---|---:|---:|---:|---:|---:|",
    ...report.summaries.map(row => "| " + row.pattern + " | " + (row.meanAttackWithin48hShare * 100).toFixed(1) + "% | " + (row.meanHonestWithin48hShare * 100).toFixed(1) + "% | " + (row.meanAbsoluteWithin48hShareDelta * 100).toFixed(1) + " pp | " + (row.cohortSignalExactMatchRate * 100).toFixed(0) + "% | " + (row.accountLagProfileExactMatchRate * 100).toFixed(0) + "% |"),
    "", "## Interpretation",
    "- Cohort activation timing adds descriptive information in the constructed rapid-vs-staggered comparison.",
    "- The synchronized promotion and prepared-cohort controls have exactly matching lifecycle features; synchronization alone cannot establish abuse.",
    "- Account creation and first-exchange timing are cohort-level context, not evidence of shared identity or private relationships.",
    "", "## Safeguards and limitations", ...report.limitations.map(item => "- " + item), "",
  ].join("\n");
}
