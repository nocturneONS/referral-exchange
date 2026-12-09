import { describe, expect, it } from "vitest";
import { runShortTermFarmingSimulation, ACCOUNT_AGE_COHORTS } from "../packages/simulation-engine/src/short-term-farming.js";

describe("short-term reputation farming simulation", () => {
  const config = {
    runId: "short-test", seeds: [42], asOf: "2026-12-09T10:00:00.000Z",
    totalUsers: 80, foundingUsers: 12, accountCounts: [5, 10],
    activityWindowsDays: [1, 7], horizonsDays: [7, 30],
  };
  it("is deterministic and covers age cohorts, fast campaigns and organic controls", () => {
    const first = runShortTermFarmingSimulation(config);
    expect(first).toEqual(runShortTermFarmingSimulation(config));
    expect(ACCOUNT_AGE_COHORTS.map(x => x.id)).toEqual(["0_7d", "8_30d", "31_90d", "91_180d", "over_180d"]);
    expect(first.rows.some(x => x.scenario === "reciprocal_ring" && x.activityWindowDays === 1)).toBe(true);
    expect(first.rows.some(x => x.scenario === "established_hub")).toBe(true);
    expect(first.rows.some(x => x.scenario === "prepared_ring")).toBe(true);
    expect(first.rows.some(x => x.scenario === "organic_single_partner")).toBe(true);
    expect(first.rows.some(x => x.scenario === "organic_multi_partner")).toBe(true);
    expect(first.safeguards.noProductionPolicySelected).toBe(true);
  });
  it("does not grant influence merely for an old dormant account", () => {
    const report = runShortTermFarmingSimulation({ ...config, accountCounts: [5], activityWindowsDays: [1], horizonsDays: [7] });
    const recent = report.rows.find(x => x.scenario === "reciprocal_ring" && x.cohort === "0_7d")!;
    const aged = report.rows.find(x => x.scenario === "reciprocal_ring" && x.cohort === "over_180d")!;
    expect(recent.exposurePerAccount).toBe(aged.exposurePerAccount);
    const prepared = report.rows.find(x => x.scenario === "prepared_ring" && x.cohort === "over_180d")!;
    expect(prepared.exposurePerAccount).toBeGreaterThan(aged.exposurePerAccount);
  });
  it("keeps all measured rows finite and within valid cap-pressure bounds", () => {
    const report = runShortTermFarmingSimulation(config);
    for (const row of report.rows) {
      expect(Number.isFinite(row.totalExposure)).toBe(true);
      expect(row.capPressureRate).toBeGreaterThanOrEqual(0);
      expect(row.capPressureRate).toBeLessThanOrEqual(1);
    }
  });
});
