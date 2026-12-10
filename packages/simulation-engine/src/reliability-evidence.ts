export const RELIABILITY_EVIDENCE_VERSION = "0.1.0" as const;

export type ReliabilityVerification = "provider_verified" | "mutual_confirmation" | "unilateral_claim";
export type ReliabilitySourceCompleteness = "complete" | "partial" | "missing";
export type ConfirmationConsistency = "consistent" | "conflicting" | "incomplete" | "not_applicable";
export type ReliabilityRecordStatus = "completed" | "disputed" | "reversed";
export type ReliabilityDisputeResolution = "resolved" | "unresolved";

export interface ReliabilityEvidenceRecord {
  exchangeId: string;
  subjectId: string;
  verification: ReliabilityVerification;
  sourceCompleteness: ReliabilitySourceCompleteness;
  confirmationConsistency: ConfirmationConsistency;
  status: ReliabilityRecordStatus;
  disputeResolution: ReliabilityDisputeResolution | null;
  occurredAt: string;
  recordedAt: string;
  correctionCount: number;
}

export interface ReliabilityEvidenceProfile {
  subjectId: string;
  schemaVersion: typeof RELIABILITY_EVIDENCE_VERSION;
  asOf: string;
  sampleSize: number;
  provenance: { providerVerified: number; mutualConfirmation: number; unilateralClaim: number };
  sourceCompleteness: { complete: number; partial: number; missing: number; completeShare: number; denominator: number };
  confirmationConsistency: { consistent: number; conflicting: number; incomplete: number; notApplicable: number; consistentShare: number | null; denominator: number };
  disputeOutcomes: { disputed: number; resolved: number; unresolved: number; resolutionShare: number | null; denominator: number };
  reversals: { count: number; share: number; denominator: number };
  ingestionTiming: { medianLagHours: number | null; denominator: number };
  corrections: { recordsWithCorrections: number; totalCorrections: number; denominator: number };
  limitations: string[];
}

function parseTimestamp(value: string, field: string): number {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) throw new Error("Invalid " + field);
  return parsed;
}

function isOneOf<T extends string>(value: unknown, values: readonly T[]): value is T {
  return typeof value === "string" && values.includes(value as T);
}

