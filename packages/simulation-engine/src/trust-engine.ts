import type { EventRegistry } from "./event-registry.js";
import {
  createLedgerBackedBehavioralObservation,
  deriveIndependentRiskEvidence,
  toModerationEvidenceCounts,
  type ContextSignalObservation,
  type IndependentRiskEvidence,
  type LedgerBackedSignalInput,
} from "./signal-provenance.js";
import {
  recommendEnforcement,
  type EnforcementRecommendation,
  type KycState,
} from "./moderation-policy.js";

export const TRUST_ENGINE_VERSION = "0.1.0" as const;
export const TRUST_POLICY_VERSION = "0.1.0" as const;

export type TrustState = "normal" | "enhanced_monitoring" | "verification_requested" | "human_review";
export const TRUST_EVIDENCE_WINDOWS_DAYS = [1, 3, 7] as const;
export type TrustEvidenceWindowDays = typeof TRUST_EVIDENCE_WINDOWS_DAYS[number];

export interface TrustEvaluationInput {
  subjectId: string;
  evaluatedAt: string;
  behavioralSignals: LedgerBackedSignalInput[];
  contextSignals?: ContextSignalObservation[];
  kycState: KycState;
  activityAccelerationRatio: number;
  previousKycRequests: number;
  previousModerationCases: number;
}

export interface TrustEvaluation {
  engineVersion: typeof TRUST_ENGINE_VERSION;
  policyVersion: typeof TRUST_POLICY_VERSION;
  subjectId: string;
  evaluatedAt: string;
  state: TrustState;
  /** Rolling evidence summaries; the 7-day window is the current policy input. */
  evidenceWindows: Array<{ windowDays: TrustEvidenceWindowDays; distinctRiskSignals: number; signalDays: number; networkContextObservations: number; activityVelocityObservations: number }>;
  evidence: Pick<IndependentRiskEvidence, "distinctRiskSignals" | "signalDays" | "networkContextObservations" | "activityVelocityObservations" | "clusters">;
  enforcement: EnforcementRecommendation;
  automaticBan: false;
  reputationInfluence: EnforcementRecommendation["reputationInfluence"];
  limitations: string[];
}

function parseTimestamp(value: string, field: string): number {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) throw new Error("Invalid " + field);
  return parsed;
}

/**
 * Deterministic, explainable policy router. It consumes only ledger-backed
 * behavioral observations plus explicitly context-only observations. It does
 * not calculate a fraud probability, reputation score, or final sanction.
 */
export function evaluateTrust(
  registry: Pick<EventRegistry, "get">,
  input: TrustEvaluationInput,
): TrustEvaluation {
  if (!input || typeof input !== "object" || typeof input.subjectId !== "string" || !input.subjectId.trim()) {
    throw new Error("A subjectId is required");
  }
  const evaluatedAt = parseTimestamp(input.evaluatedAt, "evaluatedAt");
  if (!Array.isArray(input.behavioralSignals)) throw new Error("behavioralSignals must be an array");
  if (!["not_requested", "pending", "verified", "failed", "unavailable"].includes(input.kycState)) throw new Error("Invalid KYC state");
  const behavioral = input.behavioralSignals.map(signal => {
    if (!signal || typeof signal !== "object") throw new Error("Behavioral signal input must be an object");
    if (signal.subjectId !== input.subjectId) throw new Error("Behavioral signal subject does not match evaluated subject");
    const observation = createLedgerBackedBehavioralObservation(registry, signal);
    if (parseTimestamp(observation.observedAt, "signal observedAt") > evaluatedAt) {
      throw new Error("Behavioral signal occurs after evaluatedAt");
    }
    return observation;
  });
  const context = input.contextSignals ?? [];
  if (!Array.isArray(context)) throw new Error("contextSignals must be an array");
  for (const signal of context) {
    if (!signal || typeof signal.id !== "string" || !signal.id.trim()) throw new Error("Context signal id is required");
    if (parseTimestamp(signal.observedAt, "context observedAt") > evaluatedAt) throw new Error("Context signal occurs after evaluatedAt");
  }
  const observations = [...behavioral, ...context];
  const windowResults = TRUST_EVIDENCE_WINDOWS_DAYS.map(windowDays => {
    const cutoff = evaluatedAt - windowDays * 86_400_000;
    const windowObservations = observations.filter(signal => parseTimestamp(signal.observedAt, "signal observedAt") >= cutoff);
    const result = deriveIndependentRiskEvidence(windowObservations);
    return { windowDays, result };
  });
  const evidence = windowResults.find(row => row.windowDays === 7)!.result;
  const evidenceWindows = windowResults.map(({ windowDays, result }) => ({
    windowDays,
    distinctRiskSignals: result.distinctRiskSignals,
    signalDays: result.signalDays,
    networkContextObservations: result.networkContextObservations,
    activityVelocityObservations: result.activityVelocityObservations,
  }));
  const enforcement = recommendEnforcement({
    ...toModerationEvidenceCounts(evidence),
    activityAccelerationRatio: input.activityAccelerationRatio,
    postKycRiskSignals: 0,
    postKycSignalDays: 0,
    kycState: input.kycState,
    previousKycRequests: input.previousKycRequests,
    previousModerationCases: input.previousModerationCases,
  });
  const state: TrustState = enforcement.action === "enhanced_monitoring" ? "enhanced_monitoring"
    : enforcement.action === "request_kyc" ? "verification_requested"
    : enforcement.action === "manual_review" ? "human_review"
    : "normal";
  return {
    engineVersion: TRUST_ENGINE_VERSION,
    policyVersion: TRUST_POLICY_VERSION,
    subjectId: input.subjectId,
    evaluatedAt: new Date(evaluatedAt).toISOString(),
    state,
    evidenceWindows,
    evidence: {
      distinctRiskSignals: evidence.distinctRiskSignals,
      signalDays: evidence.signalDays,
      networkContextObservations: evidence.networkContextObservations,
      activityVelocityObservations: evidence.activityVelocityObservations,
      clusters: evidence.clusters,
    },
    enforcement,
    automaticBan: false,
    reputationInfluence: enforcement.reputationInfluence,
    limitations: [
      "This v0.1 engine routes evidence to reversible observation, verification or human review; it is not a fraud classifier.",
      "Behavioral evidence must resolve to immutable ledger events for the evaluated subject.",
      "Evidence-domain grouping is deliberately conservative and can merge unrelated observations; domain taxonomy requires empirical calibration.",
      "KYC failure or unavailability, activity acceleration and network context are not independent proof of fraud.",
      "No positive reputation score, permanent penalty, automatic ban or production threshold is implemented.",
    ],
  };
}
