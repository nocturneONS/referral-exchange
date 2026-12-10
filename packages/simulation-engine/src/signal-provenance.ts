export const SIGNAL_PROVENANCE_VERSION = "1.0.0";
export type BehavioralEvidenceDomain =
  | "exchange_behavior"
  | "exchange_integrity"
  | "referral_integrity"
  | "account_lifecycle"
  | "account_integrity";
export type ContextSignalKind = "network_context" | "activity_velocity";
export interface BehavioralSignalObservation {
  id: string;
  kind: "behavioral";
  domain: BehavioralEvidenceDomain;
  observedAt: string;
  sourceEventIds: string[];
  /** Explicit upstream dependencies; observations sharing a dependency are one evidence unit. */
  derivedFromSignalIds?: string[];
  /** Trusted linkage to the same underlying action; never inferred from network proximity alone. */
  verifiedCorrelationGroupId?: string;
}
export interface ContextSignalObservation {
  id: string;
  kind: ContextSignalKind;
  observedAt: string;
  sourceEventIds?: string[];
}
export type SignalObservation = BehavioralSignalObservation | ContextSignalObservation;
export interface IndependentEvidenceCluster {
  clusterId: string;
  signalIds: string[];
  domains: BehavioralEvidenceDomain[];
  sourceEventIds: string[];
  observedDays: string[];
}
export interface IndependentRiskEvidence {
  schemaVersion: typeof SIGNAL_PROVENANCE_VERSION;
  distinctRiskSignals: number;
  signalDays: number;
  networkContextObservations: number;
  activityVelocityObservations: number;
  clusters: IndependentEvidenceCluster[];
  safeguards: {
    sameDomainFeaturesCountOnce: true;
    sharedSourceEventsCountOnce: true;
    declaredDependenciesCountOnce: true;
    verifiedCorrelationGroupsCountOnce: true;
    contextOnlySignalsNeverCountAsRisk: true;
    everyBehavioralSignalHasSourceEvents: true;
  };
}

function timestamp(value: string, id: string): number {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) throw new Error(`Invalid observedAt for signal ${id}`);
  return parsed;
}
function unique(values: string[]): string[] { return [...new Set(values)].sort(); }

import type { EventRegistry } from "./event-registry.js";

export interface LedgerBackedSignalInput {
  id: string;
  subjectId: string;
  eventIds: string[];
  observedAt: string;
  derivedFromSignalIds?: string[];
}

/** Resolve event IDs and evidence domain from the trusted ledger for one subject. */
export function createLedgerBackedBehavioralObservation(
  registry: Pick<EventRegistry, "get">,
  input: LedgerBackedSignalInput,
): BehavioralSignalObservation {
  if (!input || typeof input !== "object" || typeof input.id !== "string" || typeof input.subjectId !== "string" || !input.id.trim() || !input.subjectId.trim()) throw new Error("Signal id and subjectId are required");
  if (!Array.isArray(input.eventIds) || input.eventIds.length === 0 || input.eventIds.some(id => typeof id !== "string" || !id.trim())) throw new Error("At least one valid ledger event ID is required");
  if (input.derivedFromSignalIds !== undefined && (!Array.isArray(input.derivedFromSignalIds) || input.derivedFromSignalIds.some(id => typeof id !== "string" || !id.trim()))) throw new Error("derivedFromSignalIds must be an array of nonblank signal IDs");
  const events = [...new Set(input.eventIds)].map(eventId => {
    const event = registry.get(eventId);
    if (!event) throw new Error("Unknown ledger event: " + eventId);
    if (event.subjectId !== input.subjectId) throw new Error("Ledger event subject does not match evaluated subject");
    return event;
  });
  const domains = [...new Set(events.map(event => event.domain))];
  if (domains.length !== 1) throw new Error("A behavioral observation must use events from one evidence domain");
  timestamp(input.observedAt, input.id);
  return {
    id: input.id, kind: "behavioral", domain: domains[0]!, observedAt: input.observedAt,
    sourceEventIds: events.map(event => event.eventId).sort(),
    ...(input.derivedFromSignalIds ? { derivedFromSignalIds: [...input.derivedFromSignalIds] } : {}),
  };
}

