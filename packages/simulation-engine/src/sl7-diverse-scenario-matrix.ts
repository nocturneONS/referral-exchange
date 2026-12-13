import type { AttackScenarioType } from "../../attack-library/src/index.js";
import { runScenarioEvidenceEvaluation } from "./scenario-evidence-evaluation.js";
import { runTemporalSeparabilitySimulation } from "./temporal-separability.js";
import { runCombinedSignalEvaluation } from "./combined-signal-evaluation.js";
import { runCohortLifecycleEvaluation } from "./cohort-lifecycle-evaluation.js";
import { runReferralGraphEvaluation } from "./referral-graph-evaluation.js";
import { runAdmissionPathwayStudy } from "./admission-pathway-study.js";
import { runRecommenderAccountabilityStudy } from "./recommender-accountability-study.js";
import { runEvidenceQualityStudy } from "./exchange-evidence-quality.js";
import { runModerationCohortCalibration } from "./moderation-cohort-calibration.js";

export const SL7_VERSION = "1.0.0";
export const SL7_STUDY_IDS = [
  "attack_topologies", "temporal_identifiability", "combined_behavioral_signals",
  "cohort_lifecycle", "referral_graphs", "admission_pathways",
  "recommender_accountability", "exchange_evidence_quality", "moderation_fairness",
] as const;
export type Sl7StudyId = typeof SL7_STUDY_IDS[number];

export const SL7_SCENARIO_CATALOG = [
  { id: "organic_steady_multi_partner", family: "organic_controls", truth: "honest", study: "attack_topologies", purpose: "Steady activity spread across many counterparties." },
  { id: "organic_small_community", family: "organic_controls", truth: "honest", study: "combined_behavioral_signals", purpose: "Legitimate recurring activity in a small community." },
  { id: "organic_seasonal_return", family: "organic_controls", truth: "honest", study: "combined_behavioral_signals", purpose: "Return after a long inactive period." },
  { id: "organic_launch_promotion", family: "organic_controls", truth: "honest", study: "cohort_lifecycle", purpose: "Synchronized onboarding and promotion-driven activation." },
  { id: "organic_high_volume", family: "organic_controls", truth: "honest", study: "moderation_fairness", purpose: "High legitimate volume and broad partner mix." },
  { id: "organic_delayed_confirmation", family: "organic_controls", truth: "honest", study: "exchange_evidence_quality", purpose: "Delayed but ultimately mutual confirmation." },
  { id: "organic_unresolved_dispute", family: "organic_controls", truth: "honest_or_unknown", study: "exchange_evidence_quality", purpose: "Unresolved dispute is not treated as proven fraud." },
  { id: "organic_provider_gap", family: "organic_controls", truth: "honest_or_unknown", study: "admission_pathways", purpose: "Provider attribution unavailable; preserve fair access." },
  { id: "trusted_hub_abuse", family: "coordination", truth: "adversarial", study: "attack_topologies", purpose: "Established hub coordinates many newcomers." },
  { id: "closed_ring_collusion", family: "coordination", truth: "adversarial", study: "attack_topologies", purpose: "Small closed group exchanges internally." },
  { id: "distributed_network", family: "coordination", truth: "adversarial", study: "attack_topologies", purpose: "Layered groups connected by bridge edges." },
  { id: "sybil_common_controller", family: "identity_and_control", truth: "adversarial", study: "attack_topologies", purpose: "Multiple synthetic accounts share a hidden controller." },
  { id: "verified_identity_collusion", family: "identity_and_control", truth: "adversarial", study: "attack_topologies", purpose: "Distinct verified identities coordinate; verification is not proof of independent behavior." },
  { id: "repeated_pair_farming", family: "exchange_patterns", truth: "adversarial_or_ambiguous", study: "combined_behavioral_signals", purpose: "Repeated bilateral exchanges with explicit honest lookalikes." },
  { id: "rapid_burst_farming", family: "temporal_patterns", truth: "adversarial_or_ambiguous", study: "temporal_identifiability", purpose: "Short activity burst compared with matched honest histories." },
  { id: "dormant_return_farming", family: "temporal_patterns", truth: "adversarial_or_ambiguous", study: "temporal_identifiability", purpose: "Concentrated activity after dormancy." },
  { id: "prepared_account_cohort", family: "cohort_patterns", truth: "adversarial_or_ambiguous", study: "cohort_lifecycle", purpose: "Accounts prepared before synchronized activation." },
  { id: "referral_fanout_campaign", family: "referral_graphs", truth: "adversarial_or_ambiguous", study: "referral_graphs", purpose: "Single inviter fanout compared with distributed organic growth." },
  { id: "multi_layer_invitation_ring", family: "referral_graphs", truth: "adversarial_or_ambiguous", study: "referral_graphs", purpose: "Layered invitation cascade and timing." },
  { id: "compromised_recommender", family: "admission_and_referrals", truth: "adversarial_or_ambiguous", study: "recommender_accountability", purpose: "Recommender later has an invitee independently confirmed as abusive." },
  { id: "collusive_referral_claims", family: "admission_and_referrals", truth: "adversarial", study: "admission_pathways", purpose: "Colluding claims compared across admission policies." },
  { id: "unilateral_completion_claim", family: "evidence_integrity", truth: "adversarial_or_unknown", study: "exchange_evidence_quality", purpose: "One-sided completion claim lacks mutual confirmation." },
  { id: "reversal_after_confirmation", family: "evidence_integrity", truth: "adversarial_or_unknown", study: "exchange_evidence_quality", purpose: "Previously confirmed exchange is later reversed." },
  { id: "post_verification_persistent_anomaly", family: "moderation_and_fairness", truth: "adversarial_or_ambiguous", study: "moderation_fairness", purpose: "Independent behavior evidence persists after identity verification." },
  { id: "camouflaged_distributed_abuse", family: "evasion_and_robustness", truth: "adversarial", study: "attack_topologies", purpose: "Coordination diversifies counterparties to reduce obvious concentration." },
] as const;

