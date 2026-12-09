import { describe, expect, it } from "vitest";
import { runExperimentMatrix, DEFAULT_EXPERIMENT_SCENARIOS } from "../packages/simulation-engine/src/experiment-matrix.js";

describe("experiment matrix", () => {
  it("runs every baseline and attack topology with comparable population settings", () => {
    const result = runExperimentMatrix({
      runId: "matrix-test", seed: 20261209, totalUsers: 500, foundingUsers: 25,
      exchangesToGenerate: 120, asOf: "2026-12-09T10:00:00.000Z",
    });
    expect(result.rows.map(r => r.scenario)).toEqual(DEFAULT_EXPERIMENT_SCENARIOS);
    expect(result.rows.every(r => r.summary.users === 500 && r.summary.exchanges === 120)).toBe(true);
    expect(result.rows.every(r => Number.isFinite(r.network.exchangeVolumeHhi))).toBe(true);
    expect(result.rows.every(r => r.features.directionalExchangeCoverage === 1)).toBe(true);
    expect(result.rows.every(r => Number.isFinite(r.features.medianCounterpartyHhi))).toBe(true);
    expect(result.rows.find(r => r.scenario === "repeated_pair")?.network.edgeCount).toBe(1);
    expect(result.rows.find(r => r.scenario === "organic_control")?.detectionBaseline.groups.length).toBeGreaterThan(1);
    expect(result.rows.find(r => r.scenario === "organic_control")?.detectionBaseline.groups.every(group => group.kind === "honest")).toBe(true);
    expect(result.rows.find(r => r.scenario === "sybil_cluster")?.detectionBaseline.groups[0]?.kind).toBe("adversarial");
  });

  it("is deterministic for identical inputs", () => {
    const config = { runId: "matrix-repeat", seed: 17, totalUsers: 100, foundingUsers: 10, exchangesToGenerate: 60, asOf: "2026-12-09T10:00:00.000Z" };
    expect(runExperimentMatrix(config)).toEqual(runExperimentMatrix(config));
  });

  it("rejects duplicate scenario entries", () => {
    expect(() => runExperimentMatrix({
      runId: "bad", seed: 1, totalUsers: 30, foundingUsers: 5, exchangesToGenerate: 10,
      asOf: "2026-12-09T10:00:00.000Z", scenarios: ["organic_control", "organic_control"],
    })).toThrow(/unique/);
  });
});
