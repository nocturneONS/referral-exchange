import { z } from "zod";

export const SyntheticAccountSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(["founding", "newcomer"]),
  createdAt: z.iso.datetime(),
  verification: z.enum(["none", "email", "phone", "kyc"]),
  archetype: z.enum(["steady", "sporadic", "inactive_aged", "rapid_burst", "multi_partner", "single_partner", "returning"]),
  cohort: z.enum(["trusted_seed", "ordinary", "adversarial_candidate"]),
  activityStartedAt: z.iso.datetime().nullable(),
  completedExchangeCount: z.number().int().nonnegative(),
  uniquePartnerCount: z.number().int().nonnegative(),
}).refine((a) => a.uniquePartnerCount <= a.completedExchangeCount, {
  message: "Unique partners cannot exceed completed exchanges",
});

export const PopulationConfigSchema = z.object({
  seed: z.number().int(),
  totalUsers: z.number().int().min(1).max(100_000),
  foundingUsers: z.number().int().min(0),
  asOf: z.iso.datetime(),
}).refine((c) => c.foundingUsers <= c.totalUsers, {
  message: "foundingUsers cannot exceed totalUsers",
});

export function assertValidPopulation(accounts: unknown[]): void {
  const ids = new Set<string>();
  for (const raw of accounts) {
    const account = SyntheticAccountSchema.parse(raw);
    if (ids.has(account.id)) throw new Error(`Duplicate account id: ${account.id}`);
    ids.add(account.id);
  }
}