/**
 * Conservatively groups correlated feature observations into evidence units.
 * A behavioral domain contributes at most one unit per evaluation; shared source
 * events and declared derivation dependencies merge units across domains too.
 */
export function deriveIndependentRiskEvidence(observations: SignalObservation[]): IndependentRiskEvidence {
  const byId = new Map<string, SignalObservation>();
  if (!Array.isArray(observations)) throw new Error("Observations must be an array");
  const validDomains: BehavioralEvidenceDomain[] = ["exchange_behavior", "exchange_integrity", "referral_integrity", "account_lifecycle", "account_integrity"];
  for (const observation of observations) {
    if (!observation || typeof observation !== "object" || typeof observation.id !== "string" || !observation.id.trim() || byId.has(observation.id)) throw new Error(`Duplicate or empty signal id: ${observation?.id}`);
    if (typeof observation.observedAt !== "string") throw new Error(`Invalid observedAt for signal ${observation.id}`);
    timestamp(observation.observedAt, observation.id);
    if (observation.kind === "behavioral") {
      if (!validDomains.includes(observation.domain)) throw new Error(`Invalid evidence domain for signal ${observation.id}`);
      if (observation.verifiedCorrelationGroupId !== undefined && (typeof observation.verifiedCorrelationGroupId !== "string" || !observation.verifiedCorrelationGroupId.trim())) throw new Error(`Invalid correlation group for ${observation.id}`);
      if (observation.derivedFromSignalIds !== undefined && (!Array.isArray(observation.derivedFromSignalIds) || observation.derivedFromSignalIds.some(id => typeof id !== "string" || !id.trim()))) throw new Error(`Invalid signal dependencies for ${observation.id}`);
      if (!Array.isArray(observation.sourceEventIds) || observation.sourceEventIds.length === 0 || observation.sourceEventIds.some(id => typeof id !== "string" || !id.trim())) {
        throw new Error(`Behavioral signal ${observation.id} requires source event IDs`);
      }
      if (observation.derivedFromSignalIds?.some(id => id === observation.id)) {
        throw new Error(`Invalid signal dependency for ${observation.id}`);
      }
    } else if (observation.kind === "network_context" || observation.kind === "activity_velocity") {
      if (observation.sourceEventIds !== undefined && (!Array.isArray(observation.sourceEventIds) || observation.sourceEventIds.some(id => typeof id !== "string" || !id.trim()))) throw new Error(`Invalid context source events for ${observation.id}`);
    } else {
      throw new Error(`Unknown signal kind for ${observation.id}`);
    }
    byId.set(observation.id, observation);
  }
  for (const observation of observations) {
    if (observation.kind === "behavioral") {
      for (const dependency of observation.derivedFromSignalIds ?? []) {
        const source = byId.get(dependency);
        if (!source) throw new Error(`Unknown signal dependency ${dependency} for ${observation.id}`);
        if (source.kind !== "behavioral") throw new Error(`Context-only signal ${dependency} cannot be behavioral evidence`);
      }
    }
  }

  const behavioral = observations.filter((row): row is BehavioralSignalObservation => row.kind === "behavioral");
  const parent = behavioral.map((_, index) => index);
  const find = (value: number): number => {
    let current = value;
    while (parent[current] !== current) {
      parent[current] = parent[parent[current]!]!;
      current = parent[current]!;
    }
    return current;
  };
  const union = (a: number, b: number) => {
    const rootA = find(a), rootB = find(b);
    if (rootA !== rootB) parent[rootB] = rootA;
  };
  const firstByDomain = new Map<BehavioralEvidenceDomain, number>();
  const firstByEvent = new Map<string, number>();
  const firstBySignalId = new Map<string, number>();
  const firstByCorrelationGroup = new Map<string, number>();
  behavioral.forEach((row, index) => {
    const sameDomain = firstByDomain.get(row.domain);
    if (sameDomain !== undefined) union(index, sameDomain);
    else firstByDomain.set(row.domain, index);
    for (const eventId of row.sourceEventIds) {
      const first = firstByEvent.get(eventId);
      if (first !== undefined) union(index, first);
      else firstByEvent.set(eventId, index);
    }
    firstBySignalId.set(row.id, index);
    if (row.verifiedCorrelationGroupId !== undefined) {
      const first = firstByCorrelationGroup.get(row.verifiedCorrelationGroupId);
      if (first !== undefined) union(index, first);
      else firstByCorrelationGroup.set(row.verifiedCorrelationGroupId, index);
    }
  });
  behavioral.forEach((row, index) => {
    for (const dependency of row.derivedFromSignalIds ?? []) {
      const sourceIndex = firstBySignalId.get(dependency);
      if (sourceIndex !== undefined) union(index, sourceIndex);
    }
  });

  const grouped = new Map<number, BehavioralSignalObservation[]>();
  behavioral.forEach((row, index) => {
    const root = find(index);
    const rows = grouped.get(root) ?? [];
    rows.push(row);
    grouped.set(root, rows);
  });
  const clusters = [...grouped.values()].map(rows => ({
    clusterId: unique(rows.map(row => row.id))[0]!,
    signalIds: unique(rows.map(row => row.id)),
    domains: unique(rows.map(row => row.domain)) as BehavioralEvidenceDomain[],
    sourceEventIds: unique(rows.flatMap(row => row.sourceEventIds)),
    observedDays: unique(rows.map(row => new Date(Date.parse(row.observedAt)).toISOString().slice(0, 10))),
  })).sort((a, b) => a.clusterId.localeCompare(b.clusterId));
  const allRiskDays = unique(behavioral.map(row => new Date(Date.parse(row.observedAt)).toISOString().slice(0, 10)));
  return {
    schemaVersion: SIGNAL_PROVENANCE_VERSION,
    distinctRiskSignals: clusters.length,
    signalDays: allRiskDays.length,
    networkContextObservations: observations.filter(row => row.kind === "network_context").length,
    activityVelocityObservations: observations.filter(row => row.kind === "activity_velocity").length,
    clusters,
    safeguards: {
      sameDomainFeaturesCountOnce: true,
      sharedSourceEventsCountOnce: true,
      declaredDependenciesCountOnce: true,
      verifiedCorrelationGroupsCountOnce: true,
      contextOnlySignalsNeverCountAsRisk: true,
      everyBehavioralSignalHasSourceEvents: true,
    },
  };
}