export interface Sl7Config {
  runId: string;
  asOf: string;
  seeds?: number[];
  users?: number;
  founding?: number;
  exchanges?: number;
}
export interface Sl7Report {
  schemaVersion: typeof SL7_VERSION;
  reportType: "sl7_diverse_scenario_campaign";
  runId: string;
  asOf: string;
  seeds: number[];
  scenarioCatalog: typeof SL7_SCENARIO_CATALOG;
  coverage: Array<{ study: Sl7StudyId; scenarioCount: number; scenarioIds: string[] }>;
  execution: {
    attackTopologies: ReturnType<typeof runScenarioEvidenceEvaluation>[];
    temporal: ReturnType<typeof runTemporalSeparabilitySimulation>;
    combinedSignals: ReturnType<typeof runCombinedSignalEvaluation>;
    cohortLifecycle: ReturnType<typeof runCohortLifecycleEvaluation>;
    referralGraphs: ReturnType<typeof runReferralGraphEvaluation>;
    admission: ReturnType<typeof runAdmissionPathwayStudy>;
    recommender: ReturnType<typeof runRecommenderAccountabilityStudy>;
    evidenceQuality: ReturnType<typeof runEvidenceQualityStudy>;
    moderation: ReturnType<typeof runModerationCohortCalibration>;
  };
  safeguards: {
    oracleLabelsNeverEnterFeatureExtraction: true;
    syntheticLocalOnly: true;
    noDatabaseAuthMarketplaceOrProviderCalls: true;
    noRealReferralLinks: true;
    noClassifierOrProductionThresholdSelected: true;
    noAutomaticKycRestrictionOrBan: true;
    honestAndAmbiguousControlsIncluded: true;
  };
  limitations: string[];
}

