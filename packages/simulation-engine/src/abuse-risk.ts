export interface IpRiskThresholds {
  review_accounts_1h: number; step_up_accounts_1h: number;
  review_accounts_24h: number; step_up_accounts_24h: number;
  review_accounts_7d: number; step_up_accounts_7d: number;
}
export const DEFAULT_IP_RISK_THRESHOLDS: IpRiskThresholds = {
  review_accounts_1h: 3, step_up_accounts_1h: 5,
  review_accounts_24h: 5, step_up_accounts_24h: 8,
  review_accounts_7d: 8, step_up_accounts_7d: 12,
};
export interface IpCoAccessCounts { accounts1h: number; accounts24h: number; accounts7d: number; }
export interface IpRiskAssessment {
  score: number; level: "low" | "review" | "step_up";
  signals: {
    sharedIpAccounts1h: number; sharedIpAccounts24h: number; sharedIpAccounts7d: number;
    reasons: string[]; policy: "signal_only_no_automatic_block";
  };
}
export function calculateIpCoAccessRisk(
  counts: IpCoAccessCounts,
  thresholds: IpRiskThresholds = DEFAULT_IP_RISK_THRESHOLDS,
): IpRiskAssessment {
  const reasons: string[] = [];
  let score = 0;
  const windows: Array<[keyof IpCoAccessCounts, keyof IpRiskThresholds, keyof IpRiskThresholds, string]> = [
    ["accounts1h", "review_accounts_1h", "step_up_accounts_1h", "shared_ip_accounts_1h"],
    ["accounts24h", "review_accounts_24h", "step_up_accounts_24h", "shared_ip_accounts_24h"],
    ["accounts7d", "review_accounts_7d", "step_up_accounts_7d", "shared_ip_accounts_7d"],
  ];
  for (const [countKey, reviewKey, stepUpKey, reason] of windows) {
    const count = Math.max(1, Math.floor(Number(counts[countKey]) || 1));
    if (count >= thresholds[stepUpKey]) { score += 35; reasons.push(reason + ":step_up_threshold"); }
    else if (count >= thresholds[reviewKey]) { score += 20; reasons.push(reason + ":review_threshold"); }
  }
  score = Math.min(100, score);
  return {
    score, level: score >= 50 ? "step_up" : score >= 20 ? "review" : "low",
    signals: {
      sharedIpAccounts1h: Math.max(1, Math.floor(counts.accounts1h || 1)),
      sharedIpAccounts24h: Math.max(1, Math.floor(counts.accounts24h || 1)),
      sharedIpAccounts7d: Math.max(1, Math.floor(counts.accounts7d || 1)),
      reasons, policy: "signal_only_no_automatic_block",
    },
  };
}
