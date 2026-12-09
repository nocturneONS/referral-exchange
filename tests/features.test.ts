import { describe, expect, it } from "vitest";
import type { SyntheticAccount, SyntheticExchange } from "../packages/domain/src/types.js";
import { extractBehaviorFeatures, summarizeFeatureDataset } from "../packages/simulation-engine/src/features.js";
import { runSimulation } from "../packages/simulation-engine/src/runner.js";

const asOf = "2026-12-09T12:00:00.000Z";
const account = (id: string, createdAt = "2026-01-01T00:00:00.000Z", activityStartedAt: string | null = "2026-06-01T00:00:00.000Z") => ({
  id, kind: "newcomer", createdAt, verification: "email", archetype: "steady",
  cohort: "ordinary", activityStartedAt, completedExchangeCount: 0, uniquePartnerCount: 0,
}) as SyntheticAccount;
const exchange = (id: string, a: string, b: string, createdAt: string, initiatorId?: string, status: SyntheticExchange["status"] = "completed") => ({
  id, participantA: a, participantB: b, ...(initiatorId ? { initiatorId } : {}),
  createdAt, status, outcome: status === "completed" ? "success" : status === "disputed" ? "failure" : "pending",
}) as SyntheticExchange;

describe("behavior feature extraction", () => {
  it("extracts maturity, velocity, partner concentration and outcome rates", () => {
    const rows = extractBehaviorFeatures(
      [account("a"), account("b"), account("c")],
      [
        exchange("1","a","b","2026-12-09T10:00:00.000Z","a"),
        exchange("2","a","b","2026-12-08T10:00:00.000Z","b"),
        exchange("3","a","c","2026-11-20T10:00:00.000Z","a","disputed"),
      ], asOf,
    );
    const a = rows.features.find(x => x.accountId === "a")!;
    expect(a.accountAgeDays).toBeGreaterThan(300);
    expect(a.activityMaturityDays).toBeGreaterThan(180);
    expect(a.exchangeCount).toBe(3);
    expect(a.uniqueCounterpartyCount).toBe(2);
    expect(a.topCounterpartyShare).toBeCloseTo(2 / 3);
    expect(a.counterpartyHhi).toBeCloseTo(5 / 9);
    expect(a.exchangesLast24h).toBe(1);
    expect(a.exchangesLast7d).toBe(2);
    expect(a.exchangesLast30d).toBe(3);
    expect(a.disputeShare).toBeCloseTo(1 / 3);
    expect(a.reciprocalPartnerCount).toBe(1);
    expect(a.reciprocalPartnerShare).toBeCloseTo(0.5);
    expect(a.firstExchangeLagHours).toBeGreaterThan(0);
    expect(a.sameDayCohortFirstExchangeWithin48hShare).toBe(1);
    expect(a.sameDayCohortMedianFirstExchangeLagHours).not.toBeNull();
    expect(a.sameDayCohortActivationLagIqrHours).toBe(0);
    expect(rows.directionalExchangeCoverage).toBe(1);
  });

  it("keeps reciprocity unknown for legacy exchanges without initiator data", () => {
    const rows = extractBehaviorFeatures([account("a"), account("b")], [
      exchange("1","a","b","2026-12-09T10:00:00.000Z"),
    ], asOf);
    expect(rows.directionalExchangeCoverage).toBe(0);
    expect(rows.features[0]!.reciprocalPartnerShare).toBeNull();
  });

  it("does not mistake account age for activity maturity", () => {
    const rows = extractBehaviorFeatures([account("old", "2025-01-01T00:00:00.000Z", null)], [], asOf);
    expect(rows.features[0]!.accountAgeDays).toBeGreaterThan(300);
    expect(rows.features[0]!.activityMaturityDays).toBe(0);
    expect(rows.features[0]!.hasRecordedActivity).toBe(false);
  });

  it("produces directional coverage for generated baseline and attack exchanges", () => {
    const result = runSimulation({ runId: "features-generated", seed: 22, totalUsers: 100, foundingUsers: 10, exchangesToGenerate: 80, asOf });
    const dataset = extractBehaviorFeatures(result.population.accounts, result.exchanges, asOf);
    expect(dataset.directionalExchangeCoverage).toBe(1);
    expect(dataset.features.reduce((sum, row) => sum + row.directionalExchangeCount, 0)).toBe(80);
    expect(summarizeFeatureDataset(dataset).directionalExchangeCoverage).toBe(1);
  });

  it("rejects exchanges dated before a participant account was created", () => {
    const newAccount = account("new", "2026-12-09T09:00:00.000Z", null);
    expect(() => extractBehaviorFeatures([newAccount, account("old")], [exchange("early", "new", "old", "2026-12-09T08:00:00.000Z")], asOf)).toThrow(/before a participant account was created/);
  });

  it("rejects future events, unknown participants and invalid initiators", () => {
    expect(() => extractBehaviorFeatures([account("a"), account("b")], [exchange("future","a","b","2026-12-10T00:00:00.000Z")], asOf)).toThrow(/after asOf/);
    expect(() => extractBehaviorFeatures([account("a")], [exchange("unknown","a","x","2026-12-09T10:00:00.000Z")], asOf)).toThrow(/unknown account/);
    expect(() => extractBehaviorFeatures([account("a"), account("b")], [exchange("bad","a","b","2026-12-09T10:00:00.000Z","x")], asOf)).toThrow(/initiator/);
  });
});
