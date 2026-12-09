import {describe,expect,it} from "vitest";
import {runAdmissionPathwayStudy} from "../packages/simulation-engine/src/admission-pathway-study.js";
describe("admission pathway study",()=>{
 const report=runAdmissionPathwayStudy("2026-12-09T12:00:00.000Z");
 it("keeps the proposed either/or path open to independently confirmed referral completions",()=>{
  const result=report.results.find(x=>x.policy==="recommendation_or_confirmed_referral")!;
  expect(result.ordinaryAdmitted).toBe(3);
  expect(result.ordinaryAdmissionRate).toBe(0.75);
 });
 it("shows why sender confirmation alone is not independent proof",()=>{
  const unverified=report.results.find(x=>x.policy==="recommendation_or_confirmed_referral")!;
  const verified=report.results.find(x=>x.policy==="recommendation_or_verified_referral")!;
  expect(unverified.controlledAdmitted).toBeGreaterThan(verified.controlledAdmitted);
 });
 it("never uses evaluation labels for admission and selects no production policy",()=>{
  expect(report.safeguards.evaluationLabelsNeverUsedForAdmission).toBe(true);
  expect(report.safeguards.noProductionPolicySelected).toBe(true);
 });
});
