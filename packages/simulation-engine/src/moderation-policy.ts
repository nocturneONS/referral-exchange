export type KycState = "not_requested" | "pending" | "verified" | "failed";
export type EnforcementAction = "none" | "enhanced_monitoring" | "request_kyc" | "manual_review";
export type ReputationInfluence = "normal" | "temporarily_capped";

export interface ModerationSignals {
  /** Distinct, independently meaningful behavioral signals. Shared-network context alone must not increment this. */
  distinctRiskSignals: number;
  signalDays: number;
  postKycRiskSignals: number;
  postKycSignalDays: number;
  /** Informational only: shared counterparties, small components or repeated community contacts. Never triggers escalation alone. */
  networkContextObservations: number;
  kycState: KycState;
  previousKycRequests: number;
  previousModerationCases: number;
}
export interface EnforcementRecommendation {
  action: EnforcementAction;
  reputationInfluence: ReputationInfluence;
  reasonCodes: string[];
  automaticBan: false;
  requiresHumanDecision: boolean;
}

/** Anomaly analysis may request verification or human review, but cannot ban an account. */
export function recommendEnforcement(signals: ModerationSignals): EnforcementRecommendation {
  for (const [key, value] of Object.entries(signals)) {
    if (key !== "kycState" && (!Number.isInteger(value) || (value as number) < 0)) {
      throw new Error(`Invalid moderation signal: ${key}`);
    }
  }
  const repeated = signals.distinctRiskSignals >= 2 && signals.signalDays >= 2;
  const persistentAfterKyc = signals.postKycRiskSignals >= 2 && signals.postKycSignalDays >= 2;
  const reasonCodes: string[] = [];
  if (signals.distinctRiskSignals > 0) reasonCodes.push("risk_signals_observed");
  if (signals.networkContextObservations > 0) reasonCodes.push("network_context_recorded_not_decisive");
  if (repeated) reasonCodes.push("signals_repeated_across_days");
  if (signals.kycState === "failed") reasonCodes.push("kyc_not_verified");
  if (persistentAfterKyc) reasonCodes.push("signals_persist_after_kyc");

  if (persistentAfterKyc || (signals.previousModerationCases > 0 && repeated) ||
      (signals.kycState === "failed" && repeated)) {
    return {
      action: "manual_review", reputationInfluence: "temporarily_capped",
      reasonCodes: [...reasonCodes, "human_review_required"], automaticBan: false, requiresHumanDecision: true,
    };
  }
  if (signals.distinctRiskSignals >= 2 && signals.signalDays < 2) {
    return { action: "enhanced_monitoring", reputationInfluence: "normal", reasonCodes: [...reasonCodes, "multiple_independent_signals_need_longitudinal_observation"], automaticBan: false, requiresHumanDecision: false };
  }
  if (repeated && signals.kycState === "pending") {
    return { action: "none", reputationInfluence: "temporarily_capped", reasonCodes: [...reasonCodes, "kyc_verification_pending"], automaticBan: false, requiresHumanDecision: false };
  }
  if (repeated && signals.kycState === "failed") {
    return { action: "manual_review", reputationInfluence: "temporarily_capped", reasonCodes: [...reasonCodes, "verification_not_completed_review_behavioral_evidence"], automaticBan: false, requiresHumanDecision: true };
  }
  if (repeated && signals.kycState !== "verified") {
    return { action: "request_kyc", reputationInfluence: "temporarily_capped", reasonCodes, automaticBan: false, requiresHumanDecision: false };
  }
  return { action: "none", reputationInfluence: "normal", reasonCodes, automaticBan: false, requiresHumanDecision: false };
}

export type ModeratorDecision = "clear" | "monitor" | "restrict_temporarily" | "ban";
export interface ModerationCaseResolution {
  caseId: string;
  moderatorId: string;
  decision: ModeratorDecision;
  reason: string;
  decidedAt: string;
  appealAvailable: boolean;
}
export function validateModeratorResolution(resolution: ModerationCaseResolution): ModerationCaseResolution {
  if (!resolution.caseId.trim() || !resolution.moderatorId.trim() || !resolution.reason.trim()) {
    throw new Error("A moderation decision requires case ID, moderator ID and a written reason");
  }
  if (!Number.isFinite(Date.parse(resolution.decidedAt))) throw new Error("Invalid moderation decision timestamp");
  if (resolution.decision === "ban" && !resolution.appealAvailable) {
    throw new Error("A ban decision must provide an appeal path");
  }
  return { ...resolution };
}
