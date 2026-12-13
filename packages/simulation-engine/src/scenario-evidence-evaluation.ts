import type { SyntheticExchange } from "../../domain/src/types.js";
import { generateAttackScenario, type AttackScenarioConfig, type AttackScenarioOracle, type AttackScenarioType } from "../../attack-library/src/index.js";
import { generatePopulation } from "./population.js";
import { SeededRandom } from "./prng.js";
import { deriveReputationEvidenceProfile, type TrustedExchangeEvidence } from "./reputation-evidence.js";
import { deriveReliabilityEvidenceProfile, type ReliabilityEvidenceRecord } from "./reliability-evidence.js";
import {
  buildSl4EvaluationReportFromEvidenceProfiles,
  buildSl4ObservableProfiles,
  type AnalystOracleEntry,
  type Sl4EvaluationReport,
  type ObservableTrustProfile,
} from "./sl4-trust-evaluation.js";

export interface ScenarioEvidenceEvaluationConfig {
  runId: string;
  seed: number;
  asOf: string;
  totalUsers: number;
  foundingUsers: number;
  exchangeCount: number;
  scenario: AttackScenarioType;
}

export interface ScenarioEvidenceEvaluationResult {
  runId: string;
  scenario: AttackScenarioType;
  asOf: string;
  accountCount: number;
  exchangeCount: number;
  attackExchangeCount: number;
  controlExchangeCount: number;
  evidenceRecordCount: number;
  population: ReturnType<typeof generatePopulation>;
  exchanges: SyntheticExchange[];
  reputationProfiles: ReturnType<typeof deriveReputationEvidenceProfile>[];
  reliabilityProfiles: ReturnType<typeof deriveReliabilityEvidenceProfile>[];
  observableProfiles: ObservableTrustProfile[];
  analystOracle: AnalystOracleEntry[];
  attackOracle: AttackScenarioOracle & { attackExchangeIds: string[]; controlExchangeIds: string[] };
  report: Sl4EvaluationReport;
}

function validateConfig(config: ScenarioEvidenceEvaluationConfig): void {
  if (!config || typeof config.runId !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(config.runId)) {
    throw new Error("runId must be a safe 1-80 character identifier");
  }
  if (!Number.isInteger(config.seed) || config.seed < 0 || config.seed > 0xffffffff) throw new RangeError("seed must be an unsigned 32-bit integer");
  if (!Number.isFinite(Date.parse(config.asOf))) throw new Error("asOf must be a valid timestamp");
  if (!Number.isInteger(config.totalUsers) || config.totalUsers < 3 || config.totalUsers > 1000) throw new RangeError("totalUsers must be between 3 and 1000");
  if (!Number.isInteger(config.foundingUsers) || config.foundingUsers < 1 || config.foundingUsers >= config.totalUsers) throw new RangeError("foundingUsers must be at least 1 and less than totalUsers");
  if (!Number.isInteger(config.exchangeCount) || config.exchangeCount < 1 || config.exchangeCount > 5000) throw new RangeError("exchangeCount must be between 1 and 5000");
}

function generateMatchedOrganicControls(
  accounts: ReturnType<typeof generatePopulation>["accounts"],
  excludedAccountIds: Set<string>,
  count: number,
  runId: string,
  seed: number,
  asOf: string,
): SyntheticExchange[] {
  const eligible = accounts.filter(account => !excludedAccountIds.has(account.id));
  if (eligible.length < 2) throw new Error("Matched organic controls require at least two non-coordinated accounts");
  const rng = new SeededRandom(seed ^ 0x6d2b79f5);
  const now = Date.parse(asOf);
  const controls: SyntheticExchange[] = [];
  for (let i = 0; i < count; i++) {
    const aIndex = rng.int(0, eligible.length - 1);
    let bIndex = rng.int(0, eligible.length - 2);
    if (bIndex >= aIndex) bIndex++;
    const draw = rng.next();
    const status = draw < 0.84 ? "completed" : draw < 0.91 ? "disputed" : draw < 0.98 ? "accepted" : "proposed";
    const ageDays = rng.int(0, 89);
    controls.push({
      id: `ex_${runId}_control_${String(i + 1).padStart(5, "0")}`,
      participantA: eligible[aIndex]!.id,
      participantB: eligible[bIndex]!.id,
      initiatorId: rng.bool(0.5) ? eligible[aIndex]!.id : eligible[bIndex]!.id,
      createdAt: new Date(now - ageDays * 86_400_000 - rng.int(0, 86_399_999)).toISOString(),
      status,
      outcome: (status === "completed" ? "success" : status === "disputed" ? "failure" : "pending") as SyntheticExchange["outcome"],
    });
  }
  return controls;
}

