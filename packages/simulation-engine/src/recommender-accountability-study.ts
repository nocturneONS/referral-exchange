export const RECOMMENDER_ACCOUNTABILITY_VERSION = "1.0.0";

export type InviteeOutcome = "honest" | "confirmed_fraud" | "unresolved" | "inactive";
export type AccountabilityPolicy = "no_extra_controls" | "monitor_direct_pair" | "block_direct_pair" | "liability_after_one_confirmed_case" | "liability_after_two_confirmed_cases" | "liability_after_four_confirmed_cases";

export interface ReferredMember {
  id: string;
  inviterId: string;
  outcome: InviteeOutcome;
  directExchangeCount: number;
  directExchangeVolume: number;
  suspiciousReciprocalPattern: boolean;
}
export interface AccountabilityPolicyResult {
  policy: AccountabilityPolicy;
  invitedMembers: number;
  confirmedFraudInvitees: number;
  unresolvedInvitees: number;
  inviterBanned: boolean;
  inviterBanReason: string | null;
  directPairExchangesAllowed: number;
  directPairExchangesBlocked: number;
  directPairVolumeAllowed: number;
  monitoredPairs: number;
  suspiciousPairsObserved: number;
  honestInviteesAffectedByPairBlock: number;
  honestInvitees: number;
}
export interface RecommenderAccountabilityReport {
  schemaVersion: typeof RECOMMENDER_ACCOUNTABILITY_VERSION;
  reportType: "recommender_accountability_study";
  asOf: string;
  fixture: { recommenderId: string; members: ReferredMember[] };
  results: AccountabilityPolicyResult[];
  findings: string[];
  safeguards: {
    onlyConfirmedFraudCountsTowardLiability: true;
    unresolvedClaimsNeverTriggerBan: true;
    pairBlockDoesNotImplyFraud: true;
    noSharedNetworkOrDeviceSignalsUsed: true;
    noReputationTransfer: true;
    noProductionEnforcement: true;
  };
  limitations: string[];
}

const members: ReferredMember[] = [
  { id: "invitee_honest_1", inviterId: "member_root", outcome: "honest", directExchangeCount: 3, directExchangeVolume: 120, suspiciousReciprocalPattern: false },
  { id: "invitee_honest_2", inviterId: "member_root", outcome: "honest", directExchangeCount: 2, directExchangeVolume: 80, suspiciousReciprocalPattern: false },
  { id: "invitee_fraud_independent", inviterId: "member_root", outcome: "confirmed_fraud", directExchangeCount: 0, directExchangeVolume: 0, suspiciousReciprocalPattern: false },
  { id: "invitee_fraud_ring_a", inviterId: "member_root", outcome: "confirmed_fraud", directExchangeCount: 4, directExchangeVolume: 160, suspiciousReciprocalPattern: true },
  { id: "invitee_fraud_ring_b", inviterId: "member_root", outcome: "confirmed_fraud", directExchangeCount: 3, directExchangeVolume: 140, suspiciousReciprocalPattern: true },
  { id: "invitee_unresolved", inviterId: "member_root", outcome: "unresolved", directExchangeCount: 1, directExchangeVolume: 35, suspiciousReciprocalPattern: false },
  { id: "invitee_inactive", inviterId: "member_root", outcome: "inactive", directExchangeCount: 0, directExchangeVolume: 0, suspiciousReciprocalPattern: false }
];

