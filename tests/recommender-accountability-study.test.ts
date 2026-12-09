import { describe, expect, it } from "vitest";
import { runRecommenderAccountabilityStudy } from "../packages/simulation-engine/src/recommender-accountability-study.js";

describe("recommender accountability study", () => {
  const report = runRecommenderAccountabilityStudy("2026-12-09T12:00:00.000Z");
  it("compares graduated sponsor-liability thresholds using confirmed cases only", () => {
    const one = report.results.find(x => x.policy === "liability_after_one_confirmed_case")!;
    const two = report.results.find(x => x.policy === "liability_after_two_confirmed_cases")!;
    expect(one.inviterBanned).toBe(true);
    expect(two.inviterBanned).toBe(true);
    const four = report.results.find(x => x.policy === "liability_after_four_confirmed_cases")!;
    expect(four.inviterBanned).toBe(false);
    expect(one.confirmedFraudInvitees).toBe(3);
  });
  it("does not treat unresolved claims as confirmed fraud", () => {
    expect(report.results.every(x => x.unresolvedInvitees === 1)).toBe(true);
  });
  it("shows the honest-user cost of a blanket direct-pair ban", () => {
    const block = report.results.find(x => x.policy === "block_direct_pair")!;
    expect(block.directPairExchangesBlocked).toBe(13);
    expect(block.honestInviteesAffectedByPairBlock).toBe(2);
  });
  it("keeps monitoring separate from automatic enforcement", () => {
    const monitor = report.results.find(x => x.policy === "monitor_direct_pair")!;
    expect(monitor.monitoredPairs).toBe(5);
    expect(monitor.suspiciousPairsObserved).toBe(2);
    expect(report.safeguards.noProductionEnforcement).toBe(true);
  });
});
