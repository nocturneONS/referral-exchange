import { describe, expect, it } from "vitest";
import { deriveReputationEvidenceProfile, type TrustedExchangeEvidence } from "../packages/simulation-engine/src/reputation-evidence.js";
import { deriveReliabilityEvidenceProfile, type ReliabilityEvidenceRecord } from "../packages/simulation-engine/src/reliability-evidence.js";
import {
  buildSl4EvaluationReport,
  buildSl4EvaluationReportFromEvidenceProfiles,
  buildSl4ObservableProfiles,
  type ObservableTrustProfile,
  type AnalystOracleEntry,
} from "../packages/simulation-engine/src/sl4-trust-evaluation.js";

const asOf = "2026-12-13T12:00:00.000Z";
const generatedAt = asOf;
const evidence = (subjectId: string, exchangeId: string, overrides: Partial<TrustedExchangeEvidence> = {}): TrustedExchangeEvidence => ({
  exchangeId, subjectId, counterpartyId: subjectId + "-partner",
  startedAt: "2026-12-01T10:00:00.000Z", completedAt: "2026-12-01T11:00:00.000Z",
  verification: "provider_verified", status: "completed", disputeResolution: null, ...overrides,
});
const reliability = (subjectId: string, exchangeId: string, overrides: Partial<ReliabilityEvidenceRecord> = {}): ReliabilityEvidenceRecord => ({
  exchangeId, subjectId, verification: "provider_verified", sourceCompleteness: "complete",
  confirmationConsistency: "not_applicable", status: "completed", disputeResolution: null,
  occurredAt: "2026-12-01T11:00:00.000Z", recordedAt: "2026-12-01T11:05:00.000Z",
  correctionCount: 0, ...overrides,
});
const rep = (subjectId: string, overrides: Partial<TrustedExchangeEvidence> = {}) =>
  deriveReputationEvidenceProfile(subjectId, [evidence(subjectId, subjectId + "-ex", overrides)], asOf);
const rel = (subjectId: string, overrides: Partial<ReliabilityEvidenceRecord> = {}) =>
  deriveReliabilityEvidenceProfile(subjectId, [reliability(subjectId, subjectId + "-ex", overrides)], asOf);
const profile = (subjectId: string, fingerprint: string, overrides: Partial<ObservableTrustProfile> = {}): ObservableTrustProfile => ({
  subjectId, observableFingerprint: fingerprint,
  eligibleCompletedExchanges: 4, providerVerifiedCompletions: 2, mutualConfirmations: 2,
  unresolvedDisputes: 0, reversals: 0, uniqueCounterparties: 3,
  mostFrequentCounterpartyShare: 0.5, reliabilitySampleSize: 4,
  conflictingConfirmations: 0, missingSources: 0, ...overrides,
});
const oracle = (subjectId: string, cohort: AnalystOracleEntry["cohort"]): AnalystOracleEntry => ({ subjectId, cohort });

