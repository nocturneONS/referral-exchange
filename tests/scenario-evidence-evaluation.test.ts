import { describe, expect, it } from "vitest";
import { runScenarioEvidenceEvaluation } from "../packages/simulation-engine/src/scenario-evidence-evaluation.js";

const base = {
  runId: "sl5-deterministic",
  seed: 20261213,
  asOf: "2026-12-13T12:00:00.000Z",
  totalUsers: 100,
  foundingUsers: 10,
  exchangeCount: 120,
};

describe("SL5 scenario-to-evidence evaluation", () => {
  it("derives full observable profiles for every synthetic account and joins oracle labels afterwards", () => {
    const result = runScenarioEvidenceEvaluation({ ...base, scenario: "sybil_cluster" });
    expect(result.accountCount).toBe(100);
    expect(result.reputationProfiles).toHaveLength(100);
    expect(result.reliabilityProfiles).toHaveLength(100);
    expect(result.observableProfiles).toHaveLength(100);
    expect(result.analystOracle).toHaveLength(100);
    expect(result.report.profileCount).toBe(100);
    expect(result.observableProfiles[0]).not.toHaveProperty("cohort");
    expect(result.observableProfiles[0]).not.toHaveProperty("controllerByAccount");
    expect(result.evidenceRecordCount).toBeGreaterThan(0);
    expect(result.attackExchangeCount).toBe(120);
    expect(result.controlExchangeCount).toBe(120);
    expect(result.exchangeCount).toBe(240);
  });

  it("is deterministic for a fixed seed, run configuration and evaluation timestamp", () => {
    const a = runScenarioEvidenceEvaluation({ ...base, scenario: "closed_ring" });
    const b = runScenarioEvidenceEvaluation({ ...base, scenario: "closed_ring" });
    expect(a.exchanges).toEqual(b.exchanges);
    expect(a.observableProfiles).toEqual(b.observableProfiles);
    expect(a.analystOracle).toEqual(b.analystOracle);
    expect(a.report).toEqual(b.report);
  });

  it("keeps matched organic activity outside coordinated accounts", () => {
    const result = runScenarioEvidenceEvaluation({ ...base, scenario: "sybil_cluster" });
    const coordinated = new Set(result.attackOracle.coordinatedAccountIds);
    const controls = result.exchanges.filter(exchange => result.attackOracle.controlExchangeIds.includes(exchange.id));
    expect(controls).toHaveLength(base.exchangeCount);
    expect(controls.every(exchange => !coordinated.has(exchange.participantA) && !coordinated.has(exchange.participantB))).toBe(true);
    const organic = result.report.cohortSummaries.find(row => row.cohort === "organic_control");
    expect(organic).toBeDefined();
    // 120 control exchanges are distributed across 94 non-coordinated accounts.
    // With the scenario's 84% completion rate, the expected mean is about
    // (120 * 0.84 * 2) / 94 = 2.15 eligible completions per organic account.
    // Use a broad deterministic sanity interval around that population-adjusted
    // expectation; the standalone 500-account baseline is not comparable here.
    expect(organic!.meanEligibleCompletions).toBeGreaterThan(1.5);
    expect(organic!.meanEligibleCompletions).toBeLessThan(3);
  });

  it("does not label the trusted hub's unrelated newcomers as coordinated operators", () => {
    const result = runScenarioEvidenceEvaluation({ ...base, scenario: "trusted_hub" });
    const hubIds = new Set(result.attackOracle.coordinatedAccountIds);
    const targetIds = new Set(result.attackOracle.targetAccountIds);
    expect(hubIds.size).toBe(1);
    expect(targetIds.size).toBeGreaterThan(0);
    expect(result.analystOracle.filter(row => row.cohort === "coordinated_abuse").every(row => hubIds.has(row.subjectId))).toBe(true);
    expect(result.analystOracle.filter(row => row.cohort === "newcomer").every(row => targetIds.has(row.subjectId))).toBe(true);
    expect(result.attackOracle.controlExchangeIds).toHaveLength(base.exchangeCount);
  });

  it("does not count proposed or accepted exchanges as completed evidence", () => {
    const result = runScenarioEvidenceEvaluation({ ...base, scenario: "organic_control" });
    const completedOrDisputed = result.exchanges.filter(row => row.status === "completed" || row.status === "disputed").length;
    expect(result.evidenceRecordCount).toBe(completedOrDisputed * 2);
    expect(result.controlExchangeCount).toBe(0);
    expect(result.attackExchangeCount).toBe(base.exchangeCount);
    expect(result.reputationProfiles.reduce((sum, row) => sum + row.eligibleCompletedExchanges + row.unresolvedDisputes, 0)).toBeGreaterThan(0);
  });

  it("rejects unsafe and invalid run configurations", () => {
    expect(() => runScenarioEvidenceEvaluation({ ...base, runId: "../escape", scenario: "organic_control" })).toThrow(/runId/);
    expect(() => runScenarioEvidenceEvaluation({ ...base, foundingUsers: 100, scenario: "organic_control" })).toThrow(/foundingUsers/);
    expect(() => runScenarioEvidenceEvaluation({ ...base, totalUsers: 2, scenario: "organic_control" })).toThrow(/totalUsers/);
  });
});
