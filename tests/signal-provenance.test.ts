import { describe, expect, it } from "vitest";
import {
  deriveIndependentRiskEvidence,
  createLedgerBackedBehavioralObservation,
  deriveCrossAccountCampaignContext,
  runSignalProvenanceStudy,
  toModerationEvidenceCounts,
  type SignalObservation,
} from "../packages/simulation-engine/src/signal-provenance.js";
import { EventRegistry } from "../packages/simulation-engine/src/event-registry.js";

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
  it("rejects malformed runtime provenance and unknown evidence domains", () => {
    expect(() => deriveIndependentRiskEvidence([
      { id: "bad-events", kind: "behavioral", domain: "exchange_behavior", observedAt: "2026-12-01T00:00:00Z", sourceEventIds: undefined as unknown as string[] },
    ])).toThrow(/source event IDs/);
    expect(() => deriveIndependentRiskEvidence([
      { id: "bad-domain", kind: "behavioral", domain: "invented-domain" as never, observedAt: "2026-12-01T00:00:00Z", sourceEventIds: ["event-1"] },
    ])).toThrow(/Invalid evidence domain/);
    expect(() => deriveIndependentRiskEvidence([
      { id: "bad-kind", kind: "client_claim" as never, observedAt: "2026-12-01T00:00:00Z" } as never,
    ])).toThrow(/Unknown signal kind/);
    expect(() => deriveIndependentRiskEvidence([
      { id: "bad-deps", kind: "behavioral", domain: "exchange_behavior", observedAt: "2026-12-01T00:00:00Z", sourceEventIds: ["event-1"], derivedFromSignalIds: "forged" as unknown as string[] },
    ])).toThrow(/Invalid signal dependencies/);
  });
  it("rejects malformed ledger-backed signal input", () => {
    const registry = new EventRegistry();
    expect(() => createLedgerBackedBehavioralObservation(registry, {
      id: "bad", subjectId: "account-a", eventIds: "not-an-array" as unknown as string[], observedAt: "2026-12-01T00:00:00Z",
    })).toThrow(/valid ledger event ID/);
    expect(() => createLedgerBackedBehavioralObservation(registry, {
      id: "bad", subjectId: "account-a", eventIds: ["event-1"], observedAt: "2026-12-01T00:00:00Z", derivedFromSignalIds: "not-an-array" as unknown as string[],
    })).toThrow(/derivedFromSignalIds/);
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

  it("builds provenance from existing ledger events and derives their evidence domain", () => {
    let nextId = 0;
    const registry = new EventRegistry({ idFactory: () => "ledger-" + (++nextId), clock: () => "2026-12-02T00:00:00Z" });
    const event = registry.ingest({ subjectId: "account-a", eventType: "exchange.created", eventVersion: 1, occurredAt: "2026-12-01T10:00:00Z", source: "provider", sourceRecordId: "provider-1", idempotencyKey: "delivery-1", payloadDigest: "sha256:one" }).event;
    const observation = createLedgerBackedBehavioralObservation(registry, { id: "feature-volume", subjectId: "account-a", eventIds: [event.eventId], observedAt: "2026-12-01T11:00:00Z" });
    expect(observation).toMatchObject({ kind: "behavioral", domain: "exchange_behavior", sourceEventIds: [event.eventId] });
    expect(deriveIndependentRiskEvidence([observation]).distinctRiskSignals).toBe(1);
  });

  it("rejects unknown events, cross-account events and mixed evidence domains", () => {
    let nextId = 0;
    const registry = new EventRegistry({ idFactory: () => "ledger-" + (++nextId), clock: () => "2026-12-02T00:00:00Z" });
    const exchange = registry.ingest({ subjectId: "account-a", eventType: "exchange.created", eventVersion: 1, occurredAt: "2026-12-01T10:00:00Z", source: "provider", sourceRecordId: "provider-1", idempotencyKey: "delivery-1", payloadDigest: "sha256:one" }).event;
    const referral = registry.ingest({ subjectId: "account-a", eventType: "referral.attributed", eventVersion: 1, occurredAt: "2026-12-01T10:05:00Z", source: "provider", sourceRecordId: "provider-2", idempotencyKey: "delivery-2", payloadDigest: "sha256:two" }).event;
    expect(() => createLedgerBackedBehavioralObservation(registry, { id: "missing", subjectId: "account-a", eventIds: ["not-in-ledger"], observedAt: "2026-12-01T11:00:00Z" })).toThrow(/Unknown ledger event/);
    expect(() => createLedgerBackedBehavioralObservation(registry, { id: "cross-account", subjectId: "account-b", eventIds: [exchange.eventId], observedAt: "2026-12-01T11:00:00Z" })).toThrow(/does not match/);
    expect(() => createLedgerBackedBehavioralObservation(registry, { id: "mixed-domains", subjectId: "account-a", eventIds: [exchange.eventId, referral.eventId], observedAt: "2026-12-01T11:00:00Z" })).toThrow(/one evidence domain/);
  });

  it("does not copy caller-supplied trusted correlation metadata into ledger-backed signals", () => {
    let nextId = 0;
    const registry = new EventRegistry({ idFactory: () => "ledger-" + (++nextId), clock: () => "2026-12-02T00:00:00Z" });
    const event = registry.ingest({ subjectId: "account-a", eventType: "exchange.created", eventVersion: 1, occurredAt: "2026-12-01T10:00:00Z", source: "provider", sourceRecordId: "provider-1", idempotencyKey: "delivery-1", payloadDigest: "sha256:one" }).event;
    const forged = { id: "feature", subjectId: "account-a", eventIds: [event.eventId], observedAt: "2026-12-01T11:00:00Z", verifiedCorrelationGroupId: "fake" };
    const observation = createLedgerBackedBehavioralObservation(registry, forged);
    expect((observation as typeof observation & { verifiedCorrelationGroupId?: string }).verifiedCorrelationGroupId).toBeUndefined();
  });
});
