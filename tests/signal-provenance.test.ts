import { describe, expect, it } from "vitest";
import {
  deriveIndependentRiskEvidence,
  deriveCrossAccountCampaignContext,
  runSignalProvenanceStudy,
  toModerationEvidenceCounts,
  type SignalObservation,
} from "../packages/simulation-engine/src/signal-provenance.js";

describe("provenance-aware independent risk evidence", () => {
  it("counts correlated features from one domain as one independent signal", () => {
    const result = runSignalProvenanceStudy("correlated");
    const row = result.cases.find(item => item.id === "correlated-exchange-features")!;
    expect(row.result.distinctRiskSignals).toBe(1);
    expect(row.result.clusters[0]!.signalIds).toHaveLength(3);
  });
  it("merges cross-domain observations that reuse the same source event", () => {
    const result = runSignalProvenanceStudy("shared-event");
    expect(result.cases.find(item => item.id === "cross-domain-shared-event")!.result.distinctRiskSignals).toBe(1);
  });
  it("counts distinct domains only when their evidence sources are independent", () => {
    const result = runSignalProvenanceStudy("independent");
    const row = result.cases.find(item => item.id === "independent-domains")!;
    expect(row.result.distinctRiskSignals).toBe(3);
    expect(row.result.signalDays).toBe(3);
  });
  it("never counts network or velocity context as behavioral risk", () => {
    const result = runSignalProvenanceStudy("context");
    const row = result.cases.find(item => item.id === "context-only")!;
    expect(row.result.distinctRiskSignals).toBe(0);
    expect(row.result.networkContextObservations).toBe(1);
    expect(row.result.activityVelocityObservations).toBe(1);
  });
  it("merges derived features into their upstream evidence cluster", () => {
    const result = runSignalProvenanceStudy("derived");
    expect(result.cases.find(item => item.id === "derived-feature-chain")!.result.distinctRiskSignals).toBe(1);
  });
  it("keeps persistence days separate from independent evidence count", () => {
    const result = runSignalProvenanceStudy("days");
    const row = result.cases.find(item => item.id === "same-domain-over-many-days")!;
    expect(row.result.distinctRiskSignals).toBe(1);
    expect(row.result.signalDays).toBe(3);
  });
  it("rejects missing provenance, duplicate IDs and unknown dependencies", () => {
    expect(() => deriveIndependentRiskEvidence([
      { id: "x", kind: "behavioral", domain: "exchange_behavior", observedAt: "2026-12-01T00:00:00Z", sourceEventIds: [] },
    ])).toThrow(/source event IDs/);
    const duplicate: SignalObservation[] = [
      { id: "x", kind: "network_context", observedAt: "2026-12-01T00:00:00Z" },
      { id: "x", kind: "activity_velocity", observedAt: "2026-12-01T00:00:00Z" },
    ];
    expect(() => deriveIndependentRiskEvidence(duplicate)).toThrow(/Duplicate/);
    expect(() => deriveIndependentRiskEvidence([
      { id: "x", kind: "behavioral", domain: "exchange_behavior", observedAt: "2026-12-01T00:00:00Z", sourceEventIds: ["e1"], derivedFromSignalIds: ["missing"] },
    ])).toThrow(/Unknown signal dependency/);
  });
  it("exposes deduplicated counts for the moderation policy boundary", () => {
    const evidence = deriveIndependentRiskEvidence([
      { id: "volume", kind: "behavioral", domain: "exchange_behavior", observedAt: "2026-12-01T10:00:00Z", sourceEventIds: ["e1"] },
      { id: "hhi", kind: "behavioral", domain: "exchange_behavior", observedAt: "2026-12-02T10:00:00Z", sourceEventIds: ["e2"] },
      { id: "network", kind: "network_context", observedAt: "2026-12-02T10:00:00Z" },
    ]);
    expect(toModerationEvidenceCounts(evidence)).toEqual({ distinctRiskSignals: 1, signalDays: 2, networkContextObservations: 1 });
  });
  it("rejects behavioral signals derived from context-only observations", () => {
    expect(() => deriveIndependentRiskEvidence([
      { id: "network", kind: "network_context", observedAt: "2026-12-01T10:00:00Z" },
      { id: "derived", kind: "behavioral", domain: "account_integrity", observedAt: "2026-12-01T10:00:00Z", sourceEventIds: ["score"], derivedFromSignalIds: ["network"] },
    ])).toThrow(/Context-only signal/);
  });
  it("collapses split event IDs across domains only with trusted correlation provenance", () => {
    const result = runSignalProvenanceStudy("split-events");
    const split = result.cases.find(item => item.id === "split-events-same-verified-campaign")!;
    const separate = result.cases.find(item => item.id === "separate-verified-campaigns")!;
    expect(split.result.distinctRiskSignals).toBe(1);
    expect(split.result.clusters[0]!.domains).toHaveLength(3);
    expect(separate.result.distinctRiskSignals).toBe(2);
  });
  it("rejects empty verified correlation identifiers", () => {
    expect(() => deriveIndependentRiskEvidence([
      { id: "x", kind: "behavioral", domain: "exchange_behavior", observedAt: "2026-12-01T00:00:00Z", sourceEventIds: ["e1"], verifiedCorrelationGroupId: " " },
    ])).toThrow(/Invalid correlation group/);
  });
  it("surfaces verified cross-account campaign context without transferring risk or sanctions", () => {
    const context = deriveCrossAccountCampaignContext([
      { subjectId: "account-a", observations: [{ id: "a-exchange", kind: "behavioral", domain: "exchange_behavior", observedAt: "2026-12-01T10:00:00Z", sourceEventIds: ["a-event"], verifiedCorrelationGroupId: "verified-campaign-9" }] },
      { subjectId: "account-b", observations: [{ id: "b-referral", kind: "behavioral", domain: "referral_integrity", observedAt: "2026-12-02T10:00:00Z", sourceEventIds: ["b-event"], verifiedCorrelationGroupId: "verified-campaign-9" }] },
      { subjectId: "account-c", observations: [{ id: "c-lifecycle", kind: "behavioral", domain: "account_lifecycle", observedAt: "2026-12-03T10:00:00Z", sourceEventIds: ["c-event"], verifiedCorrelationGroupId: "verified-campaign-9" }] },
    ]);
    expect(context).toEqual([{
      correlationGroupId: "verified-campaign-9", subjectIds: ["account-a", "account-b", "account-c"],
      signalIds: ["a-exchange", "b-referral", "c-lifecycle"], riskSignalContribution: 0, automaticEnforcement: false,
    }]);
  });
  it("does not correlate accounts from shared network context alone", () => {
    const context = deriveCrossAccountCampaignContext([
      { subjectId: "account-a", observations: [{ id: "a-network", kind: "network_context", observedAt: "2026-12-01T10:00:00Z" }] },
      { subjectId: "account-b", observations: [{ id: "b-network", kind: "network_context", observedAt: "2026-12-01T10:00:00Z" }] },
    ]);
    expect(context).toEqual([]);
  });
  it("is deterministic and disclaims classifier performance", () => {
    const a = runSignalProvenanceStudy("repeatable");
    expect(a).toEqual(runSignalProvenanceStudy("repeatable"));
    expect(a.cases.every(row => row.passed)).toBe(true);
    expect(a.safeguards.syntheticFixturesAreNotFraudEvidence).toBe(true);
    expect(a.safeguards.noProductionThresholdSelected).toBe(true);
  });
});