describe("SL4 analyst-side trust cohort evaluation", () => {
  it("builds observable profiles from the existing reputation and reliability derivations", () => {
    const profiles = buildSl4ObservableProfiles([rep("a"), rep("b")], [rel("a"), rel("b")]);
    expect(profiles).toHaveLength(2);
    expect(profiles[0]).toMatchObject({
      subjectId: "a", eligibleCompletedExchanges: 1, providerVerifiedCompletions: 1,
      reliabilitySampleSize: 1, missingSources: 0,
    });
    expect(profiles[0]?.observableFingerprint).toMatch(/^[a-f0-9]{64}$/);
  });

  it("fingerprints identical observable metrics equally across different subjects", () => {
    const profiles = buildSl4ObservableProfiles([rep("a"), rep("b")], [rel("a"), rel("b")]);
    expect(profiles[0]?.observableFingerprint).toBe(profiles[1]?.observableFingerprint);
  });

  it("changes the fingerprint when an evaluator-visible metric changes", () => {
    const repA = rep("a");
    const repB = deriveReputationEvidenceProfile("b", [
      evidence("b", "b-ex-1"),
      evidence("b", "b-ex-2", { counterpartyId: "other-partner" }),
    ], asOf);
    const profiles = buildSl4ObservableProfiles([repA, repB], [rel("a"), rel("b")]);
    expect(profiles[0]?.observableFingerprint).not.toBe(profiles[1]?.observableFingerprint);
  });

  it("keeps source gaps and conflicting confirmations as evidence-quality observations", () => {
    const result = buildSl4ObservableProfiles(
      [rep("a")],
      [rel("a", { sourceCompleteness: "missing", verification: "mutual_confirmation", confirmationConsistency: "conflicting" })],
    );
    expect(result[0]).toMatchObject({ missingSources: 1, conflictingConfirmations: 1 });
  });

  it("requires one-to-one profile pairs and matching evaluation timestamps", () => {
    expect(() => buildSl4ObservableProfiles([rep("a")], [])).toThrow(/Missing reliability profile/);
    expect(() => buildSl4ObservableProfiles([rep("a")], [deriveReliabilityEvidenceProfile("b", [], asOf)])).toThrow(/Missing reliability profile/);
    const later = deriveReliabilityEvidenceProfile("a", [], "2026-12-14T00:00:00.000Z");
    expect(() => buildSl4ObservableProfiles([rep("a")], [later])).toThrow(/same asOf/);
  });

  it("builds the analyst report without allowing oracle labels into observable profile construction", () => {
    const report = buildSl4EvaluationReportFromEvidenceProfiles(
      [rep("honest"), rep("adversary")], [rel("honest"), rel("adversary")],
      [oracle("honest", "organic_control"), oracle("adversary", "coordinated_abuse")],
      generatedAt,
    );
    expect(report.profileCount).toBe(2);
    expect(report.identifiability.crossCohortIndistinguishableGroups).toBe(1);
  });

  it("stratifies observable profiles without mixing oracle labels into profile metrics", () => {
    const rows = [
      profile("a", "fp-a", { eligibleCompletedExchanges: 2 }),
      profile("b", "fp-b", { eligibleCompletedExchanges: 8 }),
    ];
    const report = buildSl4EvaluationReport(rows, [
      oracle("a", "newcomer"), oracle("b", "high_volume_legitimate"),
    ], generatedAt);
    expect(report.cohortSummaries.find(row => row.cohort === "newcomer")?.meanEligibleCompletions).toBe(2);
    expect(report.cohortSummaries.find(row => row.cohort === "high_volume_legitimate")?.meanEligibleCompletions).toBe(8);
    expect(report).not.toHaveProperty("score");
    expect(report.fairnessNotes.some(note => note.includes("Newcomers"))).toBe(true);
  });

  it("flags identical observable histories across different oracle cohorts as unidentifiable", () => {
    const report = buildSl4EvaluationReport(
      [profile("honest", "same-visible-history"), profile("adversary", "same-visible-history")],
      [oracle("honest", "organic_control"), oracle("adversary", "coordinated_abuse")],
      generatedAt,
    );
    expect(report.identifiability.crossCohortIndistinguishableGroups).toBe(1);
    expect(report.identifiability.pairs[0]).toMatchObject({
      subjects: ["adversary", "honest"],
      cohorts: ["coordinated_abuse", "organic_control"],
      indistinguishableAcrossCohorts: true,
    });
    expect(report.identifiability.conclusion).toContain("can reliably infer intent");
  });

  it("does not confuse a legitimate recurring pair with an abuse verdict", () => {
    const report = buildSl4EvaluationReport(
      [profile("pair-user", "repeat", { uniqueCounterparties: 1, mostFrequentCounterpartyShare: 1 })],
      [oracle("pair-user", "legitimate_recurring_pair")],
      generatedAt,
    );
    expect(report.cohortSummaries[0]?.meanCounterpartyConcentration).toBe(1);
    expect(report.fairnessNotes.some(note => note.includes("context, not a penalty"))).toBe(true);
  });

  it("requires a complete one-to-one mapping between profiles and analyst oracle", () => {
    expect(() => buildSl4EvaluationReport([profile("a", "fp")], [], generatedAt)).toThrow(/exactly one/);
    expect(() => buildSl4EvaluationReport([profile("a", "fp")], [oracle("missing", "organic_control")], generatedAt)).toThrow(/no matching/);
  });

  it("rejects duplicate subjects and impossible profile counts", () => {
    expect(() => buildSl4EvaluationReport(
      [profile("a", "fp1"), profile("a", "fp2")],
      [oracle("a", "organic_control")], generatedAt,
    )).toThrow(/Duplicate profile/);
    expect(() => buildSl4EvaluationReport(
      [profile("a", "fp", { providerVerifiedCompletions: 9 })],
      [oracle("a", "organic_control")], generatedAt,
    )).toThrow(/cannot exceed/);
  });

  it("keeps missing evidence and conflicts as cohort quality observations", () => {
    const report = buildSl4EvaluationReport(
      [profile("a", "fp", { missingSources: 2, conflictingConfirmations: 1 })],
      [oracle("a", "organic_control")], generatedAt,
    );
    expect(report.cohortSummaries[0]).toMatchObject({ subjectsWithConflicts: 1, subjectsWithMissingSources: 1 });
    expect(report.fairnessNotes.some(note => note.includes("coverage limitation"))).toBe(true);
  });
});
