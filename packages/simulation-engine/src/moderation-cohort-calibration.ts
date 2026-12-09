import { recommendEnforcement, type EnforcementRecommendation, type ModerationSignals } from "./moderation-policy.js";

export const MODERATION_COHORT_CALIBRATION_VERSION = "1.0.0";
export type ModerationCohort = "honest_high_activity_controls" | "coordinated_abuse_stress";
export interface ModerationCohortCase {
  id: string;
  cohort: ModerationCohort;
  scenario: string;
  signals: ModerationSignals;
  recommendation: EnforcementRecommendation;
}
export interface ModerationCohortSummary {
  cohort: ModerationCohort;
  cases: number;
  none: number;
  enhancedMonitoring: number;
  kycRequests: number;
  manualReviews: number;
  reputationCaps: number;
  automaticBans: 0;
}
export interface ModerationCohortCalibrationReport {
  schemaVersion: typeof MODERATION_COHORT_CALIBRATION_VERSION;
  reportType: "moderation_policy_pathway_cohort_calibration";
  runId: string;
  cases: ModerationCohortCase[];
  summaries: ModerationCohortSummary[];
  safeguards: {
    accelerationAloneNeverEscalates: true;
    networkContextAloneNeverEscalates: true;
    kycFailureOrUnavailabilityAloneNeverEscalates: true;
    noAutomaticBan: true;
    syntheticCasesAreNotClassifierEvidence: true;
    noProductionPolicySelected: true;
  };
  limitations: string[];
}

const base: ModerationSignals = {
  distinctRiskSignals: 0, signalDays: 0, activityAccelerationRatio: 1,
  postKycRiskSignals: 0, postKycSignalDays: 0, networkContextObservations: 0,
  kycState: "not_requested", previousKycRequests: 0, previousModerationCases: 0,
};

const fixtures: Array<{ id: string; cohort: ModerationCohort; scenario: string; signals: Partial<ModerationSignals> }> = [
  { id: "organic-broad-volume", cohort: "honest_high_activity_controls", scenario: "high volume with broad partner mix", signals: { activityAccelerationRatio: 18 } },
  { id: "organic-promotion-spike", cohort: "honest_high_activity_controls", scenario: "promotion-driven burst with one weak signal", signals: { activityAccelerationRatio: 24, distinctRiskSignals: 1, signalDays: 1 } },
  { id: "organic-small-community", cohort: "honest_high_activity_controls", scenario: "small community with repeated network context", signals: { activityAccelerationRatio: 4, distinctRiskSignals: 1, signalDays: 4, networkContextObservations: 30 } },
  { id: "organic-repeat-partner", cohort: "honest_high_activity_controls", scenario: "recurring single-counterparty activity", signals: { activityAccelerationRatio: 2.5, distinctRiskSignals: 1, signalDays: 8 } },
  { id: "attack-rapid-ring", cohort: "coordinated_abuse_stress", scenario: "multiple independent signals in a short burst", signals: { activityAccelerationRatio: 20, distinctRiskSignals: 3, signalDays: 1 } },
  { id: "attack-persistent-ring", cohort: "coordinated_abuse_stress", scenario: "independent signals persist across days", signals: { activityAccelerationRatio: 8, distinctRiskSignals: 3, signalDays: 4 } },
  { id: "attack-post-kyc", cohort: "coordinated_abuse_stress", scenario: "behavioral anomalies persist after verified identity", signals: { distinctRiskSignals: 4, signalDays: 5, postKycRiskSignals: 3, postKycSignalDays: 3, kycState: "verified" } },
  { id: "attack-kyc-unavailable", cohort: "coordinated_abuse_stress", scenario: "persistent behavior while chosen verification is unavailable", signals: { distinctRiskSignals: 3, signalDays: 3, kycState: "unavailable" } },
];

export function runModerationCohortCalibration(runId: string): ModerationCohortCalibrationReport {
  if (!runId.trim()) throw new Error("A runId is required");
  const cases: ModerationCohortCase[] = fixtures.map(fixture => {
    const signals = { ...base, ...fixture.signals };
    return {
      id: fixture.id, cohort: fixture.cohort, scenario: fixture.scenario,
      signals, recommendation: recommendEnforcement(signals),
    };
  });
  const summaries = (["honest_high_activity_controls", "coordinated_abuse_stress"] as const).map(cohort => {
    const rows = cases.filter(row => row.cohort === cohort);
    return {
      cohort, cases: rows.length,
      none: rows.filter(row => row.recommendation.action === "none").length,
      enhancedMonitoring: rows.filter(row => row.recommendation.action === "enhanced_monitoring").length,
      kycRequests: rows.filter(row => row.recommendation.action === "request_kyc").length,
      manualReviews: rows.filter(row => row.recommendation.action === "manual_review").length,
      reputationCaps: rows.filter(row => row.recommendation.reputationInfluence === "temporarily_capped").length,
      automaticBans: 0 as const,
    };
  });
  return {
    schemaVersion: MODERATION_COHORT_CALIBRATION_VERSION,
    reportType: "moderation_policy_pathway_cohort_calibration",
    runId, cases, summaries,
    safeguards: {
      accelerationAloneNeverEscalates: true, networkContextAloneNeverEscalates: true,
      kycFailureOrUnavailabilityAloneNeverEscalates: true, noAutomaticBan: true,
      syntheticCasesAreNotClassifierEvidence: true, noProductionPolicySelected: true,
    },
    limitations: [
      "Fixtures test policy routing only; they do not train or benchmark a detector and do not estimate real-world fraud or false-positive rates.",
      "Risk-signal counts are supplied as independent upstream evidence for this fixture; production independence must be enforced by signal provenance and deduplication.",
      "High activity, promotion bursts, small communities and repeated counterparties are represented as honest controls and must not be treated as proof of abuse.",
      "A manual-review recommendation is driven by persistent behavioral evidence; KYC status is contextual and never a verdict.",
      "No thresholds, KYC provider integration, reputation rule, restriction or ban is selected for production.",
    ],
  };
}

export function exportModerationCohortCalibrationMarkdown(report: ModerationCohortCalibrationReport): string {
  return [
    `# Moderation policy pathway calibration: ${report.runId}`, "",
    "| Cohort | Cases | None | Enhanced monitoring | KYC requests | Human review | Reputation caps | Automatic bans |",
    "|---|---:|---:|---:|---:|---:|---:|---:|",
    ...report.summaries.map(row => `| ${row.cohort} | ${row.cases} | ${row.none} | ${row.enhancedMonitoring} | ${row.kycRequests} | ${row.manualReviews} | ${row.reputationCaps} | ${row.automaticBans} |`),
    "", "| Case | Cohort | Scenario | Recommendation | Reputation | Reason codes |",
    "|---|---|---|---|---|---|",
    ...report.cases.map(row => `| ${row.id} | ${row.cohort} | ${row.scenario} | ${row.recommendation.action} | ${row.recommendation.reputationInfluence} | ${row.recommendation.reasonCodes.join(", ") || "—"} |`),
    "", "## Interpretation", ...report.limitations.map(item => `- ${item}`), "",
  ].join("\n");
}
