import { describe, expect, it } from "vitest";
import { runTemporalSeparabilitySimulation } from "../packages/simulation-engine/src/temporal-separability.js";

describe("matched temporal-signal separability", () => {
  it("proves temporal features cannot separate accounts with identical observable histories", () => {
    const config = { runId: "matched-test", asOf: "2026-12-09T12:00:00.000Z", seeds: [41, 42] };
    const report = runTemporalSeparabilitySimulation(config);
    expect(report).toEqual(runTemporalSeparabilitySimulation(config));
    expect(report.pairCount).toBe(6);
    expect(report.exactMatchCount).toBe(6);
    expect(report.exactMatchRate).toBe(1);
    expect(report.pairs.every(pair => pair.differingFeatures.length === 0)).toBe(true);
    expect(report.featureInterpretation.every(row => row.exactMatchRate === 1)).toBe(true);
    expect(report.safeguards.labelsAreEvaluationOnly).toBe(true);
    expect(report.safeguards.extractorReceivesOnlyAccountsAndExchanges).toBe(true);
    expect(report.safeguards.noAutomaticEnforcement).toBe(true);
  });

  it("covers bursts, dormant returns and young-account cohorts without using labels as inputs", () => {
    const report = runTemporalSeparabilitySimulation({
      runId: "pattern-test", asOf: "2026-12-09T12:00:00.000Z", seeds: [7],
    });
    expect(report.featureInterpretation.map(row => row.pattern)).toEqual([
      "recent_burst", "return_after_dormancy", "new_account_cohort",
    ]);
  });
});
