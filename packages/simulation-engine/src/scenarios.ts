import type { SyntheticAccount, SyntheticExchange, ExchangeStatus } from "../../domain/src/types.js";
import { SeededRandom } from "./prng.js";

const DAY = 86_400_000;

export interface ExchangeGenerationConfig {
  runId: string;
  seed: number;
  asOf: string;
  exchangesToGenerate: number;
  completionRate?: number;
  disputeRate?: number;
}

export function generateExchanges(
  accounts: SyntheticAccount[],
  config: ExchangeGenerationConfig,
): SyntheticExchange[] {
  if (!Number.isInteger(config.exchangesToGenerate) || config.exchangesToGenerate < 0) {
    throw new RangeError("exchangesToGenerate must be a non-negative integer");
  }
  if (accounts.length < 2 && config.exchangesToGenerate > 0) {
    throw new Error("At least two accounts are required to generate exchanges");
  }
  const completionRate = config.completionRate ?? 0.82;
  const disputeRate = config.disputeRate ?? 0.06;
  if (completionRate < 0 || completionRate > 1 || disputeRate < 0 || disputeRate > 1 || completionRate + disputeRate > 1) {
    throw new RangeError("completionRate and disputeRate must be valid probabilities whose sum is <= 1");
  }
  const now = Date.parse(config.asOf);
  if (!Number.isFinite(now)) throw new Error("Invalid asOf timestamp");
  const rng = new SeededRandom(config.seed);
  const exchanges: SyntheticExchange[] = [];

  for (let i = 0; i < config.exchangesToGenerate; i++) {
    const aIndex = rng.int(0, accounts.length - 1);
    let bIndex = rng.int(0, accounts.length - 2);
    if (bIndex >= aIndex) bIndex++;
    const a = accounts[aIndex]!;
    const b = accounts[bIndex]!;
    const ageDays = rng.int(0, 179);
    const createdAt = new Date(now - ageDays * DAY - rng.int(0, 86_399_999)).toISOString();
    const draw = rng.next();
    const status: ExchangeStatus = draw < completionRate ? "completed"
      : draw < completionRate + disputeRate ? "disputed"
      : draw < 0.97 ? "accepted" : "proposed";
    const outcome = status === "completed" ? "success" : status === "disputed" ? "failure" : "pending";
    const archetypes = [a.archetype, b.archetype];
    const scenarioTag = archetypes.includes("rapid_burst") ? "velocity"
      : a.kind === "founding" && b.kind === "newcomer" || b.kind === "founding" && a.kind === "newcomer" ? "cross_cohort"
      : a.archetype === "single_partner" && b.archetype === "single_partner" ? "repeat_pair_candidate"
      : "organic";
    exchanges.push({
      id: `ex_${config.runId}_${String(i + 1).padStart(5, "0")}`,
      participantA: a.id,
      participantB: b.id,
      createdAt,
      status,
      outcome,
      scenarioTag,
    });
  }
  return exchanges.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}
