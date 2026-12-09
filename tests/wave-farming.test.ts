import { describe, expect, it } from "vitest";
import { runWaveFarmingSimulation } from "../packages/simulation-engine/src/wave-farming.js";

describe("repeated-wave reputation farming", () => {
  const config = {
    runId: "wave-test", seeds: [42], asOf: "2026-12-09T10:00:00.000Z",
    accountCounts: [5], intervalsDays: [7, 14, 30, 31], horizonDays: 90,
    ageCohortsDays: [{ id: "new", min: 0, max: 7 }],
  };
  it("is deterministic and compares fresh identities with reused accounts", () => {
    const first = runWaveFarmingSimulation(config);
    expect(first).toEqual(runWaveFarmingSimulation(config));
    expect(first.rows).toHaveLength(8);
    const fresh7 = first.rows.find(r => r.strategy === "fresh_cohorts" && r.intervalDays === 7)!;
    const reused7 = first.rows.find(r => r.strategy === "reused_accounts" && r.intervalDays === 7)!;
    expect(fresh7.waveCount).toBe(13);
    expect(fresh7.uniqueControlledAccounts).toBe(65);
    expect(reused7.uniqueControlledAccounts).toBe(5);
    expect(fresh7.completedExchanges).toBe(reused7.completedExchanges);
    expect(first.safeguards.noProductionPolicySelected).toBe(true);
  });
  it("tests both sides of the 30-day rolling-window boundary", () => {
    const report = runWaveFarmingSimulation(config);
    const reused30 = report.rows.find(r => r.strategy === "reused_accounts" && r.intervalDays === 30)!;
    const reused31 = report.rows.find(r => r.strategy === "reused_accounts" && r.intervalDays === 31)!;
    expect(reused30.waveCount).toBe(3);
    expect(reused31.waveCount).toBe(3);
    expect(reused30.maxAccountWindowExposure).toBeGreaterThanOrEqual(reused31.maxAccountWindowExposure);
  });
  it("keeps all metrics finite and bounded", () => {
    const report = runWaveFarmingSimulation(config);
    for (const row of report.rows) {
      expect(Number.isFinite(row.totalExposure)).toBe(true);
      expect(row.capPressureRate).toBeGreaterThanOrEqual(0);
      expect(row.capPressureRate).toBeLessThanOrEqual(1);
      expect(row.uniqueControlledAccounts).toBeGreaterThan(0);
    }
  });
});
