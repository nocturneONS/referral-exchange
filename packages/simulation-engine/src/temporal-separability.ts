import type { SyntheticAccount, SyntheticExchange } from "../../domain/src/types.js";
import { extractBehaviorFeatures, type AccountBehaviorFeatures } from "./features.js";

const DAY = 86_400_000;
export const TEMPORAL_SEPARABILITY_VERSION = "1.0.0";
export const MATCHED_TEMPORAL_PATTERNS = [
  "recent_burst",
  "return_after_dormancy",
  "new_account_cohort",
] as const;
export type MatchedTemporalPattern = typeof MATCHED_TEMPORAL_PATTERNS[number];

export interface MatchedPairResult {
  seed: number;
  pattern: MatchedTemporalPattern;
  attackAccountId: string;
  honestAccountId: string;
  exactFeatureMatch: boolean;
  differingFeatures: string[];
  comparedFeatureCount: number;
}
export interface TemporalSeparabilityReport {
  schemaVersion: typeof TEMPORAL_SEPARABILITY_VERSION;
  reportType: "matched_temporal_signal_separability";
  runId: string;
  asOf: string;
  pairCount: number;
  exactMatchCount: number;
  exactMatchRate: number;
  pairs: MatchedPairResult[];
  featureInterpretation: Array<{
    pattern: MatchedTemporalPattern;
    pairs: number;
    exactMatches: number;
    exactMatchRate: number;
  }>;
  safeguards: {
    labelsAreEvaluationOnly: true;
    extractorReceivesOnlyAccountsAndExchanges: true;
    noClassifierOrThreshold: true;
    noAutomaticEnforcement: true;
    noPrivateRelationshipInference: true;
    noProductionPolicySelected: true;
  };
  limitations: string[];
}

function iso(ms: number): string { return new Date(ms).toISOString(); }
function makeAccount(id: string, createdAt: number): SyntheticAccount {
  return {
    id, kind: "newcomer", createdAt: iso(createdAt), verification: "email",
    archetype: "steady", cohort: "ordinary", activityStartedAt: null,
    completedExchangeCount: 0, uniquePartnerCount: 0,
  };
}
function schedule(pattern: MatchedTemporalPattern, now: number): number[] {
  if (pattern === "recent_burst") return [-15, -10, -2, -1].map(days => now + days * DAY);
  if (pattern === "return_after_dormancy") return [-45, -2, -1].map(days => now + days * DAY);
  return [-4, -3, -1, 0].map(days => now + days * DAY);
}
function featureValues(row: AccountBehaviorFeatures): Array<[string, number | string | boolean | null]> {
  return Object.entries(row)
    .filter(([key]) => key !== "accountId")
    .sort(([a], [b]) => a.localeCompare(b)) as Array<[string, number | string | boolean | null]>;
}

/**
 * Builds paired attack-labelled and honest-labelled accounts with exactly the same
 * observable event histories. Labels are retained outside the extractor.
 */