export function toModerationEvidenceCounts(evidence: IndependentRiskEvidence): Pick<IndependentRiskEvidence, "distinctRiskSignals" | "signalDays" | "networkContextObservations"> {
  return {
    distinctRiskSignals: evidence.distinctRiskSignals,
    signalDays: evidence.signalDays,
    networkContextObservations: evidence.networkContextObservations,
  };
}


export interface SubjectEvidenceCase {
  subjectId: string;
  observations: SignalObservation[];
}
export interface CrossAccountCampaignContext {
  correlationGroupId: string;
  subjectIds: string[];
  signalIds: string[];
  riskSignalContribution: 0;
  automaticEnforcement: false;
}
/**
 * Reports cross-subject campaign context for human investigation only.
 * It never adds risk signals to individual subjects and never transfers liability.
 */
export function deriveCrossAccountCampaignContext(cases: SubjectEvidenceCase[]): CrossAccountCampaignContext[] {
  const subjects = new Map<string, Set<string>>();
  const signals = new Map<string, Set<string>>();
  for (const item of cases) {
    if (!item.subjectId.trim()) throw new Error("subjectId is required");
    for (const observation of item.observations) {
      if (observation.kind !== "behavioral" || !observation.verifiedCorrelationGroupId) continue;
      const group = observation.verifiedCorrelationGroupId;
      if (!group.trim()) throw new Error(`Invalid correlation group for ${observation.id}`);
      const groupSubjects = subjects.get(group) ?? new Set<string>();
      groupSubjects.add(item.subjectId);
      subjects.set(group, groupSubjects);
      const groupSignals = signals.get(group) ?? new Set<string>();
      groupSignals.add(observation.id);
      signals.set(group, groupSignals);
    }
  }
  return [...subjects.entries()]
    .filter(([, subjectIds]) => subjectIds.size > 1)
    .map(([correlationGroupId, subjectIds]) => ({
      correlationGroupId,
      subjectIds: [...subjectIds].sort(),
      signalIds: [...(signals.get(correlationGroupId) ?? [])].sort(),
      riskSignalContribution: 0 as const,
      automaticEnforcement: false as const,
    }))
    .sort((a, b) => a.correlationGroupId.localeCompare(b.correlationGroupId));
}