function makeEvidence(
  exchanges: SyntheticExchange[],
  subjectIds: string[],
  asOf: string,
  seed: number,
): { reputation: Map<string, TrustedExchangeEvidence[]>; reliability: Map<string, ReliabilityEvidenceRecord[]>; count: number } {
  const reputation = new Map(subjectIds.map(id => [id, [] as TrustedExchangeEvidence[]]));
  const reliability = new Map(subjectIds.map(id => [id, [] as ReliabilityEvidenceRecord[]]));
  const now = Date.parse(asOf);
  const rng = new SeededRandom(seed ^ 0x5f3759df);
  let count = 0;

  for (const exchange of exchanges) {
    // Proposed and accepted exchanges are intentionally excluded: neither is completed evidence.
    if (exchange.status !== "completed" && exchange.status !== "disputed") continue;
    const started = Date.parse(exchange.createdAt);
    if (!Number.isFinite(started) || started > now) throw new Error("Scenario exchange is outside the evaluation window");
    const isCompleted = exchange.status === "completed";
    const completedAt = isCompleted
      ? new Date(Math.min(now, started + 60 * 60 * 1000)).toISOString()
      : null;
    const occurredAt = completedAt ?? exchange.createdAt;
    const recordedAt = new Date(Math.min(now, Date.parse(occurredAt) + 5 * 60 * 1000)).toISOString();
    // Simulated evidence is mutual confirmation only. This harness does not impersonate a provider.
    const verification = "mutual_confirmation" as const;
    const sourceCompleteness = rng.bool(0.96) ? "complete" as const : "partial" as const;
    const confirmationConsistency = isCompleted
      ? (rng.bool(0.985) ? "consistent" as const : "conflicting" as const)
      : "incomplete" as const;
    for (const [subjectId, counterpartyId] of [
      [exchange.participantA, exchange.participantB],
      [exchange.participantB, exchange.participantA],
    ]) {
      const repRows = reputation.get(subjectId);
      const relRows = reliability.get(subjectId);
      if (!repRows || !relRows) throw new Error("Exchange references an account outside this run");
      repRows.push({
        exchangeId: exchange.id, subjectId, counterpartyId, startedAt: exchange.createdAt,
        completedAt, verification, status: isCompleted ? "completed" : "disputed",
        disputeResolution: isCompleted ? null : "unresolved",
      });
      relRows.push({
        exchangeId: exchange.id, subjectId, verification, sourceCompleteness, confirmationConsistency,
        status: isCompleted ? "completed" : "disputed", disputeResolution: isCompleted ? null : "unresolved",
        occurredAt, recordedAt, correctionCount: 0,
      });
      count++;
    }
  }
  return { reputation, reliability, count };
}

/**
 * Executes one fully local synthetic scenario and derives the same evidence
 * profiles consumed by SL4. Analyst ground truth is joined only after derivation.
 * No database, auth, network, provider callback or Marketplace adapter is used.
 */
export function runScenarioEvidenceEvaluation(config: ScenarioEvidenceEvaluationConfig): ScenarioEvidenceEvaluationResult {
  validateConfig(config);
  const population = generatePopulation({
    seed: config.seed, totalUsers: config.totalUsers, foundingUsers: config.foundingUsers, asOf: config.asOf,
  });
  const scenarioConfig: AttackScenarioConfig = {
    runId: config.runId, seed: config.seed, asOf: config.asOf,
    exchangeCount: config.exchangeCount, scenario: config.scenario,
  };
  const generated = generateAttackScenario(population.accounts, scenarioConfig);
  const coordinated = new Set(generated.oracle.coordinatedAccountIds);
  const newcomerTargets = new Set(generated.oracle.targetAccountIds);
  const organicControlExclusions = new Set([...coordinated, ...newcomerTargets]);
  const attackExchanges = generated.exchanges;
  // Every adversarial campaign receives a matched organic background of equal size.
  // Controls are drawn only from non-coordinated accounts, so their activity cannot
  // dilute the attack graph or give a coordinated operator an organic control label.
  const controlExchanges = config.scenario === "organic_control" ? [] : generateMatchedOrganicControls(
    population.accounts, organicControlExclusions, config.exchangeCount, config.runId, config.seed, population.asOf,
  );
  const exchanges = [...attackExchanges, ...controlExchanges]
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  const subjectIds = population.accounts.map(account => account.id).sort();
  const evidence = makeEvidence(exchanges, subjectIds, population.asOf, config.seed);

  const reputationProfiles = subjectIds.map(subjectId =>
    deriveReputationEvidenceProfile(subjectId, evidence.reputation.get(subjectId)!, population.asOf));
  const reliabilityProfiles = subjectIds.map(subjectId =>
    deriveReliabilityEvidenceProfile(subjectId, evidence.reliability.get(subjectId)!, population.asOf));

  // Ground truth is deliberately introduced only after both evidence derivations.
  const targets = new Set(generated.oracle.targetAccountIds);
  const analystOracle: AnalystOracleEntry[] = subjectIds.map(subjectId => ({
    subjectId,
    cohort: coordinated.has(subjectId) ? "coordinated_abuse"
      : targets.has(subjectId) ? "newcomer"
      : "organic_control",
  }));
  const observableProfiles = buildSl4ObservableProfiles(reputationProfiles, reliabilityProfiles);
  const report = buildSl4EvaluationReportFromEvidenceProfiles(
    reputationProfiles, reliabilityProfiles, analystOracle, population.asOf,
  );
  const controlExchangeIds = controlExchanges.map(exchange => exchange.id);
  const attackExchangeIds = attackExchanges.map(exchange => exchange.id);
  return {
    runId: config.runId, scenario: config.scenario, asOf: population.asOf,
    accountCount: population.accounts.length, exchangeCount: exchanges.length,
    attackExchangeCount: attackExchanges.length, controlExchangeCount: controlExchanges.length,
    evidenceRecordCount: evidence.count, population, exchanges, reputationProfiles,
    reliabilityProfiles, observableProfiles, analystOracle,
    attackOracle: { ...generated.oracle, exchangeIds: attackExchangeIds, attackExchangeIds, controlExchangeIds },
    report,
  };
}