export function runRecommenderAccountabilityStudy(asOf: string): RecommenderAccountabilityReport {
  const timestamp = Date.parse(asOf);
  if (!Number.isFinite(timestamp)) throw new Error("Invalid asOf timestamp");
  const policies: AccountabilityPolicy[] = ["no_extra_controls", "monitor_direct_pair", "block_direct_pair", "liability_after_one_confirmed_case", "liability_after_two_confirmed_cases", "liability_after_four_confirmed_cases"];
  const confirmed = members.filter(x => x.outcome === "confirmed_fraud").length;
  const unresolved = members.filter(x => x.outcome === "unresolved").length;
  const honest = members.filter(x => x.outcome === "honest").length;
  const results = policies.map(policy => {
    const pairBlock = policy === "block_direct_pair";
    const threshold = policy === "liability_after_one_confirmed_case" ? 1 : policy === "liability_after_two_confirmed_cases" ? 2 : policy === "liability_after_four_confirmed_cases" ? 4 : Number.POSITIVE_INFINITY;
    const inviterBanned = confirmed >= threshold;
    const allowed = members.filter(x => !pairBlock || x.directExchangeCount === 0);
    const blocked = members.filter(x => pairBlock && x.directExchangeCount > 0);
    const observed = members.filter(x => x.directExchangeCount > 0);
    return {
      policy, invitedMembers: members.length, confirmedFraudInvitees: confirmed, unresolvedInvitees: unresolved,
      inviterBanned,
      inviterBanReason: inviterBanned ? `${confirmed} referred members have confirmed fraud; configured threshold is ${threshold}` : null,
      directPairExchangesAllowed: allowed.reduce((n, x) => n + x.directExchangeCount, 0),
      directPairExchangesBlocked: blocked.reduce((n, x) => n + x.directExchangeCount, 0),
      directPairVolumeAllowed: allowed.reduce((n, x) => n + x.directExchangeVolume, 0),
      monitoredPairs: policy === "monitor_direct_pair" ? observed.length : 0,
      suspiciousPairsObserved: policy === "monitor_direct_pair" ? observed.filter(x => x.suspiciousReciprocalPattern).length : 0,
      honestInviteesAffectedByPairBlock: pairBlock ? blocked.filter(x => x.outcome === "honest").length : 0,
      honestInvitees: honest
    };
  });
  return {
    schemaVersion: RECOMMENDER_ACCOUNTABILITY_VERSION, reportType: "recommender_accountability_study",
    asOf: new Date(timestamp).toISOString(),
    fixture: { recommenderId: "member_root", members: members.map(x => ({ ...x })) }, results,
    findings: [
      "A direct inviter-invitee trading ban removes the simplest bilateral farming path, but also blocks legitimate exchanges between honest people who know each other.",
      "Monitoring direct pairs preserves legitimate trade but must not treat a referral relationship or repeated interaction as proof of fraud.",
      "Immediate inviter liability after one confirmed invitee case catches a deliberately permissive sponsor policy but can punish a recommender for one independently acting bad invitee.",
      "A higher confirmed-case threshold reduces single-case collateral damage in this fixture, but coordinated campaigns can still cross it; thresholds require calibration and an appeal path.",
      "A four-case threshold avoids a ban in this fixture despite three confirmed invitee cases, illustrating the trade-off between deterrence and collateral liability.",
      "The most defensible separation is: referral attribution establishes responsibility context, transaction monitoring observes conduct, and only independently adjudicated misconduct can trigger sanctions."
    ],
    safeguards: {
      onlyConfirmedFraudCountsTowardLiability: true, unresolvedClaimsNeverTriggerBan: true,
      pairBlockDoesNotImplyFraud: true, noSharedNetworkOrDeviceSignalsUsed: true,
      noReputationTransfer: true, noProductionEnforcement: true
    },
    limitations: [
      "Small deterministic policy fixture, not a measured estimate of real-world false-positive or fraud rates.",
      "Confirmed fraud is treated as an externally adjudicated input; this study does not define the evidence standard or moderation process.",
      "The liability thresholds are compared as experimental parameters and no threshold is selected as production policy.",
      "Indirect routing through third parties is outside this direct-pair experiment."
    ]
  };
}

export function exportRecommenderAccountabilityMarkdown(report: RecommenderAccountabilityReport): string {
  return [
    "# Recommender accountability and direct-pair controls", "",
    `- As of: ${report.asOf}`, "",
    "| Policy | Inviter banned | Confirmed fraud invitees | Direct exchanges allowed | Direct exchanges blocked | Honest invitees affected | Monitored pairs | Suspicious pairs observed |",
    "|---|---:|---:|---:|---:|---:|---:|---:|",
    ...report.results.map(r => `| ${r.policy} | ${r.inviterBanned ? "yes" : "no"} | ${r.confirmedFraudInvitees} | ${r.directPairExchangesAllowed} | ${r.directPairExchangesBlocked} | ${r.honestInviteesAffectedByPairBlock} | ${r.monitoredPairs} | ${r.suspiciousPairsObserved} |`),
    "", "## Findings", ...report.findings.map(x => `- ${x}`),
    "", "## Limitations", ...report.limitations.map(x => `- ${x}`), ""
  ].join("\n");
}
