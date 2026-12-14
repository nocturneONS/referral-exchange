import {describe,expect,it} from "vitest";
import {runEvidenceQualityStudy} from "../packages/simulation-engine/src/exchange-evidence-quality.js";

describe("exchange evidence quality study",()=>{
 const report=runEvidenceQualityStudy("2026-12-09T10:00:00.000Z");
 const row=(cohort:string)=>report.rows.find(x=>x.cohort===cohort)!;
 it("keeps matched attack and honest evidence observationally identical",()=>{
  expect(report.matchedComparisons[0]!.metricsIdentical).toBe(true);
  expect(row("rapid_reciprocal_attack")).toEqual({...row("honest_recurring_pair"),cohort:"rapid_reciprocal_attack"});
 });
 it("isolates unilateral claims",()=>{
  expect(row("one_sided_claims").unilateralClaimShare).toBe(1);
  expect(row("one_sided_claims").mutualConfirmationShare).toBe(0);
 });
 it("models delayed confirmations with a distinct delay distribution",()=>{
  expect(row("delayed_confirmation").mutualConfirmationShare).toBe(1);
  expect(row("delayed_confirmation").medianConfirmationDelayHours).toBeGreaterThan(48);
  expect(row("delayed_confirmation").confirmedWithoutReversalShare).toBe(1);
 });
 it("separates unresolved disputes and reversals descriptively",()=>{
  expect(row("disputes_and_reversals").unresolvedDisputeShare).toBeCloseTo(2/6,10);
  expect(row("disputes_and_reversals").reversalShare).toBeCloseTo(2/6,10);
  expect(row("disputes_and_reversals").confirmedWithoutReversalShare).toBeCloseTo(2/6,10);
 });
 it("rejects an invalid evaluation timestamp",()=>{
  expect(()=>runEvidenceQualityStudy("not-a-date")).toThrow(/asOf/);
 });
 it("does not calculate a score or enforcement decision",()=>{
  expect(report.safeguards.noReputationPointsCalculated).toBe(true);
  expect(report.safeguards.noRiskScoreCalculated).toBe(true);
  expect(report.safeguards.noAutomaticEnforcement).toBe(true);
 });
});
