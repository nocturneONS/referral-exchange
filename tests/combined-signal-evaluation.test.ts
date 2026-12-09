import { describe, expect, it } from "vitest";
import { runCombinedSignalEvaluation } from "../packages/simulation-engine/src/combined-signal-evaluation.js";

describe("combined signal-family evaluation", () => {
  it("holds age, volume and event schedule constant while evaluating additional signal families", () => {
    const config = { runId: "combined-test", asOf: "2026-12-09T12:00:00.000Z", seeds: [11, 12, 13] };
    const report = runCombinedSignalEvaluation(config);
    expect(report).toEqual(runCombinedSignalEvaluation(config));
    expect(report.pairCount).toBe(18);
    for (const row of report.summaries.slice(0, 2)) {
      expect(row.temporalExactMatchRate).toBe(1);
      expect(row.concentrationExactMatchRate).toBe(0);
      expect(row.reciprocityExactMatchRate).toBe(0);
      expect(row.combinedExactMatchRate).toBe(0);
    }
    const repeatPair = report.summaries[2]!;
    expect(repeatPair.temporalExactMatchRate).toBe(1);
    expect(repeatPair.concentrationExactMatchRate).toBe(1);
    expect(repeatPair.reciprocityExactMatchRate).toBe(1);
    expect(repeatPair.combinedExactMatchRate).toBe(1);
    expect(report.summaries).toHaveLength(6);
    for (const row of report.summaries.slice(3)) {
      expect(row.temporalExactMatchRate).toBe(1);
      expect(row.concentrationExactMatchRate).toBe(1);
      expect(row.reciprocityExactMatchRate).toBe(1);
      expect(row.combinedExactMatchRate).toBe(1);
    }
    expect(report.safeguards.evaluationLabelsNeverEnterFeatureExtraction).toBe(true);
    expect(report.safeguards.noClassifierOrThreshold).toBe(true);
  });
  it("reports distinct feature families without treating correlated columns as independent evidence", () => {
    const report = runCombinedSignalEvaluation({ runId: "families-test", asOf: "2026-12-09T12:00:00.000Z", seeds: [99] });
    expect(report.pairs[0]!.differingFeatures).toContain("topCounterpartyShare");
    expect(report.pairs[0]!.differingFeatures).toContain("reciprocalPartnerShare");
    const honestControls = report.summaries.filter(row => row.pattern.startsWith("honest_"));
    expect(honestControls).toHaveLength(3);
    expect(honestControls.every(row => row.combinedExactMatchRate === 1)).toBe(true);
    expect(report.interpretationLimits[0]).toContain("can be correlated");
  });
});
