import type { SyntheticAccount, SyntheticExchange } from "../../domain/src/types.js";
import { extractBehaviorFeatures, type AccountBehaviorFeatures } from "./features.js";

const DAY = 86_400_000;
export const COMBINED_SIGNAL_VERSION = "1.0.0";
export const SIGNAL_FAMILIES = {
  temporal: ["accountAgeDays", "exchangesLast48h", "exchangesLast7d", "exchangesPrevious30d", "recent7dVsPrior30dRateRatio", "activityReturnAfter14dGap", "activeDaysLast7d", "createdAccountsSameDay", "createdAccountsLast7d"],
  counterpartyConcentration: ["uniqueCounterpartyCount", "topCounterpartyShare", "counterpartyHhi"],
  reciprocity: ["directionalPartnerCount", "reciprocalPartnerCount", "reciprocalPartnerShare"],
} as const satisfies Record<string, readonly (keyof AccountBehaviorFeatures)[]>;
export const COMBINED_SIGNAL_PATTERNS = ["fresh_burst_concentrated_vs_broad", "dormant_return_concentrated_vs_broad", "repeat_pair_abuse_vs_honest", "honest_small_community_repeat_pair", "honest_seasonal_return_reciprocal", "honest_launch_promotion_broad"] as const;
export type CombinedSignalPattern = typeof COMBINED_SIGNAL_PATTERNS[number];
type Family = keyof typeof SIGNAL_FAMILIES;
type Value = number | boolean | null;

