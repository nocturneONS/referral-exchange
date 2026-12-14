import { describe, expect, it } from "vitest";
import { runScenarioEvidenceEvaluation } from "../packages/simulation-engine/src/scenario-evidence-evaluation.js";
import { buildSl6RobustnessReport } from "../packages/simulation-engine/src/sl6-robustness-evaluation.js";

describe("SL6 robustness and fairness evaluation", () => {
  const config = {
    seed: 20261214, asOf: "2026-12-14T10:00:00.000Z",
    totalUsers: 100, foundingUsers: 10, exchangeCount: 120,
  };

  it("keeps the pure organic baseline free of fabricated attack labels", () => {
    const source = runScenarioEvidenceEvaluation({
      ...config, runId: "sl6-organic-fixture", scenario: "organic_control",
    });
    expect(source.analystOracle.every(row => row.cohort === "organic_control")).toBe(true);
    expect(source.analystOracle.some(row => row.cohort === "coordinated_abuse")).toBe(false);
  });

  it("compares baseline, camouflaged attacks and legitimate recurring-pair counterfactuals", () => {
    const source = runScenarioEvidenceEvaluation({
      ...config, runId: "sl6-fixture", scenario: "repeated_pair",
    });
    const report = buildSl6RobustnessReport(source.observableProfiles, source.analystOracle, {
      generatedAt: config.asOf,
    });
    expect(report.baselineAttackSubjects).toBe(2);
    expect(report.camouflagedAttackSubjects).toBe(2);
    expect(report.organicControlSubjects).toBeGreaterThan(0);
    expect(report.legitimateRecurringPairControls).toBe(2);
    expect(report.thresholds).toHaveLength(5);
    expect(report.crossCohortIdenticalFingerprintGroups).toBeGreaterThan(0);
    expect(report.thresholds.every(row => row.baselineRecall !== null && row.camouflagedRecall !== null)).toBe(true);
  });

  it("is deterministic and does not mutate source profiles", () => {
    const source = runScenarioEvidenceEvaluation({
      ...config, runId: "sl6-determinism-fixture", scenario: "repeated_pair",
    });
    const before = structuredClone(source.observableProfiles);
    const reportConfig = { generatedAt: config.asOf };
    const a = buildSl6RobustnessReport(source.observableProfiles, source.analystOracle, reportConfig);
    const b = buildSl6RobustnessReport(source.observableProfiles, source.analystOracle, reportConfig);
    expect(a).toEqual(b);
    expect(source.observableProfiles).toEqual(before);
  });

  it("rejects incomplete oracle mappings and invalid thresholds", () => {
    const source = runScenarioEvidenceEvaluation({
      ...config, runId: "sl6-validation-fixture", scenario: "repeated_pair",
    });
    expect(() => buildSl6RobustnessReport(source.observableProfiles, [], {
      generatedAt: config.asOf,
    })).toThrow(/Oracle/);
    expect(() => buildSl6RobustnessReport(source.observableProfiles, source.analystOracle, {
      generatedAt: config.asOf,
      thresholds: [{ minCompleted: -1, maxCounterparties: 2, minConcentration: 0.5 }],
    })).toThrow(/threshold/);
  });
});
