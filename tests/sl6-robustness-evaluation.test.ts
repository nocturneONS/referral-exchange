import { describe, expect, it } from "vitest";
import { runScenarioEvidenceEvaluation } from "../packages/simulation-engine/src/scenario-evidence-evaluation.js";
import { buildSl6RobustnessReport } from "../packages/simulation-engine/src/sl6-robustness-evaluation.js";

describe("SL6 robustness and fairness evaluation", () => {
  const source = runScenarioEvidenceEvaluation({
    runId: "sl6-fixture", seed: 20261214, asOf: "2026-12-14T10:00:00.000Z",
    totalUsers: 100, foundingUsers: 10, exchangeCount: 120, scenario: "repeated_pair",
  });

  it("compares baseline, camouflaged attacks and legitimate recurring-pair counterfactuals", () => {
    const report = buildSl6RobustnessReport(source.observableProfiles, source.analystOracle, {
      generatedAt: "2026-12-14T10:00:00.000Z",
    });
    expect(report.baselineAttackSubjects).toBe(2);
    expect(report.camouflagedAttackSubjects).toBe(2);
    expect(report.legitimateRecurringPairControls).toBe(2);
    expect(report.thresholds).toHaveLength(5);
    expect(report.crossCohortIdenticalFingerprintGroups).toBeGreaterThan(0);
    expect(report.thresholds.every(row => row.baselineRecall !== null && row.camouflagedRecall !== null)).toBe(true);
  });

  it("is deterministic and does not mutate source profiles", () => {
    const before = structuredClone(source.observableProfiles);
    const config = { generatedAt: "2026-12-14T10:00:00.000Z" };
    const a = buildSl6RobustnessReport(source.observableProfiles, source.analystOracle, config);
    const b = buildSl6RobustnessReport(source.observableProfiles, source.analystOracle, config);
    expect(a).toEqual(b);
    expect(source.observableProfiles).toEqual(before);
  });

  it("rejects incomplete oracle mappings and invalid thresholds", () => {
    expect(() => buildSl6RobustnessReport(source.observableProfiles, [], {
      generatedAt: "2026-12-14T10:00:00.000Z",
    })).toThrow(/Oracle/);
    expect(() => buildSl6RobustnessReport(source.observableProfiles, source.analystOracle, {
      generatedAt: "2026-12-14T10:00:00.000Z",
      thresholds: [{ minCompleted: -1, maxCounterparties: 2, minConcentration: 0.5 }],
    })).toThrow(/threshold/);
  });
});
