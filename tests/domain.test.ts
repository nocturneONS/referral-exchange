import { describe, expect, it } from "vitest";
import { SyntheticAccountSchema } from "../packages/domain/src/validation.js";

describe("domain validation", () => {
  it("rejects a synthetic account with more partners than exchanges", () => {
    expect(() => SyntheticAccountSchema.parse({
      id: "acct_x", kind: "newcomer", createdAt: "2026-12-09T00:00:00.000Z",
      verification: "email", archetype: "steady", cohort: "ordinary",
      activityStartedAt: null, completedExchangeCount: 1, uniquePartnerCount: 2,
    })).toThrow();
  });
});
