import { describe, expect, it } from "vitest";
import { recommendEnforcement, validateModeratorResolution } from "../packages/simulation-engine/src/moderation-policy.js";

const base = {
  distinctRiskSignals: 0, signalDays: 0, activityAccelerationRatio: 1,
  postKycRiskSignals: 0, postKycSignalDays: 0, networkContextObservations: 0,
  kycState: "not_requested" as const, previousKycRequests: 0, previousModerationCases: 0,
};

describe("graduated verification and moderation policy", () => {
  it("does not escalate a single anomaly", () => {
    expect(recommendEnforcement({ ...base, distinctRiskSignals: 1, signalDays: 1 }).action).toBe("none");
  });
  it("does not escalate a large activity burst without independent behavioral signals", () => {
    const result = recommendEnforcement({ ...base, activityAccelerationRatio: 25.5 });
    expect(result.action).toBe("none");
    expect(result.reputationInfluence).toBe("normal");
    expect(result.reasonCodes).toContain("activity_acceleration_context_only");
  });
  it("does not escalate shared-network context on its own", () => {
    const result = recommendEnforcement({ ...base, networkContextObservations: 20 });
    expect(result.action).toBe("none");
    expect(result.reputationInfluence).toBe("normal");
    expect(result.reasonCodes).toContain("network_context_recorded_not_decisive");
  });
  it("starts enhanced monitoring when multiple independent signals appear in a short window", () => {
    const result = recommendEnforcement({ ...base, distinctRiskSignals: 2, signalDays: 1 });
    expect(result.action).toBe("enhanced_monitoring");
    expect(result.reputationInfluence).toBe("normal");
    expect(result.automaticBan).toBe(false);
  });
  it("requests KYC only after independent signals persist across days", () => {
    const result = recommendEnforcement({ ...base, distinctRiskSignals: 3, signalDays: 2, networkContextObservations: 20 });
    expect(result.action).toBe("request_kyc");
    expect(result.reputationInfluence).toBe("temporarily_capped");
    expect(result.automaticBan).toBe(false);
  });
  it("does not send duplicate KYC requests while verification is pending", () => {
    const result = recommendEnforcement({ ...base, distinctRiskSignals: 3, signalDays: 2, kycState: "pending", previousKycRequests: 1 });
    expect(result.action).toBe("none");
    expect(result.reputationInfluence).toBe("temporarily_capped");
  });
  it("does not ban on KYC failure and sends persistent behavioral anomalies to human review", () => {
    const result = recommendEnforcement({ ...base, distinctRiskSignals: 3, signalDays: 2, kycState: "failed" });
    expect(result.action).toBe("manual_review");
    expect(result.requiresHumanDecision).toBe(true);
    expect(result.reasonCodes).toContain("kyc_not_verified");
    expect(result.automaticBan).toBe(false);
  });
  it("does not escalate KYC failure without persistent independent behavioral signals", () => {
    const result = recommendEnforcement({ ...base, kycState: "failed" });
    expect(result.action).toBe("none");
    expect(result.reputationInfluence).toBe("normal");
  });
  it("treats unavailable KYC as context and only reviews persistent behavior", () => {
    const alone = recommendEnforcement({ ...base, kycState: "unavailable" });
    expect(alone.action).toBe("none");
    const persistent = recommendEnforcement({ ...base, distinctRiskSignals: 3, signalDays: 2, kycState: "unavailable" });
    expect(persistent.action).toBe("manual_review");
    expect(persistent.reasonCodes).toContain("kyc_unavailable_context_only");
    expect(persistent.automaticBan).toBe(false);
  });
  it("refers persistent post-KYC signals to human moderation", () => {
    const result = recommendEnforcement({ ...base, distinctRiskSignals: 4, signalDays: 3, postKycRiskSignals: 2, postKycSignalDays: 2, kycState: "verified" });
    expect(result.action).toBe("manual_review");
    expect(result.requiresHumanDecision).toBe(true);
    expect(result.automaticBan).toBe(false);
  });
  it("rejects fractional counters but accepts fractional acceleration ratios", () => {
    expect(() => recommendEnforcement({ ...base, distinctRiskSignals: 1.5 })).toThrow(/distinctRiskSignals/);
    expect(recommendEnforcement({ ...base, activityAccelerationRatio: 1.25 }).action).toBe("none");
  });
  it("requires a reason and an appeal path for human bans", () => {
    expect(() => validateModeratorResolution({
      caseId: "case-1", moderatorId: "mod-1", decision: "ban", reason: "confirmed coordinated fraud",
      decidedAt: "2026-12-09T10:00:00.000Z", appealAvailable: false,
    })).toThrow(/appeal/);
    expect(validateModeratorResolution({
      caseId: "case-1", moderatorId: "mod-1", decision: "ban", reason: "documented evidence",
      decidedAt: "2026-12-09T10:00:00.000Z", appealAvailable: true,
    }).decision).toBe("ban");
  });
});