export function runSl7DiverseScenarioCampaign(config: Sl7Config): Sl7Report {
  if (!config.runId.trim()) throw new Error("A runId is required");
  if (!Number.isFinite(Date.parse(config.asOf))) throw new Error("Invalid asOf timestamp");
  const seeds = config.seeds ?? [20261214, 20261215, 20261216, 20261217, 20261218];
  if (!seeds.length || seeds.some(value => !Number.isInteger(value))) throw new Error("At least one integer seed is required");
  const attackScenarios: AttackScenarioType[] = [
    "organic_control", "trusted_hub", "closed_ring", "sybil_cluster",
    "kyc_collusion", "repeated_pair", "distributed_network",
  ];
  const attackTopologies = attackScenarios.map((scenario, index) => runScenarioEvidenceEvaluation({
    runId: config.runId + "-" + scenario, seed: seeds[index % seeds.length]!, asOf: config.asOf,
    totalUsers: config.users ?? 500, foundingUsers: config.founding ?? 25,
    exchangeCount: config.exchanges ?? 1200, scenario,
  }));
  const temporal = runTemporalSeparabilitySimulation({ runId: config.runId + "-temporal", asOf: config.asOf, seeds });
  const combinedSignals = runCombinedSignalEvaluation({ runId: config.runId + "-combined", asOf: config.asOf, seeds });
  const cohortLifecycle = runCohortLifecycleEvaluation({ runId: config.runId + "-cohorts", asOf: config.asOf, seeds });
  const referralGraphs = runReferralGraphEvaluation({ runId: config.runId + "-referrals", asOf: config.asOf, seeds });
  const admission = runAdmissionPathwayStudy(config.asOf);
  const recommender = runRecommenderAccountabilityStudy(config.asOf);
  const evidenceQuality = runEvidenceQualityStudy(config.asOf);
  const moderation = runModerationCohortCalibration(config.runId + "-moderation");
  const coverage = SL7_STUDY_IDS.map(study => {
    const scenarioIds = SL7_SCENARIO_CATALOG.filter(row => row.study === study).map(row => row.id);
    return { study, scenarioCount: scenarioIds.length, scenarioIds };
  });
  return {
    schemaVersion: SL7_VERSION, reportType: "sl7_diverse_scenario_campaign",
    runId: config.runId, asOf: new Date(config.asOf).toISOString(), seeds: [...seeds],
    scenarioCatalog: SL7_SCENARIO_CATALOG, coverage,
    execution: { attackTopologies, temporal, combinedSignals, cohortLifecycle, referralGraphs, admission, recommender, evidenceQuality, moderation },
    safeguards: {
      oracleLabelsNeverEnterFeatureExtraction: true, syntheticLocalOnly: true,
      noDatabaseAuthMarketplaceOrProviderCalls: true, noRealReferralLinks: true,
      noClassifierOrProductionThresholdSelected: true, noAutomaticKycRestrictionOrBan: true,
      honestAndAmbiguousControlsIncluded: true,
    },
    limitations: [
      "Scenario catalog entries map to existing deterministic research fixtures; catalog breadth is not a claim that every listed case is a separately parameterized attack generator.",
      "Attack, honest and ambiguous labels are evaluation metadata only and are joined after observable feature extraction.",
      "Synthetic scenario counts and separability do not estimate real-world prevalence, intent or production detector accuracy.",
      "Exact observable overlap between honest and adversarial cases is an identifiability limit, not a defect to be hidden by stronger thresholds.",
      "No production policy, classifier, risk score, KYC trigger, reputation penalty, influence cap, moderation action or ban is selected.",
    ],
  };
}

export function exportSl7Markdown(report: Sl7Report): string {
  return [
    "# SL7 diverse scenario campaign: " + report.runId, "",
    "- As of: " + report.asOf,
    "- Seeds: " + report.seeds.join(", "),
    "- Catalog scenarios: " + report.scenarioCatalog.length,
    "- Study families executed: " + report.coverage.filter(row => row.scenarioCount > 0).length,
    "",
    "## Scenario coverage", "",
    "| Study family | Scenarios | Scenario IDs |",
    "|---|---:|---|",
    ...report.coverage.map(row => "| " + row.study + " | " + row.scenarioCount + " | " + row.scenarioIds.join(", ") + " |"),
    "",
    "## Executed study sizes", "",
    "- Attack topology fixtures: " + report.execution.attackTopologies.length,
    "- Temporal matched pairs: " + report.execution.temporal.pairCount,
    "- Combined-signal matched pairs: " + report.execution.combinedSignals.pairCount,
    "- Cohort lifecycle comparisons: " + report.execution.cohortLifecycle.comparisons.length,
    "- Referral graph comparisons: " + report.execution.referralGraphs.comparisons.length,
    "- Admission policy results: " + report.execution.admission.results.length,
    "- Recommender accountability results: " + report.execution.recommender.results.length,
    "- Evidence-quality rows: " + report.execution.evidenceQuality.rows.length,
    "- Moderation cohort cases: " + report.execution.moderation.cases.length,
    "",
    "## Scenario catalog", "",
    "| Scenario | Family | Evaluation label | Study |",
    "|---|---|---|---|",
    ...report.scenarioCatalog.map(row => "| " + row.id + " | " + row.family + " | " + row.truth + " | " + row.study + " |"),
    "",
    "## Safeguards and limitations", "",
    ...report.limitations.map(row => "- " + row),
    "",
    "- Synthetic local-only execution; no database, auth, Marketplace or provider integration.",
    "- Network context is descriptive and is not proof of private relationships or common identity.",
    "- Unresolved claims and provider coverage gaps are not relabeled as confirmed fraud.",
    "- Human review remains distinct from automated evidence aggregation.",
    "",
  ].join("\n");
}
