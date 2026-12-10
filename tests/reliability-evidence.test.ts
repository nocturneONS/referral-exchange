import { describe, expect, it } from "vitest";
import { deriveReliabilityEvidenceProfile, type ReliabilityEvidenceRecord } from "../packages/simulation-engine/src/reliability-evidence.js";

const asOf = "2026-12-10T00:00:00.000Z";
const row = (exchangeId: string, overrides: Partial<ReliabilityEvidenceRecord> = {}): ReliabilityEvidenceRecord => ({
  exchangeId, subjectId: "account-a", verification: "provider_verified", sourceCompleteness: "complete",
  confirmationConsistency: "not_applicable", status: "completed", disputeResolution: null,
  occurredAt: "2026-12-09T10:00:00.000Z", recordedAt: "2026-12-09T10:05:00.000Z",
  correctionCount: 0, ...overrides,
});

describe("descriptive reliability evidence profile", () => {
  it("keeps evidence provenance separate for matched exchange volumes", () => {
    const provider = deriveReliabilityEvidenceProfile("account-a", [row("p1"), row("p2"), row("p3")], asOf);
    const mutual = deriveReliabilityEvidenceProfile("account-a", [
      row("m1", { verification: "mutual_confirmation", confirmationConsistency: "consistent" }),
      row("m2", { verification: "mutual_confirmation", confirmationConsistency: "consistent" }),
      row("m3", { verification: "mutual_confirmation", confirmationConsistency: "consistent" }),
    ], asOf);
    const claims = deriveReliabilityEvidenceProfile("account-a", [
      row("u1", { verification: "unilateral_claim", confirmationConsistency: "incomplete" }),
      row("u2", { verification: "unilateral_claim", confirmationConsistency: "incomplete" }),
      row("u3", { verification: "unilateral_claim", confirmationConsistency: "incomplete" }),
    ], asOf);
    expect(provider.sampleSize).toBe(mutual.sampleSize);
    expect(mutual.sampleSize).toBe(claims.sampleSize);
    expect(provider.provenance.providerVerified).toBe(3);
    expect(mutual.provenance.mutualConfirmation).toBe(3);
    expect(claims.provenance.unilateralClaim).toBe(3);
    expect(provider.confirmationConsistency.denominator).toBe(0);
    expect(mutual.confirmationConsistency.consistentShare).toBe(1);
    expect(claims.confirmationConsistency.consistentShare).toBe(0);
  });

  it("reports disagreement and incomplete confirmations without treating either as a verdict", () => {
    const result = deriveReliabilityEvidenceProfile("account-a", [
      row("consistent", { verification: "mutual_confirmation", confirmationConsistency: "consistent" }),
      row("conflict", { verification: "mutual_confirmation", confirmationConsistency: "conflicting" }),
      row("incomplete", { verification: "mutual_confirmation", confirmationConsistency: "incomplete" }),
      row("provider"),
    ], asOf);
    expect(result.confirmationConsistency).toMatchObject({
      consistent: 1, conflicting: 1, incomplete: 1, notApplicable: 1,
      denominator: 3, consistentShare: 1 / 3,
    });
    expect(result.limitations.some(item => item.includes("not proof of honesty"))).toBe(true);
  });

  it("exposes source completeness and denominators, including an empty sample", () => {
    const result = deriveReliabilityEvidenceProfile("account-a", [
      row("complete"), row("partial", { sourceCompleteness: "partial" }), row("missing", { sourceCompleteness: "missing" }),
    ], asOf);
    expect(result.sourceCompleteness).toMatchObject({ complete: 1, partial: 1, missing: 1, completeShare: 1 / 3, denominator: 3 });
    const empty = deriveReliabilityEvidenceProfile("account-a", [], asOf);
    expect(empty.sampleSize).toBe(0);
    expect(empty.sourceCompleteness.completeShare).toBe(0);
    expect(empty.confirmationConsistency.consistentShare).toBeNull();
    expect(empty.disputeOutcomes.resolutionShare).toBeNull();
    expect(empty.ingestionTiming.medianLagHours).toBeNull();
  });

  it("uses explicit denominators for dispute resolution and reversals", () => {
    const result = deriveReliabilityEvidenceProfile("account-a", [
      row("d1", { status: "disputed", disputeResolution: "resolved" }),
      row("d2", { status: "disputed", disputeResolution: "unresolved" }),
      row("r1", { status: "reversed" }), row("c1"),
    ], asOf);
    expect(result.disputeOutcomes).toMatchObject({ disputed: 2, resolved: 1, unresolved: 1, resolutionShare: 0.5, denominator: 2 });
    expect(result.reversals).toMatchObject({ count: 1, share: 0.25, denominator: 4 });
  });

  it("reports ingestion delay and corrections without assigning a penalty", () => {
    const result = deriveReliabilityEvidenceProfile("account-a", [
      row("fast"), row("late", { recordedAt: "2026-12-09T12:05:00.000Z", correctionCount: 2 }),
    ], asOf);
    expect(result.ingestionTiming.medianLagHours).toBeCloseTo(1.083333, 4);
    expect(result.corrections).toMatchObject({ recordsWithCorrections: 1, totalCorrections: 2, denominator: 2 });
    expect(result.limitations.some(item => item.includes("do not create automatic penalties"))).toBe(true);
  });

  it("does not label a low-volume sample as unreliable", () => {
    const result = deriveReliabilityEvidenceProfile("account-a", [
      row("only-one", { verification: "mutual_confirmation", confirmationConsistency: "consistent" }),
    ], asOf);
    expect(result.sampleSize).toBe(1);
    expect(result).not.toHaveProperty("reliabilityScore");
    expect(result).not.toHaveProperty("lowConfidence");
    expect(result.limitations.some(item => item.includes("small samples"))).toBe(true);
  });

  it("rejects malformed, duplicate and chronologically impossible records", () => {
    expect(() => deriveReliabilityEvidenceProfile("account-a", [row("dup"), row("dup")], asOf)).toThrow(/Duplicate/);
    expect(() => deriveReliabilityEvidenceProfile("account-a", [row("bad", { status: "disputed", disputeResolution: null })], asOf)).toThrow(/resolution state/);
    expect(() => deriveReliabilityEvidenceProfile("account-a", [row("bad-status", { status: "completed", disputeResolution: "resolved" })], asOf)).toThrow(/Only disputed/);
    expect(() => deriveReliabilityEvidenceProfile("account-a", [row("future", { occurredAt: "2026-12-11T00:00:00.000Z" })], asOf)).toThrow(/chronology/);
    expect(() => deriveReliabilityEvidenceProfile("account-a", [row("negative", { correctionCount: -1 })], asOf)).toThrow(/nonnegative integer/);
    expect(() => deriveReliabilityEvidenceProfile("account-a", [row("cross", { subjectId: "account-b" })], asOf)).toThrow(/another subject/);
    expect(() => deriveReliabilityEvidenceProfile("account-a", [row("empty-subject", { subjectId: " " })], asOf)).toThrow(/subjectId is required/);
  });
});
