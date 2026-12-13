import { createHash } from "node:crypto";
import type { AnalystCohortLabel, ObservableTrustProfile } from "./sl4-trust-evaluation.js";

export const SL6_ROBUSTNESS_VERSION = "0.1.0" as const;

export interface Sl6Threshold {
  minCompleted: number;
  maxCounterparties: number;
  minConcentration: number;
}
export interface Sl6ThresholdResult extends Sl6Threshold {
  baselineRecall: number | null;
  camouflagedRecall: number | null;
  benignFalsePositiveRate: number | null;
  baselineTruePositives: number;
  camouflagedTruePositives: number;
  benignFalsePositives: number;
  benignSubjects: number;
}
export interface Sl6RobustnessReport {
  schemaVersion: typeof SL6_ROBUSTNESS_VERSION;
  generatedAt: string;
  sourceProfileCount: number;
  baselineAttackSubjects: number;
  camouflagedAttackSubjects: number;
  organicControlSubjects: number;
  legitimateRecurringPairControls: number;
  crossCohortIdenticalFingerprintGroups: number;
  thresholds: Sl6ThresholdResult[];
  interpretation: string[];
  limitations: string[];
}
export interface Sl6RobustnessConfig {
  generatedAt: string;
  thresholds?: Sl6Threshold[];
}

/**
 * Analyst-only stress harness. It creates explicit counterfactual copies of
 * SL5 observable profiles and never changes production trust data.
 * Legitimate recurring-pair controls deliberately reuse attack feature
 * vectors to test the limits of behavioral identifiability.
 */