export interface CombinedSignalPair {
  seed: number;
  pattern: CombinedSignalPattern;
  attackAccountId: string;
  honestAccountId: string;
  exactMatchByFamily: Record<Family, boolean>;
  exactCombinedMatch: boolean;
  differingFeatures: string[];
  attackFeatures: Partial<Record<keyof AccountBehaviorFeatures, Value>>;
  honestFeatures: Partial<Record<keyof AccountBehaviorFeatures, Value>>;
}
export interface CombinedSignalSummary {
  pattern: CombinedSignalPattern;
  pairCount: number;
  temporalExactMatchRate: number;
  concentrationExactMatchRate: number;
  reciprocityExactMatchRate: number;
  combinedExactMatchRate: number;
  meanAbsoluteTopCounterpartyShareDelta: number;
  meanAbsoluteCounterpartyHhiDelta: number;
  meanAbsoluteReciprocalShareDelta: number;
}
export interface CombinedSignalReport {
  schemaVersion: typeof COMBINED_SIGNAL_VERSION;
  reportType: "combined_signal_family_evaluation";
  runId: string;
  asOf: string;
  seeds: number[];
  pairCount: number;
  pairs: CombinedSignalPair[];
  summaries: CombinedSignalSummary[];
  safeguards: {
    evaluationLabelsNeverEnterFeatureExtraction: true;
    accountAgeAndExchangeScheduleMatchedWithinPairs: true;
    noClassifierOrThreshold: true;
    noAutomaticEnforcement: true;
    noPrivateRelationshipInference: true;
    noProductionPolicySelected: true;
  };
  interpretationLimits: string[];
}
function iso(at: number): string { return new Date(at).toISOString(); }
function makeAccount(id: string, createdAt: number): SyntheticAccount {
  return { id, kind: "newcomer", createdAt: iso(createdAt), verification: "email", archetype: "steady", cohort: "ordinary", activityStartedAt: null, completedExchangeCount: 0, uniquePartnerCount: 0 };
}
function schedule(pattern: CombinedSignalPattern, now: number): number[] {
  if (pattern === "fresh_burst_concentrated_vs_broad") return [-3, -2, -1, 0].map(d => now + d * DAY);
  if (pattern === "dormant_return_concentrated_vs_broad") return [-45, -2, -1, 0].map(d => now + d * DAY);
  if (pattern === "honest_small_community_repeat_pair") return [-28, -14, -2, -1].map(d => now + d * DAY);
  if (pattern === "honest_seasonal_return_reciprocal") return [-60, -45, -2, -1].map(d => now + d * DAY);
  if (pattern === "honest_launch_promotion_broad") return [-3, -2, -1, 0].map(d => now + d * DAY);
  return [-30, -15, -2, -1].map(d => now + d * DAY);
}
function values(row: AccountBehaviorFeatures, keys: readonly (keyof AccountBehaviorFeatures)[]): Value[] {
  return keys.map(key => row[key] as Value);
}
function exact(a: Value[], b: Value[]): boolean { return a.length === b.length && a.every((v, i) => v === b[i]); }
function selected(row: AccountBehaviorFeatures): Partial<Record<keyof AccountBehaviorFeatures, Value>> {
  const keys = [...SIGNAL_FAMILIES.temporal, ...SIGNAL_FAMILIES.counterpartyConcentration, ...SIGNAL_FAMILIES.reciprocity];
  return Object.fromEntries(keys.map(key => [key, row[key] as Value]));
}
function meanDelta(rows: CombinedSignalPair[], key: keyof AccountBehaviorFeatures): number {
  const deltas = rows.map(row => {
    const a = row.attackFeatures[key], b = row.honestFeatures[key];
    return typeof a === "number" && typeof b === "number" ? Math.abs(a - b) : null;
  }).filter((v): v is number => v !== null);
  return deltas.length ? deltas.reduce((s, v) => s + v, 0) / deltas.length : 0;
}
export function runCombinedSignalEvaluation(config: { runId: string; asOf: string; seeds?: number[] }): CombinedSignalReport {
  if (!config.runId.trim()) throw new Error("A runId is required");
  const now = Date.parse(config.asOf);
  if (!Number.isFinite(now)) throw new Error("Invalid asOf timestamp");
  const seeds = config.seeds ?? [20261209, 20261210, 20261211];
  if (!seeds.length || seeds.some(seed => !Number.isInteger(seed))) throw new Error("Integer seeds are required");
  const pairs: CombinedSignalPair[] = [];
  for (const seed of seeds) for (const pattern of COMBINED_SIGNAL_PATTERNS) {
    const ageDays = pattern === "fresh_burst_concentrated_vs_broad" ? 5 : pattern === "dormant_return_concentrated_vs_broad" ? 60 : pattern === "honest_small_community_repeat_pair" ? 45 : pattern === "honest_seasonal_return_reciprocal" ? 150 : pattern === "honest_launch_promotion_broad" ? 12 : 120;
    const createdAt = now - ageDays * DAY;
    const times = schedule(pattern, now);
    const buildSide = (side: "attack" | "honest", broad: boolean) => {
      const ownerId = `${side}_${seed}_${pattern}`;
      const partners = Array.from({ length: 4 }, (_, i) => `${side}_partner_${seed}_${pattern}_${i}`);
      const accounts = [makeAccount(ownerId, createdAt), ...partners.map(id => makeAccount(id, createdAt))];
      const exchanges: SyntheticExchange[] = times.map((at, index) => {
        const partner = broad ? partners[index]! : partners[0]!;
        const initiatorId = broad ? ownerId : (index % 2 === 0 ? ownerId : partner);
        return { id: `${side}_exchange_${seed}_${pattern}_${index}`, participantA: ownerId, participantB: partner, initiatorId, createdAt: iso(at), status: "completed", outcome: "success" };
      });
      return { accounts, exchanges, ownerId };
    };
    const matchedHonestTopology = pattern.startsWith("honest_");
    const matchedBroadTopology = pattern === "honest_launch_promotion_broad";
    const attackSide = buildSide("attack", matchedHonestTopology && matchedBroadTopology);
    const honestSide = buildSide("honest", matchedHonestTopology ? matchedBroadTopology : pattern !== "repeat_pair_abuse_vs_honest");
    const dataset = extractBehaviorFeatures([...attackSide.accounts, ...honestSide.accounts], [...attackSide.exchanges, ...honestSide.exchanges], config.asOf);
    const byId = new Map(dataset.features.map(row => [row.accountId, row]));
    const attack = byId.get(attackSide.ownerId)!;
    const honest = byId.get(honestSide.ownerId)!;
    const exactMatchByFamily = {
      temporal: exact(values(attack, SIGNAL_FAMILIES.temporal), values(honest, SIGNAL_FAMILIES.temporal)),
      counterpartyConcentration: exact(values(attack, SIGNAL_FAMILIES.counterpartyConcentration), values(honest, SIGNAL_FAMILIES.counterpartyConcentration)),
      reciprocity: exact(values(attack, SIGNAL_FAMILIES.reciprocity), values(honest, SIGNAL_FAMILIES.reciprocity)),
    };
    const attackFeatures = selected(attack), honestFeatures = selected(honest);
    const differingFeatures = Object.keys(attackFeatures).filter(key => attackFeatures[key as keyof AccountBehaviorFeatures] !== honestFeatures[key as keyof AccountBehaviorFeatures]);
    pairs.push({
      seed, pattern, attackAccountId: attackSide.ownerId, honestAccountId: honestSide.ownerId,
      exactMatchByFamily, exactCombinedMatch: Object.values(exactMatchByFamily).every(Boolean),
      differingFeatures, attackFeatures, honestFeatures,
    });
  }
  const summaries = COMBINED_SIGNAL_PATTERNS.map(pattern => {
    const rows = pairs.filter(row => row.pattern === pattern);
    const rate = (family: Family | "combined") => rows.filter(row => family === "combined" ? row.exactCombinedMatch : row.exactMatchByFamily[family]).length / rows.length;
    return {
      pattern, pairCount: rows.length, temporalExactMatchRate: rate("temporal"),
      concentrationExactMatchRate: rate("counterpartyConcentration"), reciprocityExactMatchRate: rate("reciprocity"),
      combinedExactMatchRate: rate("combined"),
      meanAbsoluteTopCounterpartyShareDelta: meanDelta(rows, "topCounterpartyShare"),
      meanAbsoluteCounterpartyHhiDelta: meanDelta(rows, "counterpartyHhi"),
      meanAbsoluteReciprocalShareDelta: meanDelta(rows, "reciprocalPartnerShare"),
    };
  });
  return {
    schemaVersion: COMBINED_SIGNAL_VERSION, reportType: "combined_signal_family_evaluation",
    runId: config.runId, asOf: new Date(now).toISOString(), seeds: [...seeds], pairCount: pairs.length, pairs, summaries,
    safeguards: {
      evaluationLabelsNeverEnterFeatureExtraction: true, accountAgeAndExchangeScheduleMatchedWithinPairs: true,
      noClassifierOrThreshold: true, noAutomaticEnforcement: true, noPrivateRelationshipInference: true, noProductionPolicySelected: true,
    },
    interpretationLimits: [
      "Temporal, concentration and reciprocity are separate feature families, but columns within a family can be correlated; do not count every column as independent evidence.",
      "The first two comparisons hold account age, exchange count, timestamps and creation-cohort size constant while varying partner concentration and initiation direction.",
      "The repeat-pair comparison and the three richer honest controls deliberately give both labels the same observable partner topology and directionality; exact overlap is expected.",
      "The small-community control repeats one partner with reciprocal initiation, the seasonal control returns after a long quiet period with reciprocal activity, and the launch-promotion control spreads a fresh burst across four partners.",
      "Promotions, small communities and ordinary recurring partnerships can produce bursts, concentrated counterparties or reciprocal exchanges.",
      "This is a synthetic identifiability experiment, not a prevalence estimate, classifier benchmark, fraud probability or validated production rule.",
      "Evaluation labels are joined only after feature extraction; no IP, device, shared-network or private-relationship inference is used.",
      "No threshold, KYC escalation, reputation penalty, influence cap, moderation or ban is introduced.",
    ],
  };
}
export function exportCombinedSignalMarkdown(report: CombinedSignalReport): string {
  return [
    `# Combined signal-family evaluation: ${report.runId}`, "",
    `- As of: ${report.asOf}`, `- Seeds: ${report.seeds.join(", ")}`, `- Matched pairs: ${report.pairCount}`, "",
    "| Matched comparison | Pairs | Temporal exact | Concentration exact | Reciprocity exact | Combined exact |",
    "|---|---:|---:|---:|---:|---:|",
    ...report.summaries.map(row => `| ${row.pattern} | ${row.pairCount} | ${(row.temporalExactMatchRate * 100).toFixed(0)}% | ${(row.concentrationExactMatchRate * 100).toFixed(0)}% | ${(row.reciprocityExactMatchRate * 100).toFixed(0)}% | ${(row.combinedExactMatchRate * 100).toFixed(0)}% |`),
    "", "| Comparison | Top-counterparty share delta | HHI delta | Reciprocal-share delta |", "|---|---:|---:|---:|",
    ...report.summaries.map(row => `| ${row.pattern} | ${row.meanAbsoluteTopCounterpartyShareDelta.toFixed(3)} | ${row.meanAbsoluteCounterpartyHhiDelta.toFixed(3)} | ${row.meanAbsoluteReciprocalShareDelta.toFixed(3)} |`),
    "", "## Interpretation",
    "- Timing and volume match by design. The experiment asks whether partner-structure families add descriptive information beyond timing alone.",
    "- Fresh-burst and dormant-return attack-labelled accounts repeat one partner and alternate initiation; honest controls distribute the same dated exchanges across four partners.",
    "- The repeat-pair, small-community, seasonal-return and launch-promotion controls deliberately match the attack-labelled account’s observable topology and directionality; they test whether richer honest patterns can still be separated.",
    "- Concentration columns such as top share and HHI are related; none of these features proves intent.",
    "", "## Safeguards and limitations", ...report.interpretationLimits.map(item => `- ${item}`), "",
  ].join("\n");
}