/** Describes evidence quality separately from user reputation; it is not a verdict. */
export function deriveReliabilityEvidenceProfile(subjectId: string, records: ReliabilityEvidenceRecord[], asOf: string): ReliabilityEvidenceProfile {
  if (typeof subjectId !== "string" || !subjectId.trim()) throw new Error("subjectId is required");
  if (!Array.isArray(records)) throw new Error("records must be an array");
  const now = parseTimestamp(asOf, "asOf");
  const ids = new Set<string>();
  let providerVerified = 0, mutualConfirmation = 0, unilateralClaim = 0;
  let complete = 0, partial = 0, missing = 0;
  let consistent = 0, conflicting = 0, incomplete = 0, notApplicable = 0;
  let disputed = 0, resolved = 0, unresolved = 0, reversals = 0;
  let recordsWithCorrections = 0, totalCorrections = 0;
  const ingestionLags: number[] = [];

  for (const row of records) {
    if (!row || typeof row !== "object") throw new Error("Reliability evidence row must be an object");
    if (typeof row.exchangeId !== "string" || !row.exchangeId.trim()) throw new Error("exchangeId is required");
    if (ids.has(row.exchangeId)) throw new Error("Duplicate exchange evidence: " + row.exchangeId);
    ids.add(row.exchangeId);
    if (typeof row.subjectId !== "string" || !row.subjectId.trim()) throw new Error("subjectId is required on each record");
    if (row.subjectId !== subjectId) throw new Error("Reliability evidence belongs to another subject");
    if (!isOneOf(row.verification, ["provider_verified", "mutual_confirmation", "unilateral_claim"])) throw new Error("Unknown exchange verification");
    if (!isOneOf(row.sourceCompleteness, ["complete", "partial", "missing"])) throw new Error("Unknown source completeness");
    if (!isOneOf(row.confirmationConsistency, ["consistent", "conflicting", "incomplete", "not_applicable"])) throw new Error("Unknown confirmation consistency");
    if (!isOneOf(row.status, ["completed", "disputed", "reversed"])) throw new Error("Unknown exchange status");
    if (row.status === "disputed" && !isOneOf(row.disputeResolution, ["resolved", "unresolved"])) throw new Error("Disputed evidence requires a resolution state");
    if (row.status !== "disputed" && row.disputeResolution !== null) throw new Error("Only disputed evidence may carry a dispute resolution");
    if (!Number.isInteger(row.correctionCount) || row.correctionCount < 0) throw new Error("correctionCount must be a nonnegative integer");

    const occurred = parseTimestamp(row.occurredAt, "occurredAt");
    const recorded = parseTimestamp(row.recordedAt, "recordedAt");
    if (occurred > recorded || recorded > now) throw new Error("Invalid event ingestion chronology");
    ingestionLags.push((recorded - occurred) / 3_600_000);

    if (row.verification === "provider_verified") providerVerified++;
    if (row.verification === "mutual_confirmation") mutualConfirmation++;
    if (row.verification === "unilateral_claim") unilateralClaim++;
    if (row.sourceCompleteness === "complete") complete++;
    if (row.sourceCompleteness === "partial") partial++;
    if (row.sourceCompleteness === "missing") missing++;
    if (row.confirmationConsistency === "consistent") consistent++;
    if (row.confirmationConsistency === "conflicting") conflicting++;
    if (row.confirmationConsistency === "incomplete") incomplete++;
    if (row.confirmationConsistency === "not_applicable") notApplicable++;
    if (row.status === "disputed") {
      disputed++;
      if (row.disputeResolution === "resolved") resolved++;
      if (row.disputeResolution === "unresolved") unresolved++;
    }
    if (row.status === "reversed") reversals++;
    if (row.correctionCount > 0) recordsWithCorrections++;
    totalCorrections += row.correctionCount;
  }

  const median = (values: number[]): number | null => {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
  };
  const confirmationDenominator = consistent + conflicting + incomplete;
  return {
    subjectId,
    schemaVersion: RELIABILITY_EVIDENCE_VERSION,
    asOf: new Date(now).toISOString(),
    sampleSize: records.length,
    provenance: { providerVerified, mutualConfirmation, unilateralClaim },
    sourceCompleteness: { complete, partial, missing, completeShare: records.length ? complete / records.length : 0, denominator: records.length },
    confirmationConsistency: {
      consistent, conflicting, incomplete, notApplicable,
      consistentShare: confirmationDenominator ? consistent / confirmationDenominator : null,
      denominator: confirmationDenominator,
    },
    disputeOutcomes: { disputed, resolved, unresolved, resolutionShare: disputed ? resolved / disputed : null, denominator: disputed },
    reversals: { count: reversals, share: records.length ? reversals / records.length : 0, denominator: records.length },
    ingestionTiming: { medianLagHours: median(ingestionLags), denominator: ingestionLags.length },
    corrections: { recordsWithCorrections, totalCorrections, denominator: records.length },
    limitations: [
      "This profile describes evidence provenance and integrity; it is not a user reputation score, fraud verdict or enforcement decision.",
      "Every rate exposes its denominator; null means there were no eligible observations for that rate.",
      "Provider verification, mutual confirmation and unilateral claims are reported as categories, not assigned arbitrary weights.",
      "A consistent pair of confirmations can still be collusive; consistency is not proof of honesty or independent identity.",
      "Missing or partial source data is a coverage limitation, not evidence that the user acted dishonestly.",
      "Disputes, reversals, late ingestion and corrections are reported descriptively and do not create automatic penalties.",
      "No minimum sample-size threshold or confidence label is applied; small samples must be interpreted cautiously.",
      "Records must be normalized by a trusted server-side adapter; this function does not authenticate providers or verify source payloads.",
    ],
  };
}
