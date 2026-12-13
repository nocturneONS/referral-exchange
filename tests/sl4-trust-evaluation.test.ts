import { describe, expect, it } from "vitest";
import { buildSl4EvaluationReport, type ObservableTrustProfile, type AnalystOracleEntry } from "../packages/simulation-engine/src/sl4-trust-evaluation.js";

const profile = (subjectId: string, fingerprint: string, overrides: Partial<ObservableTrustProfile> = {}): ObservableTrustProfile => ({
  subjectId, observableFingerprint: fingerprint,
  eligibleCompletedExchanges: 4, providerVerifiedCompletions: 2, mutualConfirmations: 2,
  unresolvedDisputes: 0, reversals: 0, uniqueCounterparties: 3,
  mostFrequentCounterpartyShare: 0.5, reliabilitySampleSize: 4,
  conflictingConfirmations: 0, missingSources: 0, ...overrides,
});
const oracle = (subjectId: string, cohort: AnalystOracleEntry["cohort"]): AnalystOracleEntry => ({ subjectId, cohort });
const generatedAt = "2026-12-13T12:00:00.000Z";

describe("SL4 analyst-side trust cohort evaluation", () => {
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
    expect(report.identifiability.conclusion).toContain("cannot reliably infer intent");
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
