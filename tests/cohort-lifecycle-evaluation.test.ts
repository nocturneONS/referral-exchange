import { describe, expect, it } from "vitest";
import { runCohortLifecycleEvaluation } from "../packages/simulation-engine/src/cohort-lifecycle-evaluation.js";

describe("account-creation cohort lifecycle evaluation", () => {
  it("separates synchronized activation from staggered onboarding descriptively and preserves exact honest counterexamples", () => {
    const config = { runId: "cohort-lifecycle-test", asOf: "2026-12-09T12:00:00.000Z", seeds: [11, 12, 13] };
    const report = runCohortLifecycleEvaluation(config);
    expect(report).toEqual(runCohortLifecycleEvaluation(config));
    expect(report.comparisons).toHaveLength(9);
    const rapid = report.summaries[0]!;
    expect(rapid.meanAttackWithin48hShare).toBe(1);
    expect(rapid.meanHonestWithin48hShare).toBeLessThan(rapid.meanAttackWithin48hShare);
    expect(rapid.cohortSignalExactMatchRate).toBe(0);
    for (const row of report.summaries.slice(1)) {
      expect(row.cohortSignalExactMatchRate).toBe(1);
      expect(row.accountLagProfileExactMatchRate).toBe(1);
    }
    expect(report.safeguards.noClassifierThresholdOrEnforcement).toBe(true);
  });
});
