import { describe, expect, it } from "vitest";
import { EventRegistry } from "../packages/simulation-engine/src/event-registry.js";
import { evaluateTrust } from "../packages/simulation-engine/src/trust-engine.js";

function fixture() {
  let next = 0;
  const registry = new EventRegistry({ idFactory: () => "event-" + (++next), clock: () => "2026-12-10T00:00:00Z" });
  const add = (eventType: string, sourceRecordId: string, occurredAt: string) => registry.ingest({
    subjectId: "account-a", eventType, eventVersion: 1, occurredAt, source: "provider",
    sourceRecordId, idempotencyKey: "delivery-" + sourceRecordId, payloadDigest: "sha256:" + sourceRecordId,
  }).event;
  const exchange1 = add("exchange.created", "exchange-1", "2026-12-01T10:00:00Z");
  const exchange2 = add("exchange.created", "exchange-2", "2026-12-02T10:00:00Z");
  const referral = add("referral.attributed", "referral-1", "2026-12-02T10:00:00Z");
  return { registry, exchange1, exchange2, referral };
}
const signal = (id: string, eventId: string, observedAt: string) => ({
  id, subjectId: "account-a", eventIds: [eventId], observedAt,
});

describe("Trust Engine v0.1", () => {
  it("routes repeated independent ledger-backed evidence to verification without banning", () => {
    const { registry, exchange1, referral } = fixture();
    const result = evaluateTrust(registry, {
      subjectId: "account-a", evaluatedAt: "2026-12-03T00:00:00Z",
      behavioralSignals: [
        signal("exchange-pattern", exchange1.eventId, "2026-12-01T12:00:00Z"),
        signal("referral-pattern", referral.eventId, "2026-12-02T12:00:00Z"),
      ],
      kycState: "not_requested", activityAccelerationRatio: 1, previousKycRequests: 0, previousModerationCases: 0,
    });
    expect(result.state).toBe("verification_requested");
    expect(result.evidence.distinctRiskSignals).toBe(2);
    expect(result.evidence.signalDays).toBe(2);
    expect(result.evidenceWindows).toEqual([
      { windowDays: 1, distinctRiskSignals: 1, signalDays: 1, networkContextObservations: 0, activityVelocityObservations: 0 },
      { windowDays: 3, distinctRiskSignals: 2, signalDays: 2, networkContextObservations: 0, activityVelocityObservations: 0 },
      { windowDays: 7, distinctRiskSignals: 2, signalDays: 2, networkContextObservations: 0, activityVelocityObservations: 0 },
    ]);
    expect(result.automaticBan).toBe(false);
    expect(result.enforcement.automaticBan).toBe(false);
  });

  it("merges multiple metrics derived from the same evidence domain", () => {
    const { registry, exchange1, exchange2 } = fixture();
    const result = evaluateTrust(registry, {
      subjectId: "account-a", evaluatedAt: "2026-12-03T00:00:00Z",
      behavioralSignals: [
        signal("volume", exchange1.eventId, "2026-12-01T12:00:00Z"),
        signal("concentration", exchange2.eventId, "2026-12-02T12:00:00Z"),
      ],
      kycState: "not_requested", activityAccelerationRatio: 1, previousKycRequests: 0, previousModerationCases: 0,
    });
    expect(result.evidence.distinctRiskSignals).toBe(1);
    expect(result.state).toBe("normal");
  });

  it("does not let stale evidence outside the 7-day window trigger escalation", () => {
    const { registry, exchange1, referral } = fixture();
    const result = evaluateTrust(registry, {
      subjectId: "account-a", evaluatedAt: "2026-12-20T00:00:00Z",
      behavioralSignals: [
        signal("old-exchange", exchange1.eventId, "2026-12-01T12:00:00Z"),
        signal("old-referral", referral.eventId, "2026-12-02T12:00:00Z"),
      ],
      kycState: "not_requested", activityAccelerationRatio: 1, previousKycRequests: 0, previousModerationCases: 0,
    });
    expect(result.state).toBe("normal");
    expect(result.evidence.distinctRiskSignals).toBe(0);
    expect(result.evidenceWindows.map(row => row.distinctRiskSignals)).toEqual([0, 0, 0]);
  });

  it("does not escalate for acceleration or network context alone", () => {
    const { registry } = fixture();
    const result = evaluateTrust(registry, {
      subjectId: "account-a", evaluatedAt: "2026-12-03T00:00:00Z", behavioralSignals: [],
      contextSignals: [
        { id: "network", kind: "network_context", observedAt: "2026-12-01T12:00:00Z" },
        { id: "velocity", kind: "activity_velocity", observedAt: "2026-12-01T12:00:00Z" },
      ],
      kycState: "not_requested", activityAccelerationRatio: 99, previousKycRequests: 0, previousModerationCases: 0,
    });
    expect(result.state).toBe("normal");
    expect(result.evidence.distinctRiskSignals).toBe(0);
    expect(result.evidence.networkContextObservations).toBe(1);
    expect(result.evidence.activityVelocityObservations).toBe(1);
  });

  it("does not treat failed KYC alone as fraud", () => {
    const { registry } = fixture();
    const result = evaluateTrust(registry, {
      subjectId: "account-a", evaluatedAt: "2026-12-03T00:00:00Z", behavioralSignals: [],
      kycState: "failed", activityAccelerationRatio: 1, previousKycRequests: 1, previousModerationCases: 0,
    });
    expect(result.state).toBe("normal");
    expect(result.reputationInfluence).toBe("normal");
  });

  it("routes repeated signals after failed KYC to human review, never automatic ban", () => {
    const { registry, exchange1, referral } = fixture();
    const result = evaluateTrust(registry, {
      subjectId: "account-a", evaluatedAt: "2026-12-03T00:00:00Z",
      behavioralSignals: [
        signal("exchange-pattern", exchange1.eventId, "2026-12-01T12:00:00Z"),
        signal("referral-pattern", referral.eventId, "2026-12-02T12:00:00Z"),
      ],
      kycState: "failed", activityAccelerationRatio: 1, previousKycRequests: 1, previousModerationCases: 0,
    });
    expect(result.state).toBe("human_review");
    expect(result.enforcement.requiresHumanDecision).toBe(true);
    expect(result.automaticBan).toBe(false);
  });

  it("rejects malformed behavioral signal objects and unknown KYC states", () => {
    const { registry } = fixture();
    expect(() => evaluateTrust(registry, {
      subjectId: "account-a", evaluatedAt: "2026-12-03T00:00:00Z",
      behavioralSignals: [null as never], kycState: "not_requested", activityAccelerationRatio: 1,
      previousKycRequests: 0, previousModerationCases: 0,
    })).toThrow(/must be an object/);
    expect(() => evaluateTrust(registry, {
      subjectId: "account-a", evaluatedAt: "2026-12-03T00:00:00Z",
      behavioralSignals: [], kycState: "approved" as never, activityAccelerationRatio: 1,
      previousKycRequests: 0, previousModerationCases: 0,
    })).toThrow(/Invalid KYC state/);
  });

  it("rejects cross-subject and future-dated evidence", () => {
    const { registry, exchange1 } = fixture();
    expect(() => evaluateTrust(registry, {
      subjectId: "account-a", evaluatedAt: "2026-12-03T00:00:00Z",
      behavioralSignals: [{ ...signal("wrong-subject", exchange1.eventId, "2026-12-01T12:00:00Z"), subjectId: "account-b" }],
      kycState: "not_requested", activityAccelerationRatio: 1, previousKycRequests: 0, previousModerationCases: 0,
    })).toThrow(/does not match evaluated subject/);
    expect(() => evaluateTrust(registry, {
      subjectId: "account-a", evaluatedAt: "2026-12-01T00:00:00Z",
      behavioralSignals: [signal("future", exchange1.eventId, "2026-12-02T12:00:00Z")],
      kycState: "not_requested", activityAccelerationRatio: 1, previousKycRequests: 0, previousModerationCases: 0,
    })).toThrow(/after evaluatedAt/);
  });
});
