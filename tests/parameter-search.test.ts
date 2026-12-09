import { describe, expect, it } from "vitest";
import { runParameterSearch, PARAMETER_SEARCH_POLICIES } from "../packages/simulation-engine/src/parameter-search.js";
import { measureInfluenceExposure } from "../packages/simulation-engine/src/influence-exposure.js";
import type { SyntheticAccount, SyntheticExchange } from "../packages/domain/src/types.js";

const account = (id: string, history: number): SyntheticAccount => ({
  id, kind: "founding", createdAt: "2025-01-01T00:00:00.000Z", verification: "email",
  archetype: "steady", cohort: "trusted_seed", activityStartedAt: "2025-01-01T00:00:00.000Z",
  completedExchangeCount: history, uniquePartnerCount: 1,
});
const exchange = (id: string, a: string, b: string): SyntheticExchange => ({
  id, participantA: a, participantB: b, initiatorId: a,
  createdAt: "2026-12-01T00:00:00.000Z", status: "completed", outcome: "success",
});

describe("adversarial parameter search", () => {
  it("uses the source's pre-existing completed history at exchange start", () => {
    const report = measureInfluenceExposure([account("mature", 20), account("new", 0)], [exchange("e1", "mature", "new")]);
    expect(report.accounts.find(row => row.accountId === "new")!.receivedExposure).toBe(1);
  });

  it("keeps all candidate policy profiles scenario-only and deterministic", () => {
    const config = {
      runId: "parameter-search-test", seeds: [11], totalUsers: 80, foundingUsers: 8,
      exchangesToGenerate: 40, asOf: "2026-12-09T10:00:00.000Z",
      scenarios: ["organic_control", "repeated_pair"] as ("organic_control" | "repeated_pair")[],
      policyIds: ["baseline_balanced", "strict"],
    };
    const first = runParameterSearch(config);
    expect(first).toEqual(runParameterSearch(config));
    expect(first.rows).toHaveLength(4);
    expect(first.interpretation.noPolicyAutomaticallySelected).toBe(true);
    expect(first.rows.every(row => row.capPressureRate >= 0 && row.capPressureRate <= 1)).toBe(true);
  });

  it("rejects unknown policy names", () => {
    expect(() => runParameterSearch({
      runId: "bad", seeds: [1], totalUsers: 50, foundingUsers: 5,
      exchangesToGenerate: 20, asOf: "2026-12-09T10:00:00.000Z", policyIds: ["magic"],
    })).toThrow(/Unknown/);
  });

  it("includes a bounded, explicit set of comparison profiles", () => {
    expect(PARAMETER_SEARCH_POLICIES.map(policy => policy.id)).toEqual([
      "baseline_balanced", "strict", "permissive", "short_window", "long_window",
    ]);
  });
});
