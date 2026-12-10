import { describe, expect, it } from "vitest";
import { buildTrustEvidenceReport } from "../packages/simulation-engine/src/trust-evidence-report.js";
import { deriveReputationEvidenceProfile, type TrustedExchangeEvidence } from "../packages/simulation-engine/src/reputation-evidence.js";
import { deriveReliabilityEvidenceProfile, type ReliabilityEvidenceRecord } from "../packages/simulation-engine/src/reliability-evidence.js";

const asOf = "2026-12-10T00:00:00.000Z";
const reputationRow = (exchangeId: string, overrides: Partial<TrustedExchangeEvidence> = {}): TrustedExchangeEvidence => ({
  exchangeId, subjectId: "account-a", counterpartyId: "account-b",
  startedAt: "2026-12-09T10:00:00.000Z", completedAt: "2026-12-09T11:00:00.000Z",
  verification: "provider_verified", status: "completed", disputeResolution: null, ...overrides,
});
const reliabilityRow = (exchangeId: string, overrides: Partial<ReliabilityEvidenceRecord> = {}): ReliabilityEvidenceRecord => ({
  exchangeId, subjectId: "account-a", verification: "provider_verified",
  sourceCompleteness: "complete", confirmationConsistency: "not_applicable",
  status: "completed", disputeResolution: null,
  occurredAt: "2026-12-09T10:00:00.000Z", recordedAt: "2026-12-09T10:05:00.000Z",
  correctionCount: 0, ...overrides,
});

describe("separate-axis trust evidence report", () => {
  it("combines profiles for one subject and time without calculating a score", () => {
    const reputation = deriveReputationEvidenceProfile("account-a", [reputationRow("r1")], asOf);
    const reliability = deriveReliabilityEvidenceProfile("account-a", [
      reliabilityRow("e1"), reliabilityRow("e2", { verification: "mutual_confirmation", confirmationConsistency: "consistent" }),
    ], asOf);
    const report = buildTrustEvidenceReport(reputation, reliability);
    expect(report.subjectId).toBe("account-a");
    expect(report.asOf).toBe(asOf);
    expect(report.axes.reputation.profile.eligibleCompletedExchanges).toBe(1);
    expect(report.axes.reliability.profile.sampleSize).toBe(2);
    expect(report.aggregation).toMatchObject({
      combinedScore: null, ranking: null, automaticDecision: false,
    });
    expect(report.comparability.sampleSizesAreDirectlyComparable).toBe(false);
  });

  it("does not mistake a low-volume profile for a negative result", () => {
    const reputation = deriveReputationEvidenceProfile("account-a", [], asOf);
    const reliability = deriveReliabilityEvidenceProfile("account-a", [], asOf);
    const report = buildTrustEvidenceReport(reputation, reliability);
    expect(report.axes.reputation.profile.eligibleCompletedExchanges).toBe(0);
    expect(report.axes.reliability.profile.sampleSize).toBe(0);
    expect(report.interpretation.some(line => line.includes("absence of evidence"))).toBe(true);
    expect(report.aggregation.automaticDecision).toBe(false);
  });

  it("rejects cross-subject profiles", () => {
    const reputation = deriveReputationEvidenceProfile("account-a", [], asOf);
    const reliability = deriveReliabilityEvidenceProfile("account-b", [], asOf);
    expect(() => buildTrustEvidenceReport(reputation, reliability)).toThrow(/different subjects/);
  });

  it("rejects mismatched evaluation timestamps", () => {
    const reputation = deriveReputationEvidenceProfile("account-a", [], asOf);
    const reliability = deriveReliabilityEvidenceProfile("account-a", [], "2026-12-10T01:00:00.000Z");
    expect(() => buildTrustEvidenceReport(reputation, reliability)).toThrow(/same evaluation timestamp/);
  });

  it("preserves conflicting evidence as a reliability observation without converting it into a ban", () => {
    const reputation = deriveReputationEvidenceProfile("account-a", [reputationRow("r1")], asOf);
    const reliability = deriveReliabilityEvidenceProfile("account-a", [
      reliabilityRow("e1", { verification: "mutual_confirmation", confirmationConsistency: "conflicting" }),
    ], asOf);
    const report = buildTrustEvidenceReport(reputation, reliability);
    expect(report.axes.reliability.profile.confirmationConsistency.conflicting).toBe(1);
    expect(report.aggregation.automaticDecision).toBe(false);
    expect(report.aggregation.combinedScore).toBeNull();
  });
});
