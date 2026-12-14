import { describe, expect, it } from "vitest";
import { calculateIpCoAccessRisk, DEFAULT_IP_RISK_THRESHOLDS } from "../packages/simulation-engine/src/abuse-risk.js";

describe("shared-IP abuse risk scoring", () => {
  it("does not flag a normal two-account household or shared network", () => {
    const result = calculateIpCoAccessRisk({ accounts1h: 2, accounts24h: 2, accounts7d: 2 });
    expect(result.score).toBe(0);
    expect(result.level).toBe("low");
    expect(result.signals.policy).toBe("signal_only_no_automatic_block");
  });
  it("raises review rather than blocking a small shared-IP cluster", () => {
    const result = calculateIpCoAccessRisk({ accounts1h: 3, accounts24h: 3, accounts7d: 3 });
    expect(result.level).toBe("review");
    expect(result.score).toBe(20);
    expect(result.signals.reasons).toContain("shared_ip_accounts_1h:review_threshold");
  });
  it("recommends step-up for repeated high-velocity co-access", () => {
    const result = calculateIpCoAccessRisk({ accounts1h: 5, accounts24h: 8, accounts7d: 12 });
    expect(result.level).toBe("step_up");
    expect(result.score).toBe(100);
  });
  it("supports configurable thresholds", () => {
    const thresholds = { ...DEFAULT_IP_RISK_THRESHOLDS, review_accounts_1h: 4, step_up_accounts_1h: 6 };
    expect(calculateIpCoAccessRisk({ accounts1h: 3, accounts24h: 1, accounts7d: 1 }, thresholds).level).toBe("low");
    expect(calculateIpCoAccessRisk({ accounts1h: 4, accounts24h: 1, accounts7d: 1 }, thresholds).level).toBe("review");
  });
});
