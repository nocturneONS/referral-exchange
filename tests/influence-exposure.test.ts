import { describe, expect, it } from "vitest";
import type { SyntheticAccount, SyntheticExchange } from "../packages/domain/src/types.js";
import { measureInfluenceExposure } from "../packages/simulation-engine/src/influence-exposure.js";

const account = (id: string, verification: SyntheticAccount["verification"] = "email") => ({
  id, kind: "newcomer", createdAt: "2026-01-01T00:00:00.000Z", verification,
  archetype: "steady", cohort: "ordinary", activityStartedAt: null,
  completedExchangeCount: 0, uniquePartnerCount: 0,
}) as SyntheticAccount;
const exchange = (id: string, a: string, b: string, day: number): SyntheticExchange => ({
  id, participantA: a, participantB: b, initiatorId: a,
  createdAt: new Date(Date.parse("2026-01-01T00:00:00.000Z") + day * 86_400_000).toISOString(),
  status: "completed", outcome: "success",
});

describe("scenario-only influence exposure", () => {
  it("is deterministic and explicitly versioned", () => {
    const accounts = [account("a"), account("b"), account("c")];
    const exchanges = [exchange("1", "a", "b", 0), exchange("2", "a", "c", 1)];
    expect(measureInfluenceExposure(accounts, exchanges)).toEqual(measureInfluenceExposure(accounts, exchanges));
    expect(measureInfluenceExposure(accounts, exchanges).schemaVersion).toBe("1.0.0");
  });

  it("applies diminishing returns to repeated counterparties", () => {
    const accounts = [account("a"), account("b")];
    const repeated = Array.from({ length: 8 }, (_, i) => exchange(String(i), "a", "b", i));
    const report = measureInfluenceExposure(accounts, repeated);
    expect(report.totals.cappedContributions).toBeGreaterThan(0);
    expect(report.accounts.find(x => x.accountId === "a")!.receivedExposure).toBeLessThan(3);
  });

  it("caps account and single-counterparty exposure in a rolling window", () => {
    const accounts = [account("hub"), ...Array.from({ length: 8 }, (_, i) => account("u" + i))];
    const exchanges = Array.from({ length: 8 }, (_, i) => exchange(String(i), "hub", "u" + i, i));
    const report = measureInfluenceExposure(accounts, exchanges);
    expect(report.accounts.find(x => x.accountId === "u0")!.receivedExposure).toBeLessThanOrEqual(1);
    expect(report.totals.maxSingleSourceWindowExposure).toBeLessThanOrEqual(5);
    expect(report.totals.maxAccountWindowExposure).toBeLessThanOrEqual(3);
    expect(report.totals.maxSingleSourceWindowExposure).toBeLessThanOrEqual(5);
  });

  it("does not multiply influence for KYC verification", () => {
    const plain = [account("a"), account("b"), account("c")];
    const verified = [account("a", "kyc"), account("b", "kyc"), account("c", "kyc")];
    const exchanges = [exchange("1", "a", "b", 0), exchange("2", "a", "c", 1)];
    expect(measureInfluenceExposure(plain, exchanges)).toEqual(measureInfluenceExposure(verified, exchanges));
  });

  it("does not propagate incoming exposure through multi-hop accounts", () => {
    const accounts = [account("seed"), account("middle"), account("end")];
    const exchanges = [exchange("1", "seed", "middle", 0), exchange("2", "middle", "end", 1)];
    const report = measureInfluenceExposure(accounts, exchanges);
    // Middle's incoming exposure is not added to its direct-activity snapshot.
    expect(report.accounts.find(x => x.accountId === "end")!.receivedExposure).toBeGreaterThan(0);
    expect(report.accounts.find(x => x.accountId === "end")!.receivedExposure).toBeLessThan(1);
  });

  it("does not label organic small-network accounts as adversarial", () => {
    const accounts = [account("a"), account("b"), account("c")];
    const report = measureInfluenceExposure(accounts, [exchange("1", "a", "b", 0), exchange("2", "a", "b", 1)]);
    expect(report.accounts).toHaveLength(3);
    expect(report.accounts.every(x => !("risk" in x) && !("adversarial" in x))).toBe(true);
  });
});
