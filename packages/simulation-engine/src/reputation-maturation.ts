import type { SyntheticAccount, SyntheticExchange } from "../../domain/src/types.js";

export const REPUTATION_MATURATION_VERSION = "1.0.0";
const DAY = 86_400_000;
const RECENT_WINDOW_DAYS = 30;

export type MaturityStage = "none" | "provisional" | "developing" | "established" | "mature";
export interface MaturitySnapshot {
  accountId: string;
  stage: MaturityStage;
  influenceWeight: number;
  accountAgeDays: number;
  completedExchanges: number;
  completedExchangesLast30d: number;
  daysSinceFirstCompletedExchange: number | null;
}
export interface MaturationContribution {
  exchangeId: string;
  at: string;
  sourceAccountId: string;
  recipientAccountId: string;
  sourceStageAtExchangeStart: MaturityStage;
  influenceWeight: number;
}
export interface MaturationReport {
  schemaVersion: typeof REPUTATION_MATURATION_VERSION;
  reportType: "direct_activity_reputation_maturation";
  asOf: string;
  parameters: {
    recentWindowDays: 30;
    stages: Array<{ stage: MaturityStage; minCompletedExchanges: number; minAccountActivityAgeDays: number; minRecent30dExchanges: number; influenceWeight: number }>;
  };
  totals: {
    completedExchanges: number;
    directionalContributions: number;
    totalMaturedInfluence: number;
    meanInfluencePerDirectionalContribution: number;
  };
  accounts: MaturitySnapshot[];
  contributions: MaturationContribution[];
  referralContext: {
    attributedAccounts: number;
    referredAccountShare: number;
    meanInfluenceToReferredAccounts: number;
    meanInfluenceToNonReferredAccounts: number;
  };
  safeguards: {
    invitationDoesNotAddReputation: true;
    incomingInfluenceNeverPropagates: true;
    onlyPriorSuccessfulCompletedExchangesCount: true;
    accountAgeAloneDoesNotMatureInfluence: true;
    noClassifierThresholdOrEnforcement: true;
    noProductionPolicySelected: true;
  };
  limitations: string[];
}

const STAGES = [
  { stage: "mature" as const, minCompletedExchanges: 8, minAccountActivityAgeDays: 90, minRecent30dExchanges: 2, influenceWeight: 1 },
  { stage: "established" as const, minCompletedExchanges: 4, minAccountActivityAgeDays: 30, minRecent30dExchanges: 1, influenceWeight: 0.7 },
  { stage: "developing" as const, minCompletedExchanges: 2, minAccountActivityAgeDays: 7, minRecent30dExchanges: 1, influenceWeight: 0.4 },
  { stage: "provisional" as const, minCompletedExchanges: 1, minAccountActivityAgeDays: 0, minRecent30dExchanges: 0, influenceWeight: 0.2 },
] as const;
const iso = (ms: number) => new Date(ms).toISOString();

function validateInputs(accounts: SyntheticAccount[], exchanges: SyntheticExchange[], asOf: number): void {
  const ids = new Set(accounts.map(account => account.id));
  if (ids.size !== accounts.length) throw new Error("Duplicate account ids");
  for (const account of accounts) {
    if (!Number.isFinite(Date.parse(account.createdAt)) || Date.parse(account.createdAt) > asOf) throw new Error(`Invalid account creation timestamp: ${account.id}`);
  }
  const exchangeIds = new Set<string>();
  for (const exchange of exchanges) {
    if (exchangeIds.has(exchange.id)) throw new Error(`Duplicate exchange id: ${exchange.id}`);
    exchangeIds.add(exchange.id);
    if (!ids.has(exchange.participantA) || !ids.has(exchange.participantB)) throw new Error(`Unknown account in exchange ${exchange.id}`);
    if (exchange.participantA === exchange.participantB) throw new Error("Self-exchanges are not valid");
    if (!Number.isFinite(Date.parse(exchange.createdAt))) throw new Error(`Invalid exchange timestamp: ${exchange.id}`);
  }
}

