import { createHash } from "node:crypto";
import type { ReputationEvidenceProfile } from "./reputation-evidence.js";
import type { ReliabilityEvidenceProfile } from "./reliability-evidence.js";

/**
 * SL4: analyst-side evaluation of synthetic cohorts.
 *
 * The evaluator receives only observable profiles. Scenario truth is accepted
 * separately and used only after profile derivation to stratify aggregate
 * outcomes. It is never passed into a reputation/reliability evaluator.
 * This module is descriptive research tooling, not a production policy.
 */
export const SL4_EVALUATION_VERSION = "1.1.0" as const;

export interface ObservableTrustProfile {
  subjectId: string;
  /** SHA-256 of canonical evaluator-visible metrics; subject identity is excluded. */
  observableFingerprint: string;
  eligibleCompletedExchanges: number;
  providerVerifiedCompletions: number;
  mutualConfirmations: number;
  unresolvedDisputes: number;
  reversals: number;
  uniqueCounterparties: number;
  mostFrequentCounterpartyShare: number;
  reliabilitySampleSize: number;
  conflictingConfirmations: number;
  missingSources: number;
}

export type AnalystCohortLabel =
  | "organic_control"
  | "coordinated_abuse"
  | "newcomer"
  | "legitimate_recurring_pair"
  | "high_volume_legitimate";

export interface AnalystOracleEntry {
  subjectId: string;
  cohort: AnalystCohortLabel;
}

export interface CohortSummary {
  cohort: AnalystCohortLabel;
  subjects: number;
  meanEligibleCompletions: number;
  meanUniqueCounterparties: number;
  meanCounterpartyConcentration: number;
  meanProviderVerifiedShare: number | null;
  subjectsWithConflicts: number;
  subjectsWithMissingSources: number;
}

export interface IdentifiabilityPair {
  fingerprint: string;
  subjects: string[];
  cohorts: AnalystCohortLabel[];
  indistinguishableAcrossCohorts: boolean;
}

export interface Sl4EvaluationReport {
  schemaVersion: typeof SL4_EVALUATION_VERSION;
  generatedAt: string;
  profileCount: number;
  cohortSummaries: CohortSummary[];
  identifiability: {
    observableFingerprintGroups: number;
    crossCohortIndistinguishableGroups: number;
    pairs: IdentifiabilityPair[];
    conclusion: string;
  };
  fairnessNotes: string[];
  limitations: string[];
}

function finiteNonNegative(value: number, field: string): void {
  if (!Number.isFinite(value) || value < 0) throw new Error(field + " must be a finite nonnegative number");
}
function ratio(numerator: number, denominator: number): number | null {
  return denominator ? numerator / denominator : null;
}

/**
 * Joins the existing descriptive reputation and reliability profiles into the
 * observable SL4 input. The two profiles must describe the same subject and
 * evaluation instant. No analyst/oracle fields are accepted by this adapter.
 *
 * The fingerprint excludes subjectId and profile timestamps so genuinely
 * identical observable metric histories can be compared across cohorts.
 */
export function buildSl4ObservableProfiles(
  reputationProfiles: ReputationEvidenceProfile[],
  reliabilityProfiles: ReliabilityEvidenceProfile[],
): ObservableTrustProfile[] {
  if (!Array.isArray(reputationProfiles) || !Array.isArray(reliabilityProfiles)) {
    throw new Error("reputationProfiles and reliabilityProfiles must be arrays");
  }
  const reliabilityBySubject = new Map<string, ReliabilityEvidenceProfile>();
  for (const profile of reliabilityProfiles) {
    if (!profile || typeof profile.subjectId !== "string" || !profile.subjectId.trim()) {
      throw new Error("Every reliability profile needs a subjectId");
    }
    if (reliabilityBySubject.has(profile.subjectId)) throw new Error("Duplicate reliability profile: " + profile.subjectId);
    reliabilityBySubject.set(profile.subjectId, profile);
  }
  const seen = new Set<string>();
  const result = reputationProfiles.map(profile => {
    if (!profile || typeof profile.subjectId !== "string" || !profile.subjectId.trim()) {
      throw new Error("Every reputation profile needs a subjectId");
    }
    if (seen.has(profile.subjectId)) throw new Error("Duplicate reputation profile: " + profile.subjectId);
    seen.add(profile.subjectId);
    const reliability = reliabilityBySubject.get(profile.subjectId);
    if (!reliability) throw new Error("Missing reliability profile for subject: " + profile.subjectId);
    if (Date.parse(profile.asOf) !== Date.parse(reliability.asOf)) {
      throw new Error("Reputation and reliability profiles must share the same asOf timestamp: " + profile.subjectId);
    }
    const metrics = {
      eligibleCompletedExchanges: profile.eligibleCompletedExchanges,
      providerVerifiedCompletions: profile.providerVerifiedCompletions,
      mutualConfirmations: profile.mutualConfirmations,
      unresolvedDisputes: profile.unresolvedDisputes,
      reversals: profile.reversals,
      uniqueCounterparties: profile.uniqueCounterparties,
      mostFrequentCounterpartyShare: profile.mostFrequentCounterpartyShare,
      reliabilitySampleSize: reliability.sampleSize,
      conflictingConfirmations: reliability.confirmationConsistency.conflicting,
      missingSources: reliability.sourceCompleteness.missing,
    };
    const observableFingerprint = createHash("sha256")
      .update(JSON.stringify(metrics))
      .digest("hex");
    return { subjectId: profile.subjectId, observableFingerprint, ...metrics };
  });
  if (seen.size !== reliabilityBySubject.size) {
    const unmatched = [...reliabilityBySubject.keys()].find(subjectId => !seen.has(subjectId));
    throw new Error("Reliability profile has no matching reputation profile: " + unmatched);
  }
  return result.sort((a, b) => a.subjectId.localeCompare(b.subjectId));
}

