import type { BehaviorArchetype, PopulationConfig, SimulationPopulation, SyntheticAccount, VerificationTier } from "../../domain/src/types.js";
import { assertValidPopulation, PopulationConfigSchema } from "../../domain/src/validation.js";
import { SeededRandom } from "./prng.js";

const DAY = 86_400_000;
const foundingArchetypes: BehaviorArchetype[] = ["steady", "sporadic", "multi_partner", "single_partner", "returning"];
const newcomerArchetypes: BehaviorArchetype[] = ["steady", "sporadic", "inactive_aged", "rapid_burst", "multi_partner", "single_partner", "returning"];
const verifications: VerificationTier[] = ["none", "email", "phone", "kyc"];

function isoAt(now: number, daysAgo: number): string {
  return new Date(now - daysAgo * DAY).toISOString();
}

export function generatePopulation(input: PopulationConfig): SimulationPopulation {
  const config = PopulationConfigSchema.parse(input);
  const rng = new SeededRandom(config.seed);
  const now = Date.parse(config.asOf);
  if (!Number.isFinite(now)) throw new Error("Invalid asOf timestamp");

  const accounts: SyntheticAccount[] = [];
  for (let i = 0; i < config.totalUsers; i++) {
    const founding = i < config.foundingUsers;
    const archetype = founding
      ? foundingArchetypes[i % foundingArchetypes.length]!
      : newcomerArchetypes[rng.int(0, newcomerArchetypes.length - 1)]!;
    const ageDays = founding
      ? rng.int(180, 730)
      : rng.pick([rng.int(0, 14), rng.int(30, 365), rng.int(0, 7), rng.int(90, 540)]);
    const history = founding
      ? rng.int(3, 42)
      : archetype === "inactive_aged" ? 0
      : archetype === "rapid_burst" ? rng.int(1, 18)
      : archetype === "steady" || archetype === "multi_partner" ? rng.int(1, 12)
      : rng.int(0, 5);
    const partnerCount = history === 0 ? 0
      : archetype === "single_partner" ? 1
      : Math.min(history, archetype === "multi_partner" ? rng.int(3, Math.max(3, Math.min(12, history))) : rng.int(1, history));
    const activityAge = history === 0 ? null
      : isoAt(now, Math.min(ageDays, archetype === "rapid_burst" ? rng.int(0, Math.min(3, ageDays)) : rng.int(0, ageDays)));
    const verification = founding
      ? (i % 4 === 0 ? "kyc" : rng.pick(["email", "phone", "none"] as VerificationTier[]))
      : rng.pick(verifications);
    accounts.push({
      id: `acct_${String(i + 1).padStart(4, "0")}`,
      kind: founding ? "founding" : "newcomer",
      createdAt: isoAt(now, ageDays),
      verification,
      archetype,
      cohort: founding ? "trusted_seed" : (archetype === "rapid_burst" && rng.bool(0.35) ? "adversarial_candidate" : "ordinary"),
      activityStartedAt: activityAge,
      completedExchangeCount: history,
      uniquePartnerCount: partnerCount,
    });
  }
  assertValidPopulation(accounts);
  return { seed: config.seed, asOf: new Date(now).toISOString(), accounts };
}
