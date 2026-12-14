import { describe, expect, it } from "vitest";
import {
  SL7_SCENARIO_CATALOG, SL7_STUDY_IDS, runSl7DiverseScenarioCampaign,
} from "../packages/simulation-engine/src/sl7-diverse-scenario-matrix.js";

describe("SL7 diverse scenario campaign", () => {
  it("covers a broad mix of honest, adversarial and ambiguous scenarios", () => {
    const ids = SL7_SCENARIO_CATALOG.map(row => row.id);
    expect(ids.length).toBeGreaterThanOrEqual(24);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(SL7_SCENARIO_CATALOG.map(row => row.family)).size).toBeGreaterThanOrEqual(9);
    expect(SL7_STUDY_IDS.every(study => SL7_SCENARIO_CATALOG.some(row => row.study === study))).toBe(true);
    expect(SL7_SCENARIO_CATALOG.filter(row => row.truth === "honest").length).toBeGreaterThanOrEqual(5);
    expect(SL7_SCENARIO_CATALOG.filter(row => row.truth === "adversarial").length).toBeGreaterThanOrEqual(5);
    expect(SL7_SCENARIO_CATALOG.filter(row => row.truth === "adversarial_or_ambiguous" || row.truth === "honest_or_unknown").length).toBeGreaterThanOrEqual(8);
  });

  it("runs every study family deterministically and keeps the local-only boundary", () => {
    const config = { runId: "sl7-test", asOf: "2026-12-14T10:00:00.000Z", seeds: [101, 202] };
    const first = runSl7DiverseScenarioCampaign(config);
    const second = runSl7DiverseScenarioCampaign(config);
    expect(first.coverage).toEqual(second.coverage);
    expect(first.execution.temporal.pairs).toEqual(second.execution.temporal.pairs);
    expect(first.execution.combinedSignals.pairs).toEqual(second.execution.combinedSignals.pairs);
    expect(first.execution.referralGraphs.comparisons).toEqual(second.execution.referralGraphs.comparisons);
    expect(first.execution.attackTopologies.map(row => row.scenario)).toEqual([
      "organic_control", "trusted_hub", "closed_ring", "sybil_cluster", "kyc_collusion", "repeated_pair", "distributed_network",
    ]);
    expect(first.safeguards.syntheticLocalOnly).toBe(true);
    expect(first.safeguards.noDatabaseAuthMarketplaceOrProviderCalls).toBe(true);
    expect(first.safeguards.noAutomaticKycRestrictionOrBan).toBe(true);
    expect(first.coverage).toHaveLength(SL7_STUDY_IDS.length);
    expect(first.execution.moderation.cases.length).toBeGreaterThanOrEqual(8);
  });

  it("rejects invalid campaign configuration", () => {
    expect(() => runSl7DiverseScenarioCampaign({ runId: "", asOf: "2026-12-14T10:00:00.000Z" })).toThrow();
    expect(() => runSl7DiverseScenarioCampaign({ runId: "bad-date", asOf: "not-a-date" })).toThrow();
    expect(() => runSl7DiverseScenarioCampaign({ runId: "bad-seed", asOf: "2026-12-14T10:00:00.000Z", seeds: [] })).toThrow();
  });
});