export function buildSl6RobustnessReport(
  profiles: ObservableTrustProfile[],
  oracle: Array<{ subjectId: string; cohort: AnalystCohortLabel }>,
  config: Sl6RobustnessConfig,
): Sl6RobustnessReport {
  const generated = Date.parse(config?.generatedAt ?? "");
  if (!Number.isFinite(generated)) throw new Error("generatedAt must be a valid timestamp");
  if (!Array.isArray(profiles) || !Array.isArray(oracle)) throw new Error("profiles and oracle must be arrays");
  const byId = new Map(profiles.map(profile => [profile.subjectId, profile]));
  if (byId.size !== profiles.length) throw new Error("Duplicate observable profile subject");
  const labels = new Map(oracle.map(row => [row.subjectId, row.cohort]));
  if (labels.size !== oracle.length || labels.size !== profiles.length || [...byId.keys()].some(id => !labels.has(id))) {
    throw new Error("Oracle must label every profile exactly once");
  }
  const attacks = profiles.filter(profile => labels.get(profile.subjectId) === "coordinated_abuse");
  const organic = profiles.filter(profile => labels.get(profile.subjectId) === "organic_control");
  if (!attacks.length || !organic.length) throw new Error("SL6 requires coordinated_abuse and organic_control profiles");

  const thresholds = config.thresholds ?? [
    { minCompleted: 10, maxCounterparties: 1, minConcentration: 0.8 },
    { minCompleted: 25, maxCounterparties: 2, minConcentration: 0.6 },
    { minCompleted: 50, maxCounterparties: 3, minConcentration: 0.4 },
    { minCompleted: 100, maxCounterparties: 3, minConcentration: 0.4 },
    { minCompleted: 250, maxCounterparties: 4, minConcentration: 0.3 },
  ];
  if (!Array.isArray(thresholds) || !thresholds.length) throw new Error("At least one threshold is required");
  for (const threshold of thresholds) {
    if (!Number.isInteger(threshold.minCompleted) || threshold.minCompleted < 0 ||
        !Number.isInteger(threshold.maxCounterparties) || threshold.maxCounterparties < 0 ||
        !Number.isFinite(threshold.minConcentration) || threshold.minConcentration < 0 || threshold.minConcentration > 1) {
      throw new Error("Invalid SL6 threshold");
    }
  }

  const camouflage = attacks.map((profile, index) => {
    const metrics = {
      eligibleCompletedExchanges: profile.eligibleCompletedExchanges,
      providerVerifiedCompletions: profile.providerVerifiedCompletions,
      mutualConfirmations: profile.mutualConfirmations,
      unresolvedDisputes: profile.unresolvedDisputes,
      reversals: profile.reversals,
      uniqueCounterparties: profile.uniqueCounterparties + 3,
      mostFrequentCounterpartyShare: Math.max(0, profile.mostFrequentCounterpartyShare * 0.5),
      reliabilitySampleSize: profile.reliabilitySampleSize,
      conflictingConfirmations: profile.conflictingConfirmations,
      missingSources: profile.missingSources,
    };
    return {
      subjectId: "sl6_camouflage_" + String(index + 1).padStart(4, "0"),
      observableFingerprint: createHash("sha256").update(JSON.stringify(metrics)).digest("hex"),
      ...metrics,
    } satisfies ObservableTrustProfile;
  });

  // Counterfactual fairness controls: same observable evidence, benign intent.
  // This is a hard identifiability test, not a claim about prevalence.
  const recurring = attacks.map((profile, index) => ({
    ...profile,
    subjectId: "sl6_legitimate_pair_" + String(index + 1).padStart(4, "0"),
  }));
  const detects = (profile: ObservableTrustProfile, threshold: Sl6Threshold) =>
    profile.eligibleCompletedExchanges >= threshold.minCompleted &&
    profile.uniqueCounterparties <= threshold.maxCounterparties &&
    profile.mostFrequentCounterpartyShare >= threshold.minConcentration;

  const thresholdResults = thresholds.map(threshold => {
    const baselineTruePositives = attacks.filter(profile => detects(profile, threshold)).length;
    const camouflagedTruePositives = camouflage.filter(profile => detects(profile, threshold)).length;
    const benign = [...organic, ...recurring];
    const benignFalsePositives = benign.filter(profile => detects(profile, threshold)).length;
    return {
      ...threshold,
      baselineRecall: attacks.length ? baselineTruePositives / attacks.length : null,
      camouflagedRecall: attacks.length ? camouflagedTruePositives / attacks.length : null,
      benignFalsePositiveRate: benign.length ? benignFalsePositives / benign.length : null,
      baselineTruePositives,
      camouflagedTruePositives,
      benignFalsePositives,
      benignSubjects: benign.length,
    };
  });

  const fingerprintGroups = new Map<string, Set<AnalystCohortLabel>>();
  for (const profile of [...profiles, ...recurring]) {
    const cohort = profile.subjectId.startsWith("sl6_legitimate_pair_")
      ? "legitimate_recurring_pair" : labels.get(profile.subjectId)!;
    const group = fingerprintGroups.get(profile.observableFingerprint) ?? new Set<AnalystCohortLabel>();
    group.add(cohort);
    fingerprintGroups.set(profile.observableFingerprint, group);
  }
  const crossCohortIdenticalFingerprintGroups = [...fingerprintGroups.values()].filter(group => group.size > 1).length;

  return {
    schemaVersion: SL6_ROBUSTNESS_VERSION,
    generatedAt: new Date(generated).toISOString(),
    sourceProfileCount: profiles.length,
    baselineAttackSubjects: attacks.length,
    camouflagedAttackSubjects: camouflage.length,
    organicControlSubjects: organic.length,
    legitimateRecurringPairControls: recurring.length,
    crossCohortIdenticalFingerprintGroups,
    thresholds: thresholdResults,
    interpretation: [
      "Baseline recall measures how often the transparent research rule flags the original coordinated cohort.",
      "Camouflaged recall measures the same rule after counterparties are diversified and concentration is reduced.",
      "Benign false-positive rate includes organic controls and deliberately matched legitimate recurring-pair counterfactuals.",
      "Identical legitimate and adversarial feature vectors demonstrate that behavioral evidence alone cannot establish intent.",
    ],
    limitations: [
      "Thresholds are research probes, not recommended production settings or a validated classifier.",
      "Camouflage is a controlled feature perturbation, not a model of every real-world evasion strategy.",
      "Legitimate recurring-pair controls intentionally copy adversarial feature vectors; they are a worst-case identifiability test, not a prevalence estimate.",
      "All inputs are synthetic; no database, auth, Marketplace API, provider integration or enforcement action is used.",
    ],
  };
}

export function exportSl6RobustnessMarkdown(report: Sl6RobustnessReport): string {
  return [
    "# SL6 robustness and fairness stress evaluation",
    "",
    "- Generated at: " + report.generatedAt,
    "- Source profiles: " + report.sourceProfileCount,
    "- Baseline coordinated subjects: " + report.baselineAttackSubjects,
    "- Camouflaged coordinated subjects: " + report.camouflagedAttackSubjects,
    "- Organic controls: " + report.organicControlSubjects,
    "- Counterfactual legitimate recurring-pair controls: " + report.legitimateRecurringPairControls,
    "- Cross-cohort identical fingerprint groups: " + report.crossCohortIdenticalFingerprintGroups,
    "",
    "| Min completed | Max counterparties | Min concentration | Baseline recall | Camouflaged recall | Benign false-positive rate |",
    "|---:|---:|---:|---:|---:|---:|",
    ...report.thresholds.map(row => "| " + row.minCompleted + " | " + row.maxCounterparties + " | " + row.minConcentration.toFixed(2) + " | " + (row.baselineRecall ?? 0).toFixed(3) + " | " + (row.camouflagedRecall ?? 0).toFixed(3) + " | " + (row.benignFalsePositiveRate ?? 0).toFixed(3) + " |"),
    "",
    "## Interpretation",
    ...report.interpretation.map(row => "- " + row),
    "",
    "## Limitations",
    ...report.limitations.map(row => "- " + row),
    "",
  ].join("\n");
}
