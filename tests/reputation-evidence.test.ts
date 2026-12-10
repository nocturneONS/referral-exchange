import { describe, expect, it } from "vitest";
import { deriveReputationEvidenceProfile, type TrustedExchangeEvidence } from "../packages/simulation-engine/src/reputation-evidence.js";

const asOf = "2026-12-10T00:00:00.000Z";
const row = (exchangeId: string, overrides: Partial<TrustedExchangeEvidence> = {}): TrustedExchangeEvidence => ({
  exchangeId, subjectId: "account-a", counterpartyId: "account-b",
  startedAt: "2026-12-01T10:00:00.000Z", completedAt: "2026-12-01T11:00:00.000Z",
  verification: "provider_verified", status: "completed", disputeResolution: null, ...overrides,
});

describe("descriptive reputation evidence profile", () => {
  it("counts verified and mutual completions separately, never unilateral claims", () => {
    const result = deriveReputationEvidenceProfile("account-a", [
      row("provider-1"),
      row("mutual-1", { verification: "mutual_confirmation", counterpartyId: "account-c" }),
      row("claim-1", { verification: "unilateral_claim" }),
    ], asOf);
    expect(result.eligibleCompletedExchanges).toBe(2);
    expect(result.providerVerifiedCompletions).toBe(1);
    expect(result.mutualConfirmations).toBe(1);
    expect(result.unilateralClaims).toBe(1);
  });

  it("excludes unresolved disputes and reversals; restores only a dispute resolved in favor", () => {
    const result = deriveReputationEvidenceProfile("account-a", [
      row("normal"),
      row("open-dispute", { status: "disputed", disputeResolution: "unresolved" }),
      row("valid-dispute", { status: "disputed", disputeResolution: "resolved_in_favor" }),
      row("adverse-dispute", { status: "disputed", disputeResolution: "resolved_against" }),
      row("reversed", { status: "reversed" }),
    ], asOf);
    expect(result.eligibleCompletedExchanges).toBe(2);
    expect(result.unresolvedDisputes).toBe(1);
    expect(result.resolvedDisputesInFavor).toBe(1);
    expect(result.resolvedDisputesAgainst).toBe(1);
    expect(result.reversals).toBe(1);
  });

  it("reports repeat-pair concentration without applying a penalty", () => {
    const records = [
      row("a1"), row("a2"), row("a3"),
      row("b1", { counterpartyId: "account-c" }),
    ];
    const result = deriveReputationEvidenceProfile("account-a", records, asOf);
    expect(result.eligibleCompletedExchanges).toBe(4);
    expect(result.uniqueCounterparties).toBe(2);
    expect(result.mostFrequentCounterpartyShare).toBe(0.75);
    expect(result.limitations.some(item => item.includes("must not penalize legitimate recurring pairs"))).toBe(true);
  });

  it("calculates rolling recency windows and age from first eligible completion", () => {
    const result = deriveReputationEvidenceProfile("account-a", [
      row("recent", { completedAt: "2026-12-09T10:00:00.000Z" }),
      row("mid", { startedAt: "2026-10-01T09:00:00.000Z", completedAt: "2026-10-01T10:00:00.000Z", counterpartyId: "account-c" }),
      row("old", { startedAt: "2026-08-01T09:00:00.000Z", completedAt: "2026-08-01T10:00:00.000Z", counterpartyId: "account-d" }),
    ], asOf);
    expect(result.completedLast30Days).toBe(1);
    expect(result.completedLast90Days).toBe(2);
    expect(result.daysSinceFirstEligibleCompletion).toBeGreaterThan(100);
  });

  it("does not grant positive evidence from age or referral-like context when no exchange exists", () => {
    const result = deriveReputationEvidenceProfile("account-a", [], asOf);
    expect(result.eligibleCompletedExchanges).toBe(0);
    expect(result.uniqueCounterparties).toBe(0);
    expect(result.mostFrequentCounterpartyShare).toBe(0);
    expect(result.daysSinceFirstEligibleCompletion).toBeNull();
  });

  it("rejects cross-subject, self, duplicate, future and malformed evidence", () => {
    expect(() => deriveReputationEvidenceProfile("account-a", [row("wrong", { subjectId: "account-b" })], asOf)).toThrow(/another subject/);
    expect(() => deriveReputationEvidenceProfile("account-a", [row("self", { counterpartyId: "account-a" })], asOf)).toThrow(/Self-exchanges/);
    expect(() => deriveReputationEvidenceProfile("account-a", [row("dup"), row("dup")], asOf)).toThrow(/Duplicate exchange/);
    expect(() => deriveReputationEvidenceProfile("account-a", [row("future", { completedAt: "2026-12-11T00:00:00.000Z" })], asOf)).toThrow(/Invalid completedAt/);
    expect(() => deriveReputationEvidenceProfile("account-a", [row("bad-dispute", { status: "disputed", disputeResolution: null })], asOf)).toThrow(/valid resolution/);
  });
});
