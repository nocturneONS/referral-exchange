import {describe,expect,it} from "vitest";
import {runEvidenceQualityStudy} from "../packages/simulation-engine/src/exchange-evidence-quality.js";
describe("exchange evidence quality study",()=>{
 const report=runEvidenceQualityStudy("2026-12-09T10:00:00.000Z");
 it("keeps matched attack and honest evidence observationally identical",()=>{
  expect(report.matchedComparisons[0]!.metricsIdentical).toBe(true);
 });
 it("separates unilateral claims, disputes and reversals descriptively",()=>{
  const unilateral=report.rows.find(x=>x.cohort==="one_sided_claims")!;
  const disputes=report.rows.find(x=>x.cohort==="disputes_and_reversals")!;
  expect(unilateral.unilateralClaimShare).toBeGreaterThan(0);
  expect(disputes.unresolvedDisputeShare).toBeGreaterThan(0);
  expect(disputes.reversalShare).toBeGreaterThan(0);
  expect(disputes.mutualConfirmationShare).toBeCloseTo(3/6, 10);
  expect(disputes.confirmedWithoutReversalShare).toBeCloseTo(3/6, 10);
 });
 it("does not calculate a score or enforcement decision",()=>{
  expect(report.safeguards.noReputationPointsCalculated).toBe(true);
  expect(report.safeguards.noRiskScoreCalculated).toBe(true);
  expect(report.safeguards.noAutomaticEnforcement).toBe(true);
 });
});
