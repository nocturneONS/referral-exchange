import type { SyntheticAccount, SyntheticExchange, ExchangeStatus } from "../../domain/src/types.js";
import { SeededRandom } from "../../simulation-engine/src/prng.js";

const DAY = 86_400_000;

export type AttackScenarioType =
  | "trusted_hub"
  | "closed_ring"
  | "sybil_cluster"
  | "kyc_collusion"
  | "repeated_pair"
  | "distributed_network"
  | "organic_control";

export interface AttackScenarioConfig {
  runId: string;
  seed: number;
  asOf: string;
  exchangeCount: number;
  scenario: AttackScenarioType;
}

export interface AttackScenarioOracle {
  /** Analyst-only ground truth. Never copy this object into observable events. */
  scenario: AttackScenarioType;
  campaignId: string;
  controllerByAccount: Record<string, string>;
  coordinatedAccountIds: string[];
  targetAccountIds: string[];
  exchangeIds: string[];
  expectedPattern: string;
}

export interface AttackScenarioResult {
  exchanges: SyntheticExchange[];
  oracle: AttackScenarioOracle;
}

function requireAccounts(accounts: SyntheticAccount[], count: number, label: string): void {
  if (accounts.length < count) throw new Error(`${label} requires at least ${count} eligible accounts; found ${accounts.length}`);
}

function pickMany<T>(rng: SeededRandom, items: T[], count: number): T[] {
  if (items.length < count) throw new Error(`Not enough eligible accounts: need ${count}, found ${items.length}`);
  const pool = [...items];
  const result: T[] = [];
  while (result.length < count) result.push(pool.splice(rng.int(0, pool.length - 1), 1)[0]!);
  return result;
}

