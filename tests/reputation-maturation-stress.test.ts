import { describe, expect, it } from "vitest";
import { runMaturationStressTest } from "../packages/simulation-engine/src/reputation-maturation-stress.js";

describe("reputation maturation adversarial stress test",()=>{
  const report=runMaturationStressTest("2026-12-09T10:00:00.000Z");
  it("shows that repeated-pair attack and broad organic activity can both mature",()=>{
    const attack=report.rows.find(row=>row.cohort==="attack_ring")!;
    const organic=report.rows.find(row=>row.cohort==="organic_broad_partners")!;
    expect(attack.stageCounts.mature).toBe(6);
    expect(organic.stageCounts.mature).toBe(6);
    expect(attack.meanInfluenceWeight).toBe(1);
    expect(organic.meanInfluenceWeight).toBe(1);
    expect(attack.meanCompletedExchangesPerAccount).toBe(10);
    expect(organic.meanCompletedExchangesPerAccount).toBe(10);
    expect(attack.meanRecent30dExchangesPerAccount).toBe(2);
    expect(organic.meanRecent30dExchangesPerAccount).toBe(2);
  });
  it("shows identical maturity for identical attack-labelled and honest histories",()=>{
    const comparison=report.matchedComparisons.find(row=>row.scenario==="identical_repeated_pair_histories")!;
    expect(comparison.maturityVectorsIdentical).toBe(true);
    expect(comparison.meanInfluenceWeightDelta).toBe(0);
  });
  it("does not transfer a mature inviter's history to referred newcomers",()=>{
    const hub=report.rows.find(row=>row.cohort==="established_inviter")!;
    const invitees=report.rows.find(row=>row.cohort==="referred_newcomers")!;
    expect(hub.stageCounts.mature).toBe(1);
    expect(invitees.stageCounts.mature).toBe(0);
    expect(invitees.stageCounts.developing).toBe(6);
    expect(invitees.meanInfluenceWeight).toBeCloseTo(0.4, 10);
  });
  it("does not select production policy or enforcement",()=>{
    expect(report.safeguards.noProductionPolicySelected).toBe(true);
    expect(report.safeguards.noAutomaticEnforcement).toBe(true);
  });
});
