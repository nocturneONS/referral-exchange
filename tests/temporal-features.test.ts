import { describe, expect, it } from "vitest";
import type { SyntheticAccount, SyntheticExchange } from "../packages/domain/src/types.js";
import { extractBehaviorFeatures } from "../packages/simulation-engine/src/features.js";

const asOf = "2026-12-09T12:00:00.000Z";
const account = (id: string, createdAt = "2026-10-01T00:00:00.000Z"): SyntheticAccount => ({
  id, kind: "newcomer", createdAt, verification: "email", archetype: "steady",
  cohort: "ordinary", activityStartedAt: null, completedExchangeCount: 0, uniquePartnerCount: 0,
});
const exchange = (id: string, a: string, b: string, daysAgo: number): SyntheticExchange => ({
  id, participantA: a, participantB: b, initiatorId: a,
  createdAt: new Date(Date.parse(asOf) - daysAgo * 86_400_000).toISOString(),
  status: "completed", outcome: "success",
});

describe("temporal behavior context", () => {
  it("measures a recent acceleration against the account's own preceding 30-day baseline", () => {
    const accounts = [account("a"), account("b")];
    const exchanges = [
      ...Array.from({ length: 4 }, (_, i) => exchange(`old${i}`, "a", "b", 10 + i * 4)),
      ...Array.from({ length: 6 }, (_, i) => exchange(`new${i}`, "a", "b", i)),
    ];
    const a = extractBehaviorFeatures(accounts, exchanges, asOf).features.find(x => x.accountId === "a")!;
    expect(a.exchangesLast7d).toBe(6);
    expect(a.exchangesPrevious30d).toBe(4);
    expect(a.recent7dVsPrior30dRateRatio).toBeCloseTo((6 / 7) / (4 / 30));
    expect(a.exchangesLast48h).toBe(3);
    expect(a.activeDaysLast7d).toBe(6);
  });

  it("marks a return after a long quiet gap without treating account age as activity", () => {
    const accounts = [account("a", "2025-01-01T00:00:00.000Z"), account("b")];
    const exchanges = [exchange("old", "a", "b", 30), exchange("return", "a", "b", 1)];
    const a = extractBehaviorFeatures(accounts, exchanges, asOf).features.find(x => x.accountId === "a")!;
    expect(a.activityReturnAfter14dGap).toBe(true);
    expect(a.accountAgeDays).toBeGreaterThan(300);
    expect(a.activityMaturityDays).toBe(0);
  });

  it("counts account creation cohorts as context, not as a decision", () => {
    const accounts = [
      account("a", "2026-12-08T08:00:00.000Z"),
      account("b", "2026-12-08T20:00:00.000Z"),
      account("c", "2026-12-01T00:00:00.000Z"),
    ];
    const rows = extractBehaviorFeatures(accounts, [], asOf);
    expect(rows.features.find(x => x.accountId === "a")!.createdAccountsSameDay).toBe(2);
    expect(rows.features.find(x => x.accountId === "a")!.createdAccountsLast7d).toBe(2);
    expect(rows.features.find(x => x.accountId === "c")!.createdAccountsLast7d).toBe(2);
  });

  it("leaves personal-baseline ratio unknown when there is no prior activity", () => {
    const rows = extractBehaviorFeatures([account("a"), account("b")], [exchange("recent", "a", "b", 1)], asOf);
    expect(rows.features.find(x => x.accountId === "a")!.recent7dVsPrior30dRateRatio).toBeNull();
  });
});