export interface SignalProvenanceStudy {
  schemaVersion: typeof SIGNAL_PROVENANCE_VERSION;
  reportType: "signal_provenance_independence_study";
  runId: string;
  cases: Array<{ id: string; expectedIndependentSignals: number; result: IndependentRiskEvidence; passed: boolean }>;
  safeguards: IndependentRiskEvidence["safeguards"] & {
    syntheticFixturesAreNotFraudEvidence: true;
    noProductionThresholdSelected: true;
  };
  limitations: string[];
}
export function runSignalProvenanceStudy(runId: string): SignalProvenanceStudy {
  if (!runId.trim()) throw new Error("A runId is required");
  const cases: Array<{ id: string; expectedIndependentSignals: number; observations: SignalObservation[] }> = [
    { id: "correlated-exchange-features", expectedIndependentSignals: 1, observations: [
      { id: "volume", kind: "behavioral", domain: "exchange_behavior", observedAt: "2026-12-01T10:00:00Z", sourceEventIds: ["ex-1", "ex-2"] },
      { id: "counterparty-hhi", kind: "behavioral", domain: "exchange_behavior", observedAt: "2026-12-01T10:00:00Z", sourceEventIds: ["ex-1", "ex-2"] },
      { id: "reciprocity", kind: "behavioral", domain: "exchange_behavior", observedAt: "2026-12-01T10:00:00Z", sourceEventIds: ["ex-1", "ex-2"] },
    ] },
    { id: "cross-domain-shared-event", expectedIndependentSignals: 1, observations: [
      { id: "exchange-pattern", kind: "behavioral", domain: "exchange_behavior", observedAt: "2026-12-01T10:00:00Z", sourceEventIds: ["ex-9"] },
      { id: "referral-pattern", kind: "behavioral", domain: "referral_integrity", observedAt: "2026-12-01T10:05:00Z", sourceEventIds: ["ex-9", "ref-2"] },
    ] },
    { id: "independent-domains", expectedIndependentSignals: 3, observations: [
      { id: "exchange", kind: "behavioral", domain: "exchange_integrity", observedAt: "2026-12-01T10:00:00Z", sourceEventIds: ["ex-10"] },
      { id: "referral", kind: "behavioral", domain: "referral_integrity", observedAt: "2026-12-02T10:00:00Z", sourceEventIds: ["ref-10"] },
      { id: "lifecycle", kind: "behavioral", domain: "account_lifecycle", observedAt: "2026-12-03T10:00:00Z", sourceEventIds: ["account-batch-3"] },
    ] },
    { id: "context-only", expectedIndependentSignals: 0, observations: [
      { id: "shared-network", kind: "network_context", observedAt: "2026-12-01T10:00:00Z" },
      { id: "velocity", kind: "activity_velocity", observedAt: "2026-12-01T10:00:00Z" },
    ] },
    { id: "derived-feature-chain", expectedIndependentSignals: 1, observations: [
      { id: "base-exchange", kind: "behavioral", domain: "exchange_integrity", observedAt: "2026-12-01T10:00:00Z", sourceEventIds: ["ex-20"] },
      { id: "derived-risk-score", kind: "behavioral", domain: "account_integrity", observedAt: "2026-12-02T10:00:00Z", sourceEventIds: ["score-1"], derivedFromSignalIds: ["base-exchange"] },
    ] },
    { id: "same-domain-over-many-days", expectedIndependentSignals: 1, observations: [
      { id: "volume-day-1", kind: "behavioral", domain: "exchange_behavior", observedAt: "2026-12-01T10:00:00Z", sourceEventIds: ["ex-31"] },
      { id: "volume-day-2", kind: "behavioral", domain: "exchange_behavior", observedAt: "2026-12-02T10:00:00Z", sourceEventIds: ["ex-32"] },
      { id: "volume-day-3", kind: "behavioral", domain: "exchange_behavior", observedAt: "2026-12-03T10:00:00Z", sourceEventIds: ["ex-33"] },
    ] },
    { id: "split-events-same-verified-campaign", expectedIndependentSignals: 1, observations: [
      { id: "split-exchange-activity", kind: "behavioral", domain: "exchange_behavior", observedAt: "2026-12-01T10:00:00Z", sourceEventIds: ["split-ex-1"], verifiedCorrelationGroupId: "campaign-verified-7" },
      { id: "split-referral-activity", kind: "behavioral", domain: "referral_integrity", observedAt: "2026-12-02T10:00:00Z", sourceEventIds: ["split-ref-1"], verifiedCorrelationGroupId: "campaign-verified-7" },
      { id: "split-lifecycle-activity", kind: "behavioral", domain: "account_lifecycle", observedAt: "2026-12-03T10:00:00Z", sourceEventIds: ["split-account-1"], verifiedCorrelationGroupId: "campaign-verified-7" },
    ] },
    { id: "separate-verified-campaigns", expectedIndependentSignals: 2, observations: [
      { id: "campaign-a", kind: "behavioral", domain: "exchange_integrity", observedAt: "2026-12-01T10:00:00Z", sourceEventIds: ["campaign-a-event"], verifiedCorrelationGroupId: "campaign-a" },
      { id: "campaign-b", kind: "behavioral", domain: "referral_integrity", observedAt: "2026-12-02T10:00:00Z", sourceEventIds: ["campaign-b-event"], verifiedCorrelationGroupId: "campaign-b" },
    ] },
  ];
  const evaluated = cases.map(row => {
    const result = deriveIndependentRiskEvidence(row.observations);
    return { id: row.id, expectedIndependentSignals: row.expectedIndependentSignals, result, passed: result.distinctRiskSignals === row.expectedIndependentSignals };
  });
  const safeguards = deriveIndependentRiskEvidence([]).safeguards;
  return {
    schemaVersion: SIGNAL_PROVENANCE_VERSION, reportType: "signal_provenance_independence_study",
    runId, cases: evaluated,
    safeguards: { ...safeguards, syntheticFixturesAreNotFraudEvidence: true, noProductionThresholdSelected: true },
    limitations: [
      "Domain grouping is intentionally conservative: features in one domain count as one evidence unit, even when sourced from different events.",
      "Shared source events, declared derivation links and trusted correlation groups merge evidence across domains to prevent double counting.",
      "Verified correlation groups must refer to attributable underlying actions, not shared IP, device, household, geography or other proximity alone.",
      "Aggregation is scoped to one evaluated subject/case; correlation must never transfer guilt or penalties automatically to linked accounts.",
      "Signal domains and source-event provenance must be assigned by trusted server-side ingestion; client-supplied labels are not authoritative.",
      "This deterministic synthetic study validates provenance bookkeeping, not fraud-detection accuracy or real-world false-positive rates.",
      "The output is not a fraud verdict, KYC trigger, reputation penalty or production threshold.",
    ],
  };
}