export function runTemporalSeparabilitySimulation(config: {
  runId: string;
  asOf: string;
  seeds?: number[];
}): TemporalSeparabilityReport {
  if (!config.runId.trim()) throw new Error("A runId is required");
  const now = Date.parse(config.asOf);
  if (!Number.isFinite(now)) throw new Error("Invalid asOf timestamp");
  const seeds = config.seeds ?? [20261209, 20261210, 20261211];
  if (!seeds.length || seeds.some(seed => !Number.isInteger(seed))) throw new Error("Integer seeds are required");

  const accounts: SyntheticAccount[] = [];
  const exchanges: SyntheticExchange[] = [];
  const labels: Array<{ seed: number; pattern: MatchedTemporalPattern; attack: string; honest: string }> = [];

  for (const seed of seeds) for (const pattern of MATCHED_TEMPORAL_PATTERNS) {
    const ageDays = pattern === "recent_burst" ? 20 : pattern === "return_after_dormancy" ? 60 : 5;
    const createdAt = now - ageDays * DAY;
    const attackId = `attack_${seed}_${pattern}`;
    const honestId = `honest_${seed}_${pattern}`;
    const attackPartner = `attack_partner_${seed}_${pattern}`;
    const honestPartner = `honest_partner_${seed}_${pattern}`;
    accounts.push(
      makeAccount(attackId, createdAt), makeAccount(honestId, createdAt),
      makeAccount(attackPartner, createdAt), makeAccount(honestPartner, createdAt),
    );
    for (const [owner, partner, side] of [
      [attackId, attackPartner, "attack"],
      [honestId, honestPartner, "honest"],
    ] as const) {
      schedule(pattern, now).forEach((at, index) => exchanges.push({
        id: `${side}_${seed}_${pattern}_${index}`,
        participantA: owner, participantB: partner, initiatorId: owner,
        createdAt: iso(at), status: "completed", outcome: "success",
      }));
    }
    labels.push({ seed, pattern, attack: attackId, honest: honestId });
  }

  // The extractor receives only observable account and exchange records.
  const dataset = extractBehaviorFeatures(accounts, exchanges, config.asOf);
  const byId = new Map(dataset.features.map(row => [row.accountId, row]));
  const pairs: MatchedPairResult[] = labels.map(label => {
    const attack = byId.get(label.attack)!;
    const honest = byId.get(label.honest)!;
    const a = featureValues(attack);
    const b = featureValues(honest);
    const differingFeatures = a.filter(([key, value], index) =>
      value !== b[index]?.[1] || key !== b[index]?.[0]).map(([key]) => key);
    return {
      seed: label.seed, pattern: label.pattern,
      attackAccountId: label.attack, honestAccountId: label.honest,
      exactFeatureMatch: differingFeatures.length === 0,
      differingFeatures, comparedFeatureCount: a.length,
    };
  });
  const featureInterpretation = MATCHED_TEMPORAL_PATTERNS.map(pattern => {
    const rows = pairs.filter(pair => pair.pattern === pattern);
    const exactMatches = rows.filter(pair => pair.exactFeatureMatch).length;
    return { pattern, pairs: rows.length, exactMatches, exactMatchRate: rows.length ? exactMatches / rows.length : 0 };
  });
  const exactMatchCount = pairs.filter(pair => pair.exactFeatureMatch).length;
  return {
    schemaVersion: TEMPORAL_SEPARABILITY_VERSION,
    reportType: "matched_temporal_signal_separability",
    runId: config.runId, asOf: dataset.asOf, pairCount: pairs.length,
    exactMatchCount, exactMatchRate: pairs.length ? exactMatchCount / pairs.length : 0,
    pairs, featureInterpretation,
    safeguards: {
      labelsAreEvaluationOnly: true, extractorReceivesOnlyAccountsAndExchanges: true,
      noClassifierOrThreshold: true, noAutomaticEnforcement: true,
      noPrivateRelationshipInference: true, noProductionPolicySelected: true,
    },
    limitations: [
      "Each attack-labelled account is deliberately paired with an honest-labelled account having the same observable account age and event history.",
      "Exact feature equality demonstrates an identifiability limit: no detector using only these features can distinguish the paired cases.",
      "The labels are synthetic experiment ground truth, not observable evidence and never enter feature extraction.",
      "This is a counterexample test, not a prevalence estimate, classifier benchmark, fraud probability or production threshold.",
      "Legitimate promotions, launches, seasonal returns and coordinated abuse can produce overlapping temporal patterns.",
    ],
  };
}

export function exportTemporalSeparabilityMarkdown(report: TemporalSeparabilityReport): string {
  return [
    `# Matched temporal-signal separability: ${report.runId}`, "",
    `- As of: ${report.asOf}`,
    `- Matched attack/honest pairs: ${report.pairCount}`,
    `- Exact observable-feature matches: ${report.exactMatchCount} (${(report.exactMatchRate * 100).toFixed(1)}%)`, "",
    "| Pattern | Pairs | Exact matches | Exact-match rate |",
    "|---|---:|---:|---:|",
    ...report.featureInterpretation.map(row => `| ${row.pattern} | ${row.pairs} | ${row.exactMatches} | ${(row.exactMatchRate * 100).toFixed(1)}% |`),
    "", "## What this establishes",
    "- The experiment deliberately matches account age and every observable event in each attack/honest pair; only the evaluation label differs.",
    "- When feature vectors are identical, temporal features cannot tell whether the burst, dormant return or signup cohort came from abuse or a legitimate launch/promotion/seasonal event.",
    "- Temporal features can describe *when* behavior occurs and compare it with an account's own history, but cannot establish intent.",
    "- A real-world evaluation must include independently collected honest launch, seasonal and returning-user samples; synthetic labels cannot substitute for that evidence.",
    "", "## Safeguards",
    "- Evaluation labels are kept outside the feature extractor.",
    "- No classifier, threshold, score, KYC escalation, reputation penalty, influence cap, moderation action or ban is introduced.",
    "- No IP, device, shared-network or private-relationship inference is used.", "",
    "## Limitations", ...report.limitations.map(item => `- ${item}`), "",
  ].join("\n");
}
