import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { exportJson, exportMarkdown } from "./export.js";
import { runSimulation } from "./runner.js";
import { extractBehaviorFeatures } from "./features.js";
import { runExperimentMatrix, exportMatrixMarkdown } from "./experiment-matrix.js";
import type { AttackScenarioType } from "../../attack-library/src/index.js";
import { runParameterSearch, exportParameterSearchMarkdown } from "./parameter-search.js";
import { runLongTermSimulation, exportLongTermMarkdown } from "./long-term-simulation.js";
import { runShortTermFarmingSimulation, exportShortTermMarkdown } from "./short-term-farming.js";
import { runWaveFarmingSimulation, exportWaveFarmingMarkdown } from "./wave-farming.js";
import { runOrganicWaveControlSimulation, exportOrganicWaveControlMarkdown } from "./organic-wave-controls.js";
import { runTemporalSeparabilitySimulation, exportTemporalSeparabilityMarkdown } from "./temporal-separability.js";
import { runCombinedSignalEvaluation, exportCombinedSignalMarkdown } from "./combined-signal-evaluation.js";
import { runCohortLifecycleEvaluation, exportCohortLifecycleMarkdown } from "./cohort-lifecycle-evaluation.js";
import { runReferralGraphEvaluation, exportReferralGraphMarkdown } from "./referral-graph-evaluation.js";
import { measureReputationMaturation, exportReputationMaturationMarkdown } from "./reputation-maturation.js";
import { runMaturationStressTest, exportMaturationStressMarkdown } from "./reputation-maturation-stress.js";
import { runEvidenceQualityStudy, exportEvidenceQualityMarkdown } from "./exchange-evidence-quality.js";
import { runAdmissionPathwayStudy, exportAdmissionPathwayMarkdown } from "./admission-pathway-study.js";
import { runRecommenderAccountabilityStudy, exportRecommenderAccountabilityMarkdown } from "./recommender-accountability-study.js";
import { runModerationCohortCalibration, exportModerationCohortCalibrationMarkdown } from "./moderation-cohort-calibration.js";
import { runSignalProvenanceStudy } from "./signal-provenance.js";
import { EventRegistry } from "./event-registry.js";
import { runScenarioEvidenceEvaluation } from "./scenario-evidence-evaluation.js";
import { buildSl6RobustnessReport, exportSl6RobustnessMarkdown } from "./sl6-robustness-evaluation.js";

const args = new Map(process.argv.slice(2).map((arg) => {
  const [key, ...rest] = arg.replace(/^--/, "").split("=");
  return [key!, rest.join("=")];
}));
const numberArg = (key: string, fallback: number) => {
  const raw = args.get(key);
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`Invalid --${key}`);
  return value;
};
const asOf = args.get("as-of") ?? "2026-12-09T10:00:00.000Z";
const seed = numberArg("seed", 20261209);
const runId = args.get("run-id") ?? `local-${seed}`;
const outputDir = resolve(args.get("out") ?? "reports");
await mkdir(outputDir, { recursive: true });