/**
 * Convenience adapter for the existing evidence derivation outputs. Oracle
 * labels remain a separate argument to the analyst report and are never used
 * to construct or fingerprint observable profiles.
 */
export function buildSl4EvaluationReportFromEvidenceProfiles(
  reputationProfiles: ReputationEvidenceProfile[],
  reliabilityProfiles: ReliabilityEvidenceProfile[],
  oracle: AnalystOracleEntry[],
  generatedAt: string,
): Sl4EvaluationReport {
  return buildSl4EvaluationReport(
    buildSl4ObservableProfiles(reputationProfiles, reliabilityProfiles),
    oracle,
    generatedAt,
  );
}

function parseObservableProfile(profile: ObservableTrustProfile): void {
  if (!profile || typeof profile.subjectId !== "string" || !profile.subjectId.trim()) throw new Error("Every profile needs a subjectId");
  if (typeof profile.observableFingerprint !== "string" || !profile.observableFingerprint.trim()) throw new Error("Every profile needs an observableFingerprint");
  for (const [field, value] of Object.entries({
    eligibleCompletedExchanges: profile.eligibleCompletedExchanges,
    providerVerifiedCompletions: profile.providerVerifiedCompletions,
    mutualConfirmations: profile.mutualConfirmations,
    unresolvedDisputes: profile.unresolvedDisputes,
    reversals: profile.reversals,
    uniqueCounterparties: profile.uniqueCounterparties,
    mostFrequentCounterpartyShare: profile.mostFrequentCounterpartyShare,
    reliabilitySampleSize: profile.reliabilitySampleSize,
    conflictingConfirmations: profile.conflictingConfirmations,
    missingSources: profile.missingSources,
  })) finiteNonNegative(value, field);
  if (profile.mostFrequentCounterpartyShare > 1) throw new Error("mostFrequentCounterpartyShare must be between 0 and 1");
  if (profile.providerVerifiedCompletions > profile.eligibleCompletedExchanges ||
      profile.mutualConfirmations > profile.eligibleCompletedExchanges) {
    throw new Error("Each verification count cannot exceed eligible completions");
  }
}

/**
 * Build a report from already-derived observable profiles and a separate,
 * analyst-only oracle. Oracle labels cannot affect any profile metric.
 */
