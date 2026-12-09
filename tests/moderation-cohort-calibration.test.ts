import { describe, expect, it } from "vitest";
import { runModerationCohortCalibration } from "../packages/simulation-engine/src/moderation-cohort-calibration.js";

describe("moderation policy cohort calibration", () => {
  it("keeps all synthetic high-activity organic controls free of KYC, review and reputation caps", () => {
    const report = runModerationCohortCalibration("organic-controls");
    const organic = report.cases.filter(row => row.cohort === "honest_high_activity_controls");
    expect(organic).toHaveLength(4);
    expect(organic.every(row => row.recommendation.action === "none")).toBe(true);
    expect(organic.every(row => row.recommendation.reputationInfluence === "normal")).toBe(true);
  });
  it("uses graduated observation, KYC and human review for distinct attack stress fixtures", () => {
    const report = runModerationCohortCalibration("attack-pathways");
    const attack = report.cases.filter(row => row.cohort === "coordinated_abuse_stress");
    expect(attack.map(row => row.recommendation.action)).toEqual([
      "enhanced_monitoring", "request_kyc", "manual_review", "manual_review",
    ]);
    expect(attack.every(row => row.recommendation.automaticBan === false)).toBe(true);
  });
  it("is deterministic and explicitly disclaims classifier performance", () => {
    const a = runModerationCohortCalibration("repeatable");
    expect(a).toEqual(runModerationCohortCalibration("repeatable"));
    expect(a.safeguards.syntheticCasesAreNotClassifierEvidence).toBe(true);
    expect(a.safeguards.noProductionPolicySelected).toBe(true);
    expect(a.summaries.every(row => row.automaticBans === 0)).toBe(true);
  });
});
