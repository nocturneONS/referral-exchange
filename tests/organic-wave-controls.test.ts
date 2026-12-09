import { describe, expect, it } from "vitest";
import { runOrganicWaveControlSimulation } from "../packages/simulation-engine/src/organic-wave-controls.js";

describe("matched organic recurring-user controls", () => {
  const config = {
    runId: "organic-wave-test", seeds: [42], asOf: "2026-12-09T10:00:00.000Z",
    accountCounts: [5], intervalsDays: [7, 31], horizonDays: 90,
    ageCohortsDays: [{ id: "new", min: 0, max: 7 }],
  };
  it("is deterministic and volume-matches all recurring profiles", () => {
    const first = runOrganicWaveControlSimulation(config);
    expect(first).toEqual(runOrganicWaveControlSimulation(config));
    expect(first.rows).toHaveLength(8);
    for (const row of first.rows) {
      expect(row.completedExchanges).toBe(row.waveCount * row.accounts * 3);
      expect(Number.isFinite(row.exposurePerExchange)).toBe(true);
      expect(row.capPressureRate).toBeGreaterThanOrEqual(0);
      expect(row.capPressureRate).toBeLessThanOrEqual(1);
    }
    expect(first.safeguards.profileLabelsAreEvaluationOnly).toBe(true);
  });
  it("keeps seasonal and 31-day recurring activity as neutral controls", () => {
    const report = runOrganicWaveControlSimulation(config);
    expect(report.rows.some(row => row.profile === "seasonal_multi_partner" && row.intervalDays === 31)).toBe(true);
    expect(report.safeguards.noAutomaticEnforcement).toBe(true);
    expect(report.safeguards.noProductionPolicySelected).toBe(true);
  });
});