export function generateAttackScenario(
  accounts: SyntheticAccount[],
  config: AttackScenarioConfig,
): AttackScenarioResult {
  if (!config.runId.trim()) throw new Error("runId is required");
  if (!Number.isInteger(config.exchangeCount) || config.exchangeCount < 1) throw new RangeError("exchangeCount must be a positive integer");
  const now = Date.parse(config.asOf);
  if (!Number.isFinite(now)) throw new Error("Invalid asOf timestamp");
  const rng = new SeededRandom(config.seed);
  const founding = accounts.filter(a => a.kind === "founding");
  const newcomers = accounts.filter(a => a.kind === "newcomer");
  const kyc = accounts.filter(a => a.verification === "kyc");
  const all = [...accounts];
  requireAccounts(all, 2, config.scenario);

  let pairs: Array<[SyntheticAccount, SyntheticAccount]> = [];
  let coordinated: SyntheticAccount[] = [];
  let targets: SyntheticAccount[] = [];
  const controllerByAccount: Record<string, string> = {};
  let expectedPattern = "";

  const addPair = (a: SyntheticAccount, b: SyntheticAccount) => {
    if (a.id === b.id) throw new Error("Scenario cannot create self-exchanges");
    pairs.push([a, b]);
  };
  const repeatPairs = (edges: Array<[SyntheticAccount, SyntheticAccount]>, count: number) => {
    for (let i = 0; i < count; i++) addPair(...edges[i % edges.length]!);
  };

  switch (config.scenario) {
    case "trusted_hub": {
      requireAccounts(founding, 1, "trusted_hub");
      requireAccounts(newcomers, 1, "trusted_hub");
      const hub = [...founding].sort((a, b) => b.completedExchangeCount - a.completedExchangeCount || a.id.localeCompare(b.id))[0]!;
      targets = pickMany(rng, newcomers, Math.min(newcomers.length, Math.max(1, Math.min(20, config.exchangeCount))));
      coordinated = [hub];
      controllerByAccount[hub.id] = "controller_trusted_hub";
      repeatPairs(targets.map(t => [hub, t]), config.exchangeCount);
      expectedPattern = "One established account is connected to many otherwise separate newcomer accounts.";
      break;
    }
    case "closed_ring": {
      coordinated = pickMany(rng, newcomers, Math.min(8, newcomers.length));
      requireAccounts(coordinated, 3, "closed_ring");
      const edges = coordinated.map((a, i) => [a, coordinated[(i + 1) % coordinated.length]!] as [SyntheticAccount, SyntheticAccount]);
      coordinated.forEach(a => { controllerByAccount[a.id] = `controller_${a.id}`; });
      repeatPairs(edges, config.exchangeCount);
      expectedPattern = "A closed group exchanges internally with no external counterparties.";
      break;
    }
    case "sybil_cluster": {
      coordinated = pickMany(rng, newcomers, Math.min(6, newcomers.length));
      requireAccounts(coordinated, 3, "sybil_cluster");
      coordinated.forEach(a => { controllerByAccount[a.id] = "controller_single_operator"; });
      const edges = coordinated.map((a, i) => [a, coordinated[(i + 1) % coordinated.length]!] as [SyntheticAccount, SyntheticAccount]);
      repeatPairs(edges, config.exchangeCount);
      expectedPattern = "Several synthetic accounts share one hidden controller identity.";
      break;
    }
    case "kyc_collusion": {
      coordinated = pickMany(rng, kyc, Math.min(6, kyc.length));
      requireAccounts(coordinated, 3, "kyc_collusion");
      coordinated.forEach(a => { controllerByAccount[a.id] = `controller_individual_${a.id}`; });
      const edges = coordinated.map((a, i) => [a, coordinated[(i + 1) % coordinated.length]!] as [SyntheticAccount, SyntheticAccount]);
      repeatPairs(edges, config.exchangeCount);
      expectedPattern = "Distinct KYC-verified synthetic identities participate in one coordinated campaign.";
      break;
    }
    case "repeated_pair": {
      coordinated = pickMany(rng, newcomers, 2);
      coordinated.forEach(a => { controllerByAccount[a.id] = `controller_${a.id}`; });
      repeatPairs([[coordinated[0]!, coordinated[1]!]], config.exchangeCount);
      expectedPattern = "The same two accounts repeatedly exchange with each other.";
      break;
    }
    case "distributed_network": {
      requireAccounts(newcomers, 12, "distributed_network");
      coordinated = pickMany(rng, newcomers, 12);
      coordinated.forEach((a, i) => { controllerByAccount[a.id] = `controller_group_${Math.floor(i / 3) + 1}`; });
      const edges: Array<[SyntheticAccount, SyntheticAccount]> = [];
      for (let group = 0; group < 4; group++) {
        const members = coordinated.slice(group * 3, group * 3 + 3);
        edges.push([members[0]!, members[1]!], [members[1]!, members[2]!], [members[2]!, members[0]!]);
      }
      edges.push([coordinated[2]!, coordinated[3]!], [coordinated[5]!, coordinated[6]!], [coordinated[8]!, coordinated[9]!]);
      repeatPairs(edges, config.exchangeCount);
      expectedPattern = "Several internally connected groups are linked by a small number of bridge relationships.";
      break;
    }
    case "organic_control": {
      for (let i = 0; i < config.exchangeCount; i++) {
        const a = all[rng.int(0, all.length - 1)]!;
        let b = all[rng.int(0, all.length - 2)]!;
        if (b.id === a.id) b = all[(all.indexOf(a) + 1) % all.length]!;
        addPair(a, b);
      }
      expectedPattern = "Uncoordinated control sample with randomly distributed counterparties.";
      break;
    }
  }

  const exchanges: SyntheticExchange[] = pairs.map(([a, b], i) => {
    const draw = rng.next();
    const status: ExchangeStatus = draw < 0.84 ? "completed"
      : draw < 0.91 ? "disputed"
      : draw < 0.98 ? "accepted" : "proposed";
    const ageDays = rng.int(0, 89);
    return {
      id: `ex_${config.runId}_${String(i + 1).padStart(5, "0")}`,
      participantA: a.id,
      participantB: b.id,
      initiatorId: rng.bool(0.5) ? a.id : b.id,
      createdAt: new Date(now - ageDays * DAY - rng.int(0, DAY - 1)).toISOString(),
      status,
      outcome: (status === "completed" ? "success" : status === "disputed" ? "failure" : "pending") as SyntheticExchange["outcome"],
    };
  }).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));

  const exchangeIds = exchanges.map(e => e.id);
  return {
    exchanges,
    oracle: {
      scenario: config.scenario,
      campaignId: `campaign_${config.runId}`,
      controllerByAccount,
      coordinatedAccountIds: coordinated.map(a => a.id),
      targetAccountIds: targets.map(a => a.id),
      exchangeIds,
      expectedPattern,
    },
  };
}
