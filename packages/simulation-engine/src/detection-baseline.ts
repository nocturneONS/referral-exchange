import type { AccountBehaviorFeatures, FeatureDataset } from "./features.js";

export type EvaluationGroupKind = "honest" | "adversarial" | "unknown";
export interface EvaluationGroup {
  label: string;
  kind: EvaluationGroupKind;
  accountIds: string[];
}
export interface DistributionSummary {
  count: number;
  mean: number;
  median: number;
  p90: number;
}
export interface FeatureSeparability {
  feature: string;
  positive: DistributionSummary;
  comparison: DistributionSummary;
  standardizedMeanDifference: number | null;
  cliffsDelta: number | null;
  histogramOverlap: number;
}
export interface GroupEvaluation {
  label: string;
  kind: EvaluationGroupKind;
  sampleSize: number;
  comparisonSize: number;
  features: FeatureSeparability[];
}
export interface DetectionBaselineReport {
  schemaVersion: "1.0.0";
  featureSchemaVersion: string;
  asOf: string;
  accountCount: number;
  groups: GroupEvaluation[];
  limitations: string[];
}

const NUMERIC_FEATURES: Array<keyof AccountBehaviorFeatures> = [
  "accountAgeDays", "activityMaturityDays", "activitySpanDays", "activeDaysIn30d",
  "daysSinceLastExchange", "exchangeCount", "completedCount", "disputedCount",
  "cancelledCount", "pendingCount", "completionShare", "disputeShare",
  "uniqueCounterpartyCount", "topCounterpartyShare", "counterpartyHhi",
  "exchangesLast24h", "exchangesLast7d", "exchangesLast30d", "exchangesLast48h", "exchangesPrevious7d", "exchangesPrevious30d", "recent7dVsPrior30dRateRatio", "activeDaysLast7d", "createdAccountsSameDay", "createdAccountsLast7d",
  "velocityAcceleration7dVs30d", "directionalExchangeCount", "directionalPartnerCount",
  "reciprocalPartnerCount", "reciprocalPartnerShare", "uniqueNetworkDegree",
  "localClusteringCoefficient", "componentSize",
];

function quantile(values: number[], q: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const position = (sorted.length - 1) * q;
  const lower = Math.floor(position), upper = Math.ceil(position);
  return sorted[lower]! + (sorted[upper]! - sorted[lower]!) * (position - lower);
}
function summarize(values: number[]): DistributionSummary {
  return {
    count: values.length,
    mean: values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0,
    median: quantile(values, 0.5),
    p90: quantile(values, 0.9),
  };
}
function variance(values: number[], mean: number): number {
  return values.length > 1 ? values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1) : 0;
}
function cliffsDelta(a: number[], b: number[]): number | null {
  if (!a.length || !b.length) return null;
  const sorted = [...b].sort((x, y) => x - y);
  let greater = 0, less = 0;
  for (const value of a) {
    let lo = 0, hi = sorted.length;
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (sorted[mid]! < value) lo = mid + 1; else hi = mid; }
    const lower = lo;
    lo = 0; hi = sorted.length;
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (sorted[mid]! <= value) lo = mid + 1; else hi = mid; }
    const upper = lo;
    greater += lower;
    less += sorted.length - upper;
  }
  return (greater - less) / (a.length * b.length);
}
function histogramOverlap(a: number[], b: number[], bins = 20): number {
  if (!a.length || !b.length) return 0;
  const min = Math.min(...a, ...b), max = Math.max(...a, ...b);
  if (min === max) return 1;
  const ah = Array<number>(bins).fill(0), bh = Array<number>(bins).fill(0);
  const index = (value: number) => Math.min(bins - 1, Math.floor(((value - min) / (max - min)) * bins));
  for (const value of a) ah[index(value)]++;
  for (const value of b) bh[index(value)]++;
  return ah.reduce((sum, count, i) => sum + Math.min(count / a.length, bh[i]! / b.length), 0);
}

/** Evaluates descriptive feature separation only. Group labels are analyst-side ground truth, never detector inputs. */
export function evaluateFeatureSeparability(dataset: FeatureDataset, groups: EvaluationGroup[]): DetectionBaselineReport {
  const byId = new Map(dataset.features.map(row => [row.accountId, row]));
  if (byId.size !== dataset.features.length) throw new Error("Feature dataset contains duplicate account IDs");
  const seenLabels = new Set<string>();
  for (const group of groups) {
    if (!group.label.trim() || seenLabels.has(group.label)) throw new Error("Evaluation group labels must be non-empty and unique");
    seenLabels.add(group.label);
    if (new Set(group.accountIds).size !== group.accountIds.length) throw new Error(`Group ${group.label} contains duplicate account IDs`);
    for (const id of group.accountIds) if (!byId.has(id)) throw new Error(`Unknown account in evaluation group: ${id}`);
  }
  const results: GroupEvaluation[] = groups.map(group => {
    const ids = new Set(group.accountIds);
    const positive = group.accountIds.map(id => byId.get(id)!);
    const comparison = dataset.features.filter(row => !ids.has(row.accountId));
    const features = NUMERIC_FEATURES.map(key => {
      const a = positive.map(row => row[key]).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
      const b = comparison.map(row => row[key]).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
      const meanA = summarize(a).mean, meanB = summarize(b).mean;
      const pooled = Math.sqrt((variance(a, meanA) + variance(b, meanB)) / 2);
      return {
        feature: key,
        positive: summarize(a),
        comparison: summarize(b),
        standardizedMeanDifference: pooled > 0 ? (meanA - meanB) / pooled : null,
        cliffsDelta: cliffsDelta(a, b),
        histogramOverlap: histogramOverlap(a, b),
      };
    });
    return { label: group.label, kind: group.kind, sampleSize: positive.length, comparisonSize: comparison.length, features };
  });
  return {
    schemaVersion: "1.0.0",
    featureSchemaVersion: dataset.schemaVersion,
    asOf: dataset.asOf,
    accountCount: dataset.accountCount,
    groups: results,
    limitations: [
      "Effect sizes describe separation in this synthetic sample; they are not fraud probabilities or proof of coordinated abuse.",
      "No classifier, decision threshold, confusion matrix, automatic restriction or ban is produced.",
      "Comparison accounts may contain legitimate edge cases and other adversarial accounts; interpret each group in scenario context.",
      "KYC status is descriptive metadata, not evidence that an account or its transactions are honest.",
      "Synthetic ground-truth labels are available only to this evaluation layer and must never be passed to feature extraction or a production detector.",
      "Recent activity acceleration, return-after-inactivity and account-creation cohort counts are context features, not standalone proof of abuse; no threshold or action is inferred.",
    ],
  };
}