function snapshot(account: SyntheticAccount, history: SyntheticExchange[], at: number): MaturitySnapshot {
  const successful = history.filter(exchange =>
    exchange.status === "completed" && exchange.outcome === "success" &&
    Date.parse(exchange.createdAt) < at
  ).sort((a,b) => Date.parse(a.createdAt)-Date.parse(b.createdAt));
  const recent = successful.filter(exchange => Date.parse(exchange.createdAt) >= at - RECENT_WINDOW_DAYS * DAY);
  const firstAt = successful.length ? Date.parse(successful[0]!.createdAt) : null;
  const activityAge = firstAt === null ? null : (at-firstAt)/DAY;
  const selected = STAGES.find(stage =>
    successful.length >= stage.minCompletedExchanges &&
    (activityAge ?? -1) >= stage.minAccountActivityAgeDays &&
    recent.length >= stage.minRecent30dExchanges
  );
  const accountAgeDays = Math.max(0, (at-Date.parse(account.createdAt))/DAY);
  return {
    accountId: account.id,
    stage: selected?.stage ?? "none",
    influenceWeight: selected?.influenceWeight ?? 0,
    accountAgeDays,
    completedExchanges: successful.length,
    completedExchangesLast30d: recent.length,
    daysSinceFirstCompletedExchange: activityAge,
  };
}

/**
 * Scenario-only maturation experiment. A source's contribution is calculated
 * from its own prior successful completed exchanges at exchange start. Referral
 * attribution is used only to segment the final report, never to change weight.
 */
export function measureReputationMaturation(
  accounts: SyntheticAccount[],
  exchanges: SyntheticExchange[],
  asOf: string,
  referrals: Array<{ inviterAccountId: string; inviteeAccountId: string; invitedAt: string }> = [],
): MaturationReport {
  const now = Date.parse(asOf);
  if (!Number.isFinite(now)) throw new Error("Invalid asOf timestamp");
  validateInputs(accounts, exchanges, now);
  const accountById = new Map(accounts.map(account => [account.id, account]));
  const referralParents = new Map<string,string>();
  for (const edge of referrals) {
    if (!accountById.has(edge.inviterAccountId) || !accountById.has(edge.inviteeAccountId)) throw new Error("Referral edge references an unknown account");
    if (edge.inviterAccountId === edge.inviteeAccountId || referralParents.has(edge.inviteeAccountId)) throw new Error("Invalid or duplicate referral parent");
    const invitedAt = Date.parse(edge.invitedAt);
    if (!Number.isFinite(invitedAt) || invitedAt > now || invitedAt < Date.parse(accountById.get(edge.inviterAccountId)!.createdAt) || invitedAt < Date.parse(accountById.get(edge.inviteeAccountId)!.createdAt)) throw new Error("Invalid referral timestamp");
    referralParents.set(edge.inviteeAccountId, edge.inviterAccountId);
  }
  const history: SyntheticExchange[] = [];
  const contributions: MaturationContribution[] = [];
  const ordered = [...exchanges].sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt)||a.id.localeCompare(b.id));
  for (const exchange of ordered) {
    const at = Date.parse(exchange.createdAt);
    if (at > now || exchange.status !== "completed" || exchange.outcome !== "success") continue;
    const a = snapshot(accountById.get(exchange.participantA)!, history.filter(row => row.participantA === exchange.participantA || row.participantB === exchange.participantA), at);
    const b = snapshot(accountById.get(exchange.participantB)!, history.filter(row => row.participantA === exchange.participantB || row.participantB === exchange.participantB), at);
    contributions.push({ exchangeId: exchange.id, at: exchange.createdAt, sourceAccountId: exchange.participantA, recipientAccountId: exchange.participantB, sourceStageAtExchangeStart: a.stage, influenceWeight: a.influenceWeight });
    contributions.push({ exchangeId: exchange.id, at: exchange.createdAt, sourceAccountId: exchange.participantB, recipientAccountId: exchange.participantA, sourceStageAtExchangeStart: b.stage, influenceWeight: b.influenceWeight });
    history.push(exchange);
  }
  const accountsAtAsOf = accounts.map(account => snapshot(account, history.filter(row => row.participantA === account.id || row.participantB === account.id), now)).sort((a,b)=>a.accountId.localeCompare(b.accountId));
  const total = contributions.reduce((sum,row)=>sum+row.influenceWeight,0);
  const referredIds = new Set(referralParents.keys());
  const referredContribs = contributions.filter(row=>referredIds.has(row.recipientAccountId));
  const nonReferredContribs = contributions.filter(row=>!referredIds.has(row.recipientAccountId));
  const mean = (rows: MaturationContribution[]) => rows.length ? rows.reduce((sum,row)=>sum+row.influenceWeight,0)/rows.length : 0;
  return {
    schemaVersion: REPUTATION_MATURATION_VERSION,
    reportType: "direct_activity_reputation_maturation",
    asOf: new Date(now).toISOString(),
    parameters: { recentWindowDays: RECENT_WINDOW_DAYS, stages: [...STAGES].reverse().map(stage=>({...stage})) },
    totals: { completedExchanges: history.length, directionalContributions: contributions.length, totalMaturedInfluence: total, meanInfluencePerDirectionalContribution: contributions.length ? total/contributions.length : 0 },
    accounts: accountsAtAsOf,
    contributions,
    referralContext: {
      attributedAccounts: referredIds.size,
      referredAccountShare: accounts.length ? referredIds.size/accounts.length : 0,
      meanInfluenceToReferredAccounts: mean(referredContribs),
      meanInfluenceToNonReferredAccounts: mean(nonReferredContribs),
    },
    safeguards: {
      invitationDoesNotAddReputation: true,
      incomingInfluenceNeverPropagates: true,
      onlyPriorSuccessfulCompletedExchangesCount: true,
      accountAgeAloneDoesNotMatureInfluence: true,
      noClassifierThresholdOrEnforcement: true,
      noProductionPolicySelected: true,
    },
    limitations: [
      "Stage weights and activity requirements are experimental parameters, not a selected production reputation policy.",
      "A referral edge is attribution context only; it contributes zero reputation and never multiplies or discounts exchange influence.",
      "Maturity depends on the account's own prior successful completed exchanges, elapsed time since first activity and recent direct activity; it does not prove honesty or prevent collusion.",
      "No incoming reputation or influence is propagated through referral or exchange chains.",
      "The simulator does not model disputed-resolution accuracy, fake completion evidence, account takeover, incentives or economic profitability.",
      "No classifier, risk score, threshold, KYC escalation, reputation penalty, influence cap, moderation or ban is introduced.",
    ],
  };
}