export function buildSl4EvaluationReport(
  profiles: ObservableTrustProfile[],
  oracle: AnalystOracleEntry[],
  generatedAt: string,
): Sl4EvaluationReport {
  if (!Array.isArray(profiles) || !Array.isArray(oracle)) throw new Error("profiles and oracle must be arrays");
  const time = Date.parse(generatedAt);
  if (!Number.isFinite(time)) throw new Error("generatedAt must be a valid timestamp");
  const bySubject = new Map<string, ObservableTrustProfile>();
  for (const profile of profiles) {
    parseObservableProfile(profile);
    if (bySubject.has(profile.subjectId)) throw new Error("Duplicate profile subject: " + profile.subjectId);
    bySubject.set(profile.subjectId, profile);
  }

  const labels = new Map<string, AnalystCohortLabel>();
  const validCohorts: AnalystCohortLabel[] = [
    "organic_control", "coordinated_abuse", "newcomer",
    "legitimate_recurring_pair", "high_volume_legitimate",
  ];
  for (const entry of oracle) {
    if (!entry || !bySubject.has(entry.subjectId)) throw new Error("Oracle entry has no matching observable profile");
    if (!validCohorts.includes(entry.cohort)) throw new Error("Unknown analyst cohort");
    if (labels.has(entry.subjectId)) throw new Error("Duplicate oracle subject: " + entry.subjectId);
    labels.set(entry.subjectId, entry.cohort);
  }
  if (labels.size !== bySubject.size) throw new Error("Every profile must have exactly one analyst cohort label");

  const cohorts = new Map<AnalystCohortLabel, ObservableTrustProfile[]>();
  for (const [subjectId, profile] of bySubject) {
    const cohort = labels.get(subjectId)!;
    const rows = cohorts.get(cohort) ?? [];
    rows.push(profile);
    cohorts.set(cohort, rows);
  }
  const cohortSummaries = [...cohorts.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([cohort, rows]) => {
    const mean = (pick: (row: ObservableTrustProfile) => number) =>
      rows.reduce((sum, row) => sum + pick(row), 0) / rows.length;
    const providerDenominator = rows.reduce((sum, row) => sum + row.eligibleCompletedExchanges, 0);
    const providerNumerator = rows.reduce((sum, row) => sum + row.providerVerifiedCompletions, 0);
    return {
      cohort,
      subjects: rows.length,
      meanEligibleCompletions: mean(row => row.eligibleCompletedExchanges),
      meanUniqueCounterparties: mean(row => row.uniqueCounterparties),
      meanCounterpartyConcentration: mean(row => row.mostFrequentCounterpartyShare),
      meanProviderVerifiedShare: ratio(providerNumerator, providerDenominator),
      subjectsWithConflicts: rows.filter(row => row.conflictingConfirmations > 0).length,
      subjectsWithMissingSources: rows.filter(row => row.missingSources > 0).length,
    };
  });

  const fingerprintGroups = new Map<string, ObservableTrustProfile[]>();
  for (const profile of profiles) {
    const rows = fingerprintGroups.get(profile.observableFingerprint) ?? [];
    rows.push(profile);
    fingerprintGroups.set(profile.observableFingerprint, rows);
  }
  const pairs: IdentifiabilityPair[] = [...fingerprintGroups.entries()]
    .filter(([, rows]) => rows.length > 1)
    .map(([fingerprint, rows]) => {
      const groupCohorts = [...new Set(rows.map(row => labels.get(row.subjectId)!))].sort();
      return {
        fingerprint,
        subjects: rows.map(row => row.subjectId).sort(),
        cohorts: groupCohorts,
        indistinguishableAcrossCohorts: groupCohorts.length > 1,
      };
    });
  const crossCohort = pairs.filter(pair => pair.indistinguishableAcrossCohorts).length;

  return {
    schemaVersion: SL4_EVALUATION_VERSION,
    generatedAt: new Date(time).toISOString(),
    profileCount: profiles.length,
    cohortSummaries,
    identifiability: {
      observableFingerprintGroups: pairs.length,
      crossCohortIndistinguishableGroups: crossCohort,
      pairs,
      conclusion: crossCohort
        ? "At least one observable history occurs in multiple analyst cohorts. No evaluator using only these observations can reliably infer intent for those subjects."
        : "No cross-cohort identical fingerprints were found in this sample; this does not prove that intent is identifiable in general.",
    },
    fairnessNotes: [
      "Newcomers and low-volume users must not be treated as suspicious solely because they have little history.",
      "Legitimate recurring counterparties and small communities are explicit control cohorts; concentration is context, not a penalty.",
      "High-volume legitimate users are required controls for burst and volume-sensitive signals.",
      "Missing source data is a coverage limitation, not evidence of misconduct.",
      "Conflicting confirmations are an evidence-quality observation, not an automatic adverse decision.",
      "Cohort labels are analyst-only ground truth and must never enter a live reputation or trust evaluator.",
    ],
    limitations: [
      "This report evaluates cohort-level descriptive differences; it does not train or validate a fraud classifier.",
      "Observable fingerprints are SHA-256 digests of canonical evaluator-visible metrics and exclude subject identity.",
      "Identical fingerprints across different oracle cohorts demonstrate a fundamental identifiability limit for this feature set.",
      "Different fingerprints do not establish intent, collusion, identity independence or fraud.",
      "Means and shares can hide within-cohort variation; inspect distributions and sample sizes before any policy discussion.",
      "No score, ranking, KYC trigger, restriction, penalty or ban is produced.",
    ],
  };
}
