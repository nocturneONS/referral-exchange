import { describe, expect, it } from "vitest";
import type { AccountBehaviorFeatures, FeatureDataset } from "../packages/simulation-engine/src/features.js";
import { evaluateFeatureSeparability } from "../packages/simulation-engine/src/detection-baseline.js";

function row(accountId: string, count: number): AccountBehaviorFeatures {
  return {
    accountId, verificationTier: "email", accountAgeDays: 100, activityMaturityDays: 30,
    hasRecordedActivity: true, activitySpanDays: 10, activeDaysIn30d: 4, daysSinceLastExchange: 1,
    exchangeCount: count, completedCount: count, disputedCount: 0, cancelledCount: 0, pendingCount: 0,
    completionShare: 1, disputeShare: 0, uniqueCounterpartyCount: count, topCounterpartyShare: 1 / count,
    counterpartyHhi: 1 / count, exchangesLast24h: 0, exchangesLast7d: count, exchangesLast30d: count, exchangesLast48h: 0, exchangesPrevious7d: 0, exchangesPrevious30d: 0, recent7dVsPrior30dRateRatio: null, activityReturnAfter14dGap: false, activeDaysLast7d: 0, createdAccountsSameDay: 1, createdAccountsLast7d: 1, firstExchangeLagHours: null,
    sameDayCohortFirstExchangeWithin48hShare: 0, sameDayCohortMedianFirstExchangeLagHours: null, sameDayCohortActivationLagIqrHours: null,
    velocityAcceleration7dVs30d: 1, directionalExchangeCount: count, directionalPartnerCount: count,
    reciprocalPartnerCount: 0, reciprocalPartnerShare: 0, uniqueNetworkDegree: count,
    localClusteringCoefficient: 0, componentSize: count + 1,
  };
}
const dataset: FeatureDataset = {
  schemaVersion: "1.2.0", asOf: "2026-12-09T10:00:00.000Z", accountCount: 4, exchangeCount: 0,
  directionalExchangeCoverage: 0, features: [row("a", 10), row("b", 9), row("c", 1), row("d", 2)],
};

describe("detection baseline evaluation", () => {
  it("reports descriptive distributions and effect sizes without a classifier", () => {
    const report = evaluateFeatureSeparability(dataset, [{ label: "synthetic_attack", kind: "adversarial", accountIds: ["a", "b"] }]);
    expect(report.groups[0]!.sampleSize).toBe(2);
    const count = report.groups[0]!.features.find(feature => feature.feature === "exchangeCount")!;
    expect(count.positive.median).toBe(9.5);
    expect(count.comparison.median).toBe(1.5);
    expect(count.cliffsDelta).toBe(1);
    expect(count.histogramOverlap).toBe(0);
    expect(report.limitations.some(item => item.includes("not fraud probabilities"))).toBe(true);
  });

  it("keeps ground-truth labels separate and validates group membership", () => {
    expect(() => evaluateFeatureSeparability(dataset, [{ label: "bad", kind: "honest", accountIds: ["missing"] }])).toThrow(/Unknown account/);
    expect(() => evaluateFeatureSeparability(dataset, [
      { label: "same", kind: "honest", accountIds: ["a"] },
      { label: "same", kind: "adversarial", accountIds: ["b"] },
    ])).toThrow(/unique/);
  });

  it("handles empty groups without inventing separation", () => {
    const report = evaluateFeatureSeparability(dataset, [{ label: "empty", kind: "unknown", accountIds: [] }]);
    expect(report.groups[0]!.sampleSize).toBe(0);
    expect(report.groups[0]!.features[0]!.cliffsDelta).toBeNull();
  });
});
