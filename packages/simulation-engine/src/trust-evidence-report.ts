import type { ReputationEvidenceProfile } from "./reputation-evidence.js";
import type { ReliabilityEvidenceProfile } from "./reliability-evidence.js";

export const TRUST_EVIDENCE_REPORT_VERSION = "0.1.0" as const;

export interface TrustEvidenceReport {
  schemaVersion: typeof TRUST_EVIDENCE_REPORT_VERSION;
  subjectId: string;
  asOf: string;
  axes: {
    reputation: {
      meaning: "observed_exchange_history";
      profile: ReputationEvidenceProfile;
    };
    reliability: {
      meaning: "quality_and_provenance_of_evidence";
      profile: ReliabilityEvidenceProfile;
    };
  };
  aggregation: {
    combinedScore: null;
    ranking: null;
    automaticDecision: false;
    reason: string;
  };
  comparability: {
    sameSubject: true;
    sameEvaluationTime: true;
    reputationSampleSize: number;
    reliabilitySampleSize: number;
    sampleSizesAreDirectlyComparable: false;
    note: string;
  };
  interpretation: string[];
  limitations: string[];
}

/**
 * Combines two already-derived profiles into a report without collapsing
 * reputation and evidence reliability into a score or decision.
 */
export function buildTrustEvidenceReport(
  reputation: ReputationEvidenceProfile,
  reliability: ReliabilityEvidenceProfile,
): TrustEvidenceReport {
  if (!reputation || typeof reputation !== "object") throw new Error("A reputation profile is required");
  if (!reliability || typeof reliability !== "object") throw new Error("A reliability profile is required");
  if (!reputation.subjectId || !reliability.subjectId) throw new Error("Both profiles must identify a subject");
  if (reputation.subjectId !== reliability.subjectId) throw new Error("Trust evidence profiles belong to different subjects");
  if (!reputation.asOf || reputation.asOf !== reliability.asOf) throw new Error("Trust evidence profiles must use the same evaluation timestamp");
  if (reputation.schemaVersion !== "0.1.0" || reliability.schemaVersion !== "0.1.0") {
    throw new Error("Unsupported evidence profile version");
  }

  return {
    schemaVersion: TRUST_EVIDENCE_REPORT_VERSION,
    subjectId: reputation.subjectId,
    asOf: reputation.asOf,
    axes: {
      reputation: { meaning: "observed_exchange_history", profile: reputation },
      reliability: { meaning: "quality_and_provenance_of_evidence", profile: reliability },
    },
    aggregation: {
      combinedScore: null,
      ranking: null,
      automaticDecision: false,
      reason: "Reputation and reliability measure different things and must be reviewed independently.",
    },
    comparability: {
      sameSubject: true,
      sameEvaluationTime: true,
      reputationSampleSize: reputation.eligibleCompletedExchanges,
      reliabilitySampleSize: reliability.sampleSize,
      sampleSizesAreDirectlyComparable: false,
      note: "The reputation count includes eligible completions; the reliability count includes all normalized evidence records, including claims, disputes and reversals.",
    },
    interpretation: [
      "Reputation describes eligible exchange history, recency and counterparty distribution; it does not establish that the supporting records are independently trustworthy.",
      "Reliability describes provenance, completeness and consistency of the evidence; it does not establish that the user is honest or that the activity is beneficial.",
      "Provider-verified records and mutual confirmations remain distinct evidence categories; neither is converted into an arbitrary weighted score.",
      "Low sample volume is an absence of evidence, not evidence of poor conduct or low reliability.",
      "Conflicts, unresolved disputes, reversals, missing source data, late ingestion and corrections require context; none is an automatic fraud verdict.",
      "Mutual confirmation can be coordinated. Confirmation consistency must not be treated as proof of independent identities.",
    ],
    limitations: [
      "This is a descriptive report only. It does not calculate trust, fraud probability, eligibility, KYC requirements, restrictions or bans.",
      "The report trusts the two input profiles. Their source records must be authenticated and normalized by server-side adapters.",
      "The current Event Registry does not yet provide every field required by both profiles; no unsupported provenance or confirmation data should be inferred.",
      "Profile sample sizes have different definitions and must not be compared as if they shared one denominator.",
      "No production policy, threshold, account ranking or enforcement integration is selected.",
    ],
  };
}