export function exportReputationMaturationMarkdown(report: MaturationReport): string {
  const stages = ["none","provisional","developing","established","mature"] as const;
  const counts = stages.map(stage=>({stage,count:report.accounts.filter(account=>account.stage===stage).length}));
  return [
    "# Direct-activity reputation maturation",
    "",
    "- As of: "+report.asOf,
    "- Completed exchanges: "+report.totals.completedExchanges,
    "- Directional contributions: "+report.totals.directionalContributions,
    "- Mean influence per contribution: "+report.totals.meanInfluencePerDirectionalContribution.toFixed(3),
    "",
    "| Stage | Accounts | Experimental influence weight |",
    "|---|---:|---:|",
    ...counts.map(row=>`| ${row.stage} | ${row.count} | ${report.parameters.stages.find(stage=>stage.stage===row.stage)?.influenceWeight ?? 0} |`),
    "",
    "## Referral context (descriptive only)",
    "- Accounts with an attributed inviter: "+report.referralContext.attributedAccounts,
    "- Mean contribution to referred accounts: "+report.referralContext.meanInfluenceToReferredAccounts.toFixed(3),
    "- Mean contribution to non-referred accounts: "+report.referralContext.meanInfluenceToNonReferredAccounts.toFixed(3),
    "- Invitation attribution does not change any maturity stage or contribution weight.",
    "",
    "## Safeguards and limitations",
    ...report.limitations.map(item=>"- "+item),
    "",
  ].join("\n");
}