if (args.has("sl6-robustness")) {
  const scenarios: AttackScenarioType[] = ["organic_control", "trusted_hub", "closed_ring", "sybil_cluster", "kyc_collusion", "repeated_pair", "distributed_network"];
  const reports = scenarios.map((scenario, index) => {
    const source = runScenarioEvidenceEvaluation({
      runId: `${runId}-${scenario}`, seed: seed + index, asOf,
      totalUsers: numberArg("users", 500), foundingUsers: numberArg("founding", 25),
      exchangeCount: numberArg("exchanges", 1200), scenario,
    });
    if (scenario === "organic_control") {
      const organicSubjects = source.analystOracle.filter(row => row.cohort === "organic_control").length;
      if (organicSubjects !== source.accountCount || source.analystOracle.some(row => row.cohort === "coordinated_abuse")) {
        throw new Error("Organic baseline must contain only organic_control subjects");
      }
      return { scenario, source, report: null, baseline: {
        accountCount: source.accountCount,
        exchangeCount: source.exchangeCount,
        organicControlSubjects: organicSubjects,
        evidenceRecordCount: source.evidenceRecordCount,
      } };
    }
    const report = buildSl6RobustnessReport(source.observableProfiles, source.analystOracle, { generatedAt: asOf });
    if (report.baselineAttackSubjects < 1 || report.organicControlSubjects < 1) {
      throw new Error(`SL6 scenario ${scenario} is missing attack or matched organic control subjects`);
    }
    return { scenario, source, report, baseline: null };
  });
  const campaign = {
    runId, generatedAt: new Date(asOf).toISOString(),
    mode: "seven-scenario-robustness-matrix",
    scenarios: reports.map(({ scenario, source, report, baseline }) => ({
      scenario, accounts: source.accountCount, exchanges: source.exchangeCount,
      attackExchanges: source.attackExchangeCount, matchedOrganicControls: source.controlExchangeCount,
      evidenceRecords: source.evidenceRecordCount, report, baseline,
    })),
  };
  const markdown = [
    "# SL6 robustness and fairness campaign", "",
    `- Run: ${runId}`,
    `- Generated at: ${campaign.generatedAt}`,
    `- Synthetic accounts per scenario: ${numberArg("users", 500)}`,
    `- Attack exchanges per adversarial scenario: ${numberArg("exchanges", 1200)}`,
    "",
    ...reports.flatMap(({ scenario, report, baseline }) => {
      if (scenario === "organic_control" && baseline) return [
        "## organic_control — pure baseline", "",
        `- Accounts: ${baseline.accountCount}`,
        `- Exchanges: ${baseline.exchangeCount}`,
        `- Organic control subjects: ${baseline.organicControlSubjects}`,
        `- Evidence records: ${baseline.evidenceRecordCount}`,
        "- No coordinated-abuse cohort is expected in this scenario.",
        "",
      ];
      if (!report) throw new Error(`Missing SL6 report for adversarial scenario ${scenario}`);
      return [
        `## ${scenario}`, "",
        `- Baseline coordinated subjects: ${report.baselineAttackSubjects}`,
        `- Organic control subjects: ${report.organicControlSubjects}`,
        `- Camouflaged attack subjects: ${report.camouflagedAttackSubjects}`,
        `- Legitimate recurring-pair counterfactuals: ${report.legitimateRecurringPairControls}`,
        `- Cross-cohort identical fingerprint groups: ${report.crossCohortIdenticalFingerprintGroups}`,
        "",
        "| Min completed | Max counterparties | Min concentration | Baseline recall | Camouflaged recall | Benign false-positive rate |",
        "|---:|---:|---:|---:|---:|---:|",
        ...report.thresholds.map(row => `| ${row.minCompleted} | ${row.maxCounterparties} | ${row.minConcentration.toFixed(2)} | ${(row.baselineRecall ?? 0).toFixed(3)} | ${(row.camouflagedRecall ?? 0).toFixed(3)} | ${(row.benignFalsePositiveRate ?? 0).toFixed(3)} |`),
        "",
        ...report.interpretation.map(row => `- ${row}`), "",
      ];
    }),
    "## Safety and limitations", "",
    "- Synthetic local-only research; no Neon, auth, Marketplace or provider integration.",
    "- The pure organic baseline is reported separately and is not relabeled as an attack cohort.",
    "- Thresholds are probes, not a validated classifier or production policy.",
    "- Identical observable histories cannot establish intent.",
    "",
  ].join("\n");
  await writeFile(resolve(outputDir, `${runId}.sl6-robustness.json`), JSON.stringify(campaign, null, 2) + "\n", "utf8");
  await writeFile(resolve(outputDir, `${runId}.sl6-robustness.md`), markdown, "utf8");
  process.stdout.write(JSON.stringify({
    runId,
    scenarios: reports.map(({ scenario, report, baseline }) => scenario === "organic_control" ? ({
      scenario, baseline: true, organicControlSubjects: baseline!.organicControlSubjects,
    }) : ({
      scenario,
      baselineAttackSubjects: report!.baselineAttackSubjects,
      camouflagedAttackSubjects: report!.camouflagedAttackSubjects,
      recurringPairControls: report!.legitimateRecurringPairControls,
      fingerprintCollisions: report!.crossCohortIdenticalFingerprintGroups,
      thresholds: report!.thresholds,
    })),
  }, null, 2) + "\n");
} else if (args.has("evidence-matrix") || args.has("evidence-scenario")) {
  const scenarios: AttackScenarioType[] = args.has("evidence-matrix")
    ? ["organic_control", "trusted_hub", "closed_ring", "sybil_cluster", "kyc_collusion", "repeated_pair", "distributed_network"]
    : [(args.get("evidence-scenario") ?? "organic_control") as AttackScenarioType];
  const reports = scenarios.map((scenario, index) => runScenarioEvidenceEvaluation({
    runId: scenarios.length === 1 ? runId : `${runId}-${scenario}`,
    seed: seed + index,
    asOf,
    totalUsers: numberArg("users", 500),
    foundingUsers: numberArg("founding", 25),
    exchangeCount: numberArg("exchanges", 1200),
    scenario,
  }));
  const campaign = {
    runId,
    generatedAt: new Date(asOf).toISOString(),
    mode: scenarios.length === 1 ? "single" : "matrix",
    scenarios: reports.map(result => ({
      runId: result.runId,
      scenario: result.scenario,
      accountCount: result.accountCount,
      exchangeCount: result.exchangeCount,
      evidenceRecordCount: result.evidenceRecordCount,
      report: result.report,
    })),
  };
  const markdown = [
    "# SL5 scenario-to-evidence campaign",
    "",
    `- Run: ${runId}`,
    `- Generated at: ${campaign.generatedAt}`,
    `- Mode: ${campaign.mode}`,
    "",
    ...reports.flatMap(result => [
      `## ${result.scenario}`,
      "",
      `- Accounts: ${result.accountCount}`,
      `- Exchanges generated: ${result.exchangeCount}`,
      `- Evidence records: ${result.evidenceRecordCount}`,
      `- Cross-cohort indistinguishable fingerprint groups: ${result.report.identifiability.crossCohortIndistinguishableGroups}`,
      "",
      "| Cohort | Subjects | Mean completed | Mean counterparties | Mean concentration | Conflicts | Missing sources |",
      "|---|---:|---:|---:|---:|---:|---:|",
      ...result.report.cohortSummaries.map(row =>
        `| ${row.cohort} | ${row.subjects} | ${row.meanEligibleCompletions.toFixed(2)} | ${row.meanUniqueCounterparties.toFixed(2)} | ${row.meanCounterpartyConcentration.toFixed(3)} | ${row.subjectsWithConflicts} | ${row.subjectsWithMissingSources} |`),
      "",
      result.report.identifiability.conclusion,
      "",
    ]),
    "## Interpretation limits",
    "",
    "- Cohort labels are analyst-only and are joined after evidence derivation.",
    "- Mutual confirmations are simulated; no provider verification is fabricated.",
    "- This is descriptive cohort evaluation, not a validated fraud classifier.",
    "- No scores, restrictions, KYC triggers or enforcement decisions are produced.",
    "",
  ].join("\\n");
  await writeFile(resolve(outputDir, `${runId}.sl5-scenario-evidence.json`), JSON.stringify(campaign, null, 2) + "\\n", "utf8");
  await writeFile(resolve(outputDir, `${runId}.sl5-scenario-evidence.md`), markdown, "utf8");
  process.stdout.write(JSON.stringify({
    runId,
    scenarios: reports.map(result => ({
      scenario: result.scenario,
      accounts: result.accountCount,
      exchanges: result.exchangeCount,
      evidenceRecords: result.evidenceRecordCount,
      crossCohortIndistinguishableGroups: result.report.identifiability.crossCohortIndistinguishableGroups,
      cohorts: result.report.cohortSummaries.map(row => ({ cohort: row.cohort, subjects: row.subjects })),
    })),
  }, null, 2) + "\\n");
} else if (args.has("event-registry")) {
  let sequence = 0;
  const registry = new EventRegistry({ idFactory: () => "study-event-" + (++sequence), clock: () => "2026-12-09T10:00:00.000Z" });
  const payload = { subjectId: "account-early-1", eventType: "exchange.created", eventVersion: 1, occurredAt: "2026-12-09T09:00:00.000Z", source: "provider" as const, sourceRecordId: "provider-exchange-1", idempotencyKey: "delivery-1", payloadDigest: "sha256:fixture" };
  const first = registry.ingest(payload); const retry = registry.ingest(payload);
  const report = { runId, eventCount: registry.size, firstInserted: first.inserted, retryInserted: retry.inserted, sameEventId: first.event.eventId === retry.event.eventId };
  await writeFile(resolve(outputDir, `${runId}.event-registry.json`), JSON.stringify(report, null, 2) + "\n", "utf8");
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
} else if (args.has("signal-provenance")) {
  const report = runSignalProvenanceStudy(runId);
  await writeFile(resolve(outputDir, `${runId}.signal-provenance.json`), JSON.stringify(report, null, 2) + "\n", "utf8");
  process.stdout.write(JSON.stringify({ runId, cases: report.cases.map(row => ({ id: row.id, expected: row.expectedIndependentSignals, actual: row.result.distinctRiskSignals, passed: row.passed })) }, null, 2) + "\n");
} else if (args.has("moderation-cohorts")) {
  const report = runModerationCohortCalibration(runId);
  await writeFile(resolve(outputDir, `${runId}.moderation-cohorts.json`), JSON.stringify(report, null, 2) + "\n", "utf8");
  await writeFile(resolve(outputDir, `${runId}.moderation-cohorts.md`), exportModerationCohortCalibrationMarkdown(report), "utf8");
  process.stdout.write(JSON.stringify({ runId, summaries: report.summaries }, null, 2) + "\n");
} else if (args.has("recommender-accountability")) {
  const report = runRecommenderAccountabilityStudy(asOf);
  await writeFile(resolve(outputDir, `${runId}.recommender-accountability.json`), JSON.stringify(report, null, 2) + "\n", "utf8");
  await writeFile(resolve(outputDir, `${runId}.recommender-accountability.md`), exportRecommenderAccountabilityMarkdown(report), "utf8");
  process.stdout.write(JSON.stringify({ runId, results: report.results }, null, 2) + "\n");
} else if (args.has("admission-pathways")) {
  const report = runAdmissionPathwayStudy(asOf);
  await writeFile(resolve(outputDir, `${runId}.admission-pathways.json`), JSON.stringify(report, null, 2) + "\n", "utf8");
  await writeFile(resolve(outputDir, `${runId}.admission-pathways.md`), exportAdmissionPathwayMarkdown(report), "utf8");
  process.stdout.write(JSON.stringify({ runId, results: report.results }, null, 2) + "\n");
} else if (args.has("evidence-quality")) {
  const report = runEvidenceQualityStudy(asOf);
  await writeFile(resolve(outputDir, `${runId}.evidence-quality.json`), JSON.stringify(report, null, 2) + "\n", "utf8");
  await writeFile(resolve(outputDir, `${runId}.evidence-quality.md`), exportEvidenceQualityMarkdown(report), "utf8");
  process.stdout.write(JSON.stringify({ runId, rows: report.rows.length, matchedComparisons: report.matchedComparisons }, null, 2) + "\n");
} else if (args.has("maturation-stress")) {
  const report = runMaturationStressTest(asOf);
  await writeFile(resolve(outputDir, `${runId}.maturation-stress.json`), JSON.stringify(report, null, 2) + "\n", "utf8");
  await writeFile(resolve(outputDir, `${runId}.maturation-stress.md`), exportMaturationStressMarkdown(report), "utf8");
  process.stdout.write(JSON.stringify({ runId, rows: report.rows.length, comparisons: report.matchedComparisons }, null, 2) + "\n");
} else if (args.has("reputation-maturation")) {
  const asOfDate = new Date(asOf);
  const day = 86_400_000;
  const accounts = Array.from({ length: 12 }, (_, i) => ({
    id: `maturation_${i}`, kind: "newcomer" as const,
    createdAt: new Date(asOfDate.getTime() - (i < 6 ? 120 : 3) * day).toISOString(),
    verification: "email" as const, archetype: "steady" as const, cohort: "ordinary" as const,
    activityStartedAt: null, completedExchangeCount: 0, uniquePartnerCount: 0,
  }));
  const exchanges = [];
  for (let i = 0; i < 8; i++) {
    for (let j = 0; j < 6; j++) {
      const a = accounts[j]!, b = accounts[(j + 1) % 6]!;
      exchanges.push({ id: `mature_exchange_${i}_${j}`, participantA: a.id, participantB: b.id,
        initiatorId: a.id, createdAt: new Date(asOfDate.getTime() - (90 - i * 10) * day).toISOString(),
        status: "completed" as const, outcome: "success" as const });
    }
  }
  for (let j = 6; j < 12; j++) {
    exchanges.push({ id: `new_exchange_${j}`, participantA: accounts[j]!.id, participantB: accounts[0]!.id,
      initiatorId: accounts[j]!.id, createdAt: new Date(asOfDate.getTime() - 1 * day).toISOString(),
      status: "completed" as const, outcome: "success" as const });
  }
  const referrals = accounts.slice(1).map((account, i) => ({
    inviterAccountId: accounts[0]!.id, inviteeAccountId: account.id,
    invitedAt: new Date(Date.parse(account.createdAt) + day).toISOString(),
  }));
  const report = measureReputationMaturation(accounts, exchanges, asOf, referrals);
  await writeFile(resolve(outputDir, `${runId}.reputation-maturation.json`), JSON.stringify(report, null, 2) + "\n", "utf8");
  await writeFile(resolve(outputDir, `${runId}.reputation-maturation.md`), exportReputationMaturationMarkdown(report), "utf8");
  const stageCounts = report.accounts.reduce<Record<string, number>>((acc, row) => { acc[row.stage] = (acc[row.stage] ?? 0) + 1; return acc; }, {});
  process.stdout.write(JSON.stringify({ runId, totals: report.totals, stages: stageCounts, referralContext: report.referralContext }, null, 2) + "\n");
} else if (args.has("referral-graph")) {
  const report = runReferralGraphEvaluation({ runId, seeds: (args.get("seeds") ?? "20261209,20261210,20261211").split(",").map(Number), asOf });
  await writeFile(resolve(outputDir, `${runId}.referral-graph.json`), JSON.stringify(report, null, 2) + "\n", "utf8");
  await writeFile(resolve(outputDir, `${runId}.referral-graph.md`), exportReferralGraphMarkdown(report), "utf8");
  process.stdout.write(JSON.stringify({ runId: report.runId, comparisons: report.comparisons.length, summaries: report.summaries }, null, 2) + "\n");
} else if (args.has("cohort-lifecycle")) {
  const report = runCohortLifecycleEvaluation({ runId, seeds: (args.get("seeds") ?? "20261209,20261210,20261211").split(",").map(Number), asOf });
  await writeFile(resolve(outputDir, runId + ".cohort-lifecycle.json"), JSON.stringify(report, null, 2) + "\n", "utf8");
  await writeFile(resolve(outputDir, runId + ".cohort-lifecycle.md"), exportCohortLifecycleMarkdown(report), "utf8");
  process.stdout.write(JSON.stringify({ runId: report.runId, comparisons: report.comparisons.length, summaries: report.summaries }, null, 2) + "\n");
} else if (args.has("combined-signals")) {
  const report = runCombinedSignalEvaluation({ runId, seeds: (args.get("seeds") ?? "20261209,20261210,20261211").split(",").map(Number), asOf });
  await writeFile(resolve(outputDir, `${runId}.combined-signals.json`), JSON.stringify(report, null, 2) + "\n", "utf8");
  await writeFile(resolve(outputDir, `${runId}.combined-signals.md`), exportCombinedSignalMarkdown(report), "utf8");
  process.stdout.write(JSON.stringify({ runId: report.runId, pairs: report.pairCount, summaries: report.summaries }, null, 2) + "\n");
} else if (args.has("temporal-separability")) {
  const report = runTemporalSeparabilitySimulation({
    runId, seeds: (args.get("seeds") ?? "20261209,20261210,20261211").split(",").map(Number), asOf,
  });
  await writeFile(resolve(outputDir, `${runId}.temporal-separability.json`), JSON.stringify(report, null, 2) + "\n", "utf8");
  await writeFile(resolve(outputDir, `${runId}.temporal-separability.md`), exportTemporalSeparabilityMarkdown(report), "utf8");
  process.stdout.write(JSON.stringify({ runId: report.runId, pairs: report.pairCount, exactMatches: report.exactMatchCount, exactMatchRate: report.exactMatchRate }, null, 2) + "\n");
} else if (args.has("organic-waves")) {
  const report = runOrganicWaveControlSimulation({
    runId, seeds: (args.get("seeds") ?? "20261209,20261210,20261211").split(",").map(Number), asOf,
    horizonDays: numberArg("horizon", 90),
  });
  await writeFile(resolve(outputDir, `${runId}.organic-waves.json`), JSON.stringify(report, null, 2) + "\n", "utf8");
  await writeFile(resolve(outputDir, `${runId}.organic-waves.md`), exportOrganicWaveControlMarkdown(report), "utf8");
  process.stdout.write(JSON.stringify({ runId: report.runId, rows: report.rows.length, seeds: report.seeds }, null, 2) + "\n");
} else if (args.has("waves")) {
  const report = runWaveFarmingSimulation({
    runId, seeds: (args.get("seeds") ?? "20261209,20261210,20261211").split(",").map(Number), asOf,
    horizonDays: numberArg("horizon", 90),
  });
  await writeFile(resolve(outputDir, `${runId}.waves.json`), JSON.stringify(report, null, 2) + "\n", "utf8");
  await writeFile(resolve(outputDir, `${runId}.waves.md`), exportWaveFarmingMarkdown(report), "utf8");
  process.stdout.write(JSON.stringify({ runId: report.runId, rows: report.rows.length, seeds: report.seeds }, null, 2) + "\n");
} else if (args.has("short-term")) {
  const report = runShortTermFarmingSimulation({
    runId, seeds: (args.get("seeds") ?? "20261209,20261210,20261211").split(",").map(Number),
    totalUsers: numberArg("users", 100), foundingUsers: numberArg("founding", 12), asOf,
  });
  await writeFile(resolve(outputDir, `${runId}.short-term.json`), JSON.stringify(report, null, 2) + "\n", "utf8");
  await writeFile(resolve(outputDir, `${runId}.short-term.md`), exportShortTermMarkdown(report), "utf8");
  process.stdout.write(JSON.stringify({ runId: report.runId, rows: report.rows.length, seeds: report.seeds }, null, 2) + "\n");
} else if (args.has("long-term")) {
  const report = runLongTermSimulation({
    runId, seeds: (args.get("seeds") ?? "20261209,20261210,20261211").split(",").map(Number),
    horizonsDays: (args.get("horizons") ?? "90,180,365").split(",").map(Number),
    totalUsers: numberArg("users", 240), foundingUsers: numberArg("founding", 12),
    exchangesPerAttack: numberArg("exchanges", 240), asOf,
  });
  await writeFile(resolve(outputDir, `${runId}.long-term.json`), JSON.stringify(report, null, 2) + "\n", "utf8");
  await writeFile(resolve(outputDir, `${runId}.long-term.md`), exportLongTermMarkdown(report), "utf8");
  process.stdout.write(JSON.stringify({ runId: report.runId, rows: report.rows.length, horizons: report.horizonsDays }, null, 2) + "\n");
} else if (args.has("red-team")) {
  const report = runParameterSearch({
    runId, seeds: (args.get("seeds") ?? "20261209,20261210,20261211").split(",").map(Number),
    totalUsers: numberArg("users", 240), foundingUsers: numberArg("founding", 12),
    exchangesToGenerate: numberArg("exchanges", 240), asOf,
  });
  await writeFile(resolve(outputDir, `${runId}.red-team.json`), JSON.stringify(report, null, 2) + "\n", "utf8");
  await writeFile(resolve(outputDir, `${runId}.red-team.md`), exportParameterSearchMarkdown(report), "utf8");
  process.stdout.write(JSON.stringify({ runId: report.runId, policies: [...new Set(report.rows.map(row => row.policyId))], scenarios: report.scenarios, rows: report.rows.length }, null, 2) + "\n");
} else if (args.has("matrix")) {
  const matrix = runExperimentMatrix({
    runId, seed, totalUsers: numberArg("users", 500), foundingUsers: numberArg("founding", 25),
    exchangesToGenerate: numberArg("exchanges", 1200), asOf,
  });
  await writeFile(resolve(outputDir, `${runId}.json`), JSON.stringify(matrix, null, 2) + "\n", "utf8");
  await writeFile(resolve(outputDir, `${runId}.md`), exportMatrixMarkdown(matrix), "utf8");
  process.stdout.write(`${JSON.stringify({ matrixId: matrix.matrixId, scenarios: matrix.rows.length, rows: matrix.rows.map(r => ({ scenario: r.scenario, users: r.summary.users, exchanges: r.summary.exchanges, components: r.network.connectedComponents, largestComponentShare: r.network.largestComponentShare, clustering: r.network.averageLocalClustering, repeatedExchangeShare: r.network.repeatedExchangeShare, topAccountExchangeShare: r.network.topAccountExchangeShare })) }, null, 2)}\n`);
} else {
  const scenario = args.get("scenario") as AttackScenarioType | undefined;
  const result = runSimulation({
    runId, seed, totalUsers: numberArg("users", 500),
    foundingUsers: numberArg("founding", 25), exchangesToGenerate: numberArg("exchanges", 1200),
    asOf, ...(scenario ? { scenario } : {}),
  });
  await writeFile(resolve(outputDir, `${runId}.json`), exportJson(result), "utf8");
  await writeFile(resolve(outputDir, `${runId}.md`), exportMarkdown(result), "utf8");
  const features = extractBehaviorFeatures(result.population.accounts, result.exchanges, asOf);
  await writeFile(resolve(outputDir, `${runId}.features.json`), JSON.stringify(features, null, 2) + "\n", "utf8");
  process.stdout.write(`${JSON.stringify({ ...result.summary, scenario: result.oracle?.scenario ?? "organic_random_baseline" }, null, 2)}\n`);
}
