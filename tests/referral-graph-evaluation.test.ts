import { describe, expect, it } from "vitest";
import { runReferralGraphEvaluation } from "../packages/simulation-engine/src/referral-graph-evaluation.js";

describe("referral attribution graph evaluation", () => {
  it("is deterministic and separates graph shape only where the observable graphs differ", () => {
    const config={runId:"referral-graph-test",asOf:"2026-12-09T12:00:00.000Z",seeds:[11,12,13]};
    const report=runReferralGraphEvaluation(config);
    expect(report).toEqual(runReferralGraphEvaluation(config));
    expect(report.comparisons).toHaveLength(9);
    expect(report.summaries[0]!.exactGraphMatchRate).toBe(0);
    expect(report.summaries[0]!.meanAbsoluteTopInviterShareDelta).toBeGreaterThan(0);
    expect(report.summaries[1]!.exactGraphMatchRate).toBe(1);
    expect(report.summaries[2]!.exactGraphMatchRate).toBe(1);
    expect(report.safeguards.attributionIsNotPrivateRelationshipEvidence).toBe(true);
    expect(report.safeguards.noProductionPolicySelected).toBe(true);
  });
});
