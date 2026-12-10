export const REPUTATION_EVIDENCE_VERSION = "0.1.0" as const;
const DAY = 86_400_000;

export type ExchangeVerification = "provider_verified" | "mutual_confirmation" | "unilateral_claim";
export type ExchangeEvidenceStatus = "completed" | "disputed" | "reversed";
export type DisputeResolution = "resolved_in_favor" | "resolved_against" | "unresolved";

export interface TrustedExchangeEvidence {
  exchangeId: string;
  subjectId: string;
  counterpartyId: string;
  startedAt: string;
  completedAt: string | null;
  verification: ExchangeVerification;
  status: ExchangeEvidenceStatus;
  disputeResolution: DisputeResolution | null;
}

export interface ReputationEvidenceProfile {
  schemaVersion: typeof REPUTATION_EVIDENCE_VERSION;
  subjectId: string;
  asOf: string;
  eligibleCompletedExchanges: number;
  providerVerifiedCompletions: number;
  mutualConfirmations: number;
  unilateralClaims: number;
  unresolvedDisputes: number;
  resolvedDisputesInFavor: number;
  resolvedDisputesAgainst: number;
  reversals: number;
  uniqueCounterparties: number;
  mostFrequentCounterpartyShare: number;
  completedLast30Days: number;
  completedLast90Days: number;
  daysSinceFirstEligibleCompletion: number | null;
  limitations: string[];
}

function timestamp(value: string, field: string): number {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) throw new Error("Invalid " + field);
  return parsed;
}

/**
 * Derives descriptive direct-exchange evidence, not a reputation score.
 * Inputs must be normalized by a trusted server adapter; client claims are not authoritative.
 * Disputed, reversed and unilateral records never increase eligible completion evidence.
 */
export function deriveReputationEvidenceProfile(
  subjectId: string,
  records: TrustedExchangeEvidence[],
  asOf: string,
): ReputationEvidenceProfile {
  if (typeof subjectId !== "string" || !subjectId.trim()) throw new Error("subjectId is required");
  if (!Array.isArray(records)) throw new Error("records must be an array");
  const now = timestamp(asOf, "asOf");
  const ids = new Set<string>();
  const eligible: TrustedExchangeEvidence[] = [];
  let providerVerifiedCompletions = 0;
  let mutualConfirmations = 0;
  let unilateralClaims = 0;
  let unresolvedDisputes = 0;
  let resolvedDisputesInFavor = 0;
  let resolvedDisputesAgainst = 0;
  let reversals = 0;

  for (const row of records) {
    if (!row || typeof row !== "object") throw new Error("Exchange evidence row must be an object");
    for (const [field, value] of Object.entries({
      exchangeId: row.exchangeId, subjectId: row.subjectId, counterpartyId: row.counterpartyId,
    })) {
      if (typeof value !== "string" || !value.trim()) throw new Error(field + " is required");
    }
    if (row.subjectId !== subjectId) throw new Error("Exchange evidence belongs to another subject");
    if (row.subjectId === row.counterpartyId) throw new Error("Self-exchanges are not valid");
    if (ids.has(row.exchangeId)) throw new Error("Duplicate exchange evidence: " + row.exchangeId);
    ids.add(row.exchangeId);
    const started = timestamp(row.startedAt, "startedAt");
    if (started > now) throw new Error("Exchange starts after asOf");
    if (!["provider_verified", "mutual_confirmation", "unilateral_claim"].includes(row.verification)) throw new Error("Unknown exchange verification");
    if (!["completed", "disputed", "reversed"].includes(row.status)) throw new Error("Unknown exchange status");
    if (row.completedAt !== null) {
      const completed = timestamp(row.completedAt, "completedAt");
      if (completed < started || completed > now) throw new Error("Invalid completedAt");
    }
    if (row.status === "completed" && (row.completedAt === null || row.disputeResolution !== null)) throw new Error("Completed evidence requires completedAt and no dispute resolution");
    if (row.status === "disputed" && !["unresolved", "resolved_in_favor", "resolved_against"].includes(row.disputeResolution ?? "")) throw new Error("Disputed evidence requires a valid resolution state");
    if (row.status === "disputed" && row.disputeResolution === "resolved_in_favor" && row.completedAt === null) throw new Error("A dispute resolved in favor requires a completedAt timestamp");
    if (row.status === "reversed" && row.disputeResolution !== null) throw new Error("Reversed evidence cannot also carry dispute resolution");

    if (row.verification === "unilateral_claim") unilateralClaims++;
    if (row.status === "reversed") reversals++;
    if (row.status === "disputed") {
      if (row.disputeResolution === "unresolved") unresolvedDisputes++;
      if (row.disputeResolution === "resolved_in_favor") resolvedDisputesInFavor++;
      if (row.disputeResolution === "resolved_against") resolvedDisputesAgainst++;
    }
    const resolvedValidDispute = row.status === "disputed" && row.disputeResolution === "resolved_in_favor";
    if ((row.status === "completed" || resolvedValidDispute) && row.verification !== "unilateral_claim") {
      eligible.push(row);
      if (row.verification === "provider_verified") providerVerifiedCompletions++;
      if (row.verification === "mutual_confirmation") mutualConfirmations++;
    }
  }

  const partnerCounts = new Map<string, number>();
  for (const row of eligible) partnerCounts.set(row.counterpartyId, (partnerCounts.get(row.counterpartyId) ?? 0) + 1);
  const completedLast30Days = eligible.filter(row => timestamp(row.completedAt!, "completedAt") >= now - 30 * DAY).length;
  const completedLast90Days = eligible.filter(row => timestamp(row.completedAt!, "completedAt") >= now - 90 * DAY).length;
  const firstCompletedAt = eligible.length ? Math.min(...eligible.map(row => timestamp(row.completedAt!, "completedAt"))) : null;
  const maxPartnerCount = Math.max(0, ...partnerCounts.values());

  return {
    schemaVersion: REPUTATION_EVIDENCE_VERSION,
    subjectId,
    asOf: new Date(now).toISOString(),
    eligibleCompletedExchanges: eligible.length,
    providerVerifiedCompletions,
    mutualConfirmations,
    unilateralClaims,
    unresolvedDisputes,
    resolvedDisputesInFavor,
    resolvedDisputesAgainst,
    reversals,
    uniqueCounterparties: partnerCounts.size,
    mostFrequentCounterpartyShare: eligible.length ? maxPartnerCount / eligible.length : 0,
    completedLast30Days,
    completedLast90Days,
    daysSinceFirstEligibleCompletion: firstCompletedAt === null ? null : (now - firstCompletedAt) / DAY,
    limitations: [
      "This profile is descriptive evidence, not a reputation score, trust verdict or enforcement decision.",
      "Provider verification and mutual confirmation are reported separately; mutual confirmation can still be collusive.",
      "Unilateral claims, unresolved disputes and reversals do not add positive completion evidence.",
      "A dispute resolved in the subject's favor restores eligibility for descriptive completion evidence; it does not create bonus reputation.",
      "Counterparty concentration is context only and must not penalize legitimate recurring pairs or small communities.",
      "Inputs must be produced by authenticated server-side adapters; this function does not authenticate sources or verify payloads.",
      "No reputation points, negative penalty, risk probability, KYC request, restriction or ban is calculated.",
    ],
  };
}
