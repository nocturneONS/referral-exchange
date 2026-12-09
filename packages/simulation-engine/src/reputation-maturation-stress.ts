import type { SyntheticAccount, SyntheticExchange } from "../../domain/src/types.js";
import { measureReputationMaturation, type MaturityStage } from "./reputation-maturation.js";

const DAY = 86_400_000;
export const MATURATION_STRESS_VERSION = "1.0.0";

export interface MaturationStressRow {
  scenario: string;
  cohort: string;
  accountCount: number;
  completedExchanges: number;
  stageCounts: Record<MaturityStage, number>;
  meanInfluenceWeight: number;
  matureAccountShare: number;
  meanCompletedExchangesPerAccount: number;
  meanRecent30dExchangesPerAccount: number;
}
export interface MaturationStressReport {
  schemaVersion: typeof MATURATION_STRESS_VERSION;
  reportType: "reputation_maturation_adversarial_stress";
  asOf: string;
  rows: MaturationStressRow[];
  matchedComparisons: Array<{
    scenario: string;
    leftCohort: string;
    rightCohort: string;
    maturityVectorsIdentical: boolean;
    meanInfluenceWeightDelta: number;
    interpretation: string;
  }>;
  safeguards: {
    incomingInfluenceDoesNotPropagate: true;
    inviterReputationDoesNotTransfer: true;
    labelsAreEvaluationOnly: true;
    noProductionPolicySelected: true;
    noAutomaticEnforcement: true;
  };
  limitations: string[];
}

function makeAccount(id: string, createdAt: number): SyntheticAccount {
  return {
    id, kind: "newcomer", createdAt: new Date(createdAt).toISOString(),
    verification: "email", archetype: "steady", cohort: "ordinary",
    activityStartedAt: null, completedExchangeCount: 0, uniquePartnerCount: 0,
  };
}
function makeExchange(id: string, a: string, b: string, at: number): SyntheticExchange {
  return {
    id, participantA: a, participantB: b, initiatorId: a,
    createdAt: new Date(at).toISOString(), status: "completed", outcome: "success",
  };
}
function addPairSchedule(
  exchanges: SyntheticExchange[], prefix: string, a: string, b: string, asOf: number,
): void {
  // Eight older completed exchanges and two recent ones, all on the same pair.
  const offsets = [100, 90, 80, 70, 60, 50, 40, 35, 10, 2];
  offsets.forEach((days, index) => exchanges.push(makeExchange(
    `${prefix}_${index}`, a, b, asOf - days * DAY,
  )));
}
function summarize(
  scenario: string, cohort: string, focusIds: string[],
  accounts: SyntheticAccount[], exchanges: SyntheticExchange[], asOf: string,
): MaturationStressRow {
  const report = measureReputationMaturation(accounts, exchanges, asOf);
  const selected = report.accounts.filter(row => focusIds.includes(row.accountId));
  const stageCounts: Record<MaturityStage, number> = {
    none: 0, provisional: 0, developing: 0, established: 0, mature: 0,
  };
  selected.forEach(row => stageCounts[row.stage]++);
  const focusExchanges = exchanges.filter(exchange =>
    focusIds.includes(exchange.participantA) || focusIds.includes(exchange.participantB)
  );
  return {
    scenario, cohort, accountCount: selected.length,
    completedExchanges: focusExchanges.length,
    stageCounts,
    meanInfluenceWeight: selected.length ? selected.reduce((sum,row)=>sum+row.influenceWeight,0)/selected.length : 0,
    matureAccountShare: selected.length ? stageCounts.mature/selected.length : 0,
    meanCompletedExchangesPerAccount: selected.length ? selected.reduce((sum,row)=>sum+row.completedExchanges,0)/selected.length : 0,
    meanRecent30dExchangesPerAccount: selected.length ? selected.reduce((sum,row)=>sum+row.completedExchangesLast30d,0)/selected.length : 0,
  };
}
function maturityVector(row: MaturationStressRow): string {
  return JSON.stringify({stageCounts:row.stageCounts,meanInfluenceWeight:row.meanInfluenceWeight,meanCompletedExchangesPerAccount:row.meanCompletedExchangesPerAccount,meanRecent30dExchangesPerAccount:row.meanRecent30dExchangesPerAccount});
}

/** Adversarial stress cases for the experimental direct-activity maturity model. */
export function runMaturationStressTest(asOf: string): MaturationStressReport {
  const now = Date.parse(asOf);
  if (!Number.isFinite(now)) throw new Error("Invalid asOf timestamp");
  const rows: MaturationStressRow[] = [];
  const comparisons: MaturationStressReport["matchedComparisons"] = [];

  // Repeated-pair ring versus ordinary broad-partner users: same count and cadence.
  {
    const accounts: SyntheticAccount[] = [];
    const exchanges: SyntheticExchange[] = [];
    const attackIds = Array.from({length:6},(_,i)=>`ring_${i}`);
    const organicIds = Array.from({length:6},(_,i)=>`broad_${i}`);
    for (const id of [...attackIds,...organicIds]) accounts.push(makeAccount(id,now-120*DAY));
    const ringOffsets = [100, 90, 80, 50, 10];
    attackIds.forEach((id,i)=>ringOffsets.forEach((days,j)=>exchanges.push(makeExchange(`ring_${i}_${j}`,id,attackIds[(i+1)%attackIds.length]!,now-days*DAY))));
    organicIds.forEach((id,i)=>{
      for(let j=0;j<10;j++){
        const partnerId=`broad_partner_${i}_${j}`;
        accounts.push(makeAccount(partnerId,now-120*DAY));
        const days=[100,90,80,70,60,50,40,35,10,2][j]!;
        exchanges.push(makeExchange(`broad_${i}_${j}`,id,partnerId,now-days*DAY));
      }
    });
    const attack=summarize("repeated_pair_ring_vs_broad_organic","attack_ring",attackIds,accounts,exchanges,asOf);
    const organic=summarize("repeated_pair_ring_vs_broad_organic","organic_broad_partners",organicIds,accounts,exchanges,asOf);
    rows.push(attack,organic);
    comparisons.push({
      scenario:attack.scenario,leftCohort:attack.cohort,rightCohort:organic.cohort,
      maturityVectorsIdentical:maturityVector(attack)===maturityVector(organic),
      meanInfluenceWeightDelta:attack.meanInfluenceWeight-organic.meanInfluenceWeight,
      interpretation:"Equal completed-exchange counts and timing mature both groups despite different counterparty concentration. Maturity alone does not establish whether exchanges were genuine.",
    });
  }

  // Exact same observable exchange history under attack and honest recurring-pair labels.
  {
    const accounts: SyntheticAccount[]=[];
    const exchanges: SyntheticExchange[]=[];
    const attackIds=["repeat_attack_a","repeat_attack_b"];
    const honestIds=["repeat_honest_a","repeat_honest_b"];
    for(const id of [...attackIds,...honestIds]) accounts.push(makeAccount(id,now-120*DAY));
    addPairSchedule(exchanges,"attack_pair",attackIds[0]!,attackIds[1]!,now);
    addPairSchedule(exchanges,"honest_pair",honestIds[0]!,honestIds[1]!,now);
    const attack=summarize("identical_repeated_pair_histories","attack_label",attackIds,accounts,exchanges,asOf);
    const honest=summarize("identical_repeated_pair_histories","honest_recurring_pair",honestIds,accounts,exchanges,asOf);
    rows.push(attack,honest);
    comparisons.push({
      scenario:attack.scenario,leftCohort:attack.cohort,rightCohort:honest.cohort,
      maturityVectorsIdentical:maturityVector(attack)===maturityVector(honest),
      meanInfluenceWeightDelta:attack.meanInfluenceWeight-honest.meanInfluenceWeight,
      interpretation:"The attack-labelled and honest-labelled histories are intentionally identical. No calculation over these observables can infer intent.",
    });
  }

  // Mature inviter cannot transfer its history to referred newcomers.
  {
    const accounts: SyntheticAccount[]=[];
    const exchanges: SyntheticExchange[]=[];
    const hub=makeAccount("established_hub",now-150*DAY);
    accounts.push(hub);
    const hubPartners=Array.from({length:8},(_,i)=>makeAccount(`hub_history_${i}`,now-150*DAY));
    accounts.push(...hubPartners);
    hubPartners.forEach((partner,i)=>exchanges.push(makeExchange(`hub_old_${i}`,hub.id,partner.id,now-(110-i*10)*DAY)));
    const invitees=Array.from({length:6},(_,i)=>makeAccount(`referred_new_${i}`,now-120*DAY));
    accounts.push(...invitees);
    const referrals=invitees.map((invitee,i)=>({
      inviterAccountId:hub.id,inviteeAccountId:invitee.id,
      invitedAt:new Date(now-(20-i)*DAY).toISOString(),
    }));
    invitees.forEach((invitee,i)=>{
      exchanges.push(makeExchange(`hub_recent_${i}_a`,hub.id,invitee.id,now-10*DAY));
      exchanges.push(makeExchange(`hub_recent_${i}_b`,hub.id,invitee.id,now-2*DAY));
    });
    const report=measureReputationMaturation(accounts,exchanges,asOf,referrals);
    const hubRow=report.accounts.find(row=>row.accountId===hub.id)!;
    const referredRows=report.accounts.filter(row=>invitees.some(invitee=>invitee.id===row.accountId));
    const stageCounts:Record<MaturityStage,number>={none:0,provisional:0,developing:0,established:0,mature:0};
    referredRows.forEach(row=>stageCounts[row.stage]++);
    rows.push({
      scenario:"mature_inviter_no_reputation_transfer",cohort:"established_inviter",
      accountCount:1,completedExchanges:report.totals.completedExchanges,
      stageCounts:{none:0,provisional:0,developing:0,established:0,mature:hubRow.stage==="mature"?1:0},
      meanInfluenceWeight:hubRow.influenceWeight,matureAccountShare:hubRow.stage==="mature"?1:0,
      meanCompletedExchangesPerAccount:hubRow.completedExchanges,
      meanRecent30dExchangesPerAccount:hubRow.completedExchangesLast30d,
    });
    rows.push({
      scenario:"mature_inviter_no_reputation_transfer",cohort:"referred_newcomers",
      accountCount:referredRows.length,completedExchanges:report.totals.completedExchanges,
      stageCounts,meanInfluenceWeight:referredRows.length?referredRows.reduce((s,r)=>s+r.influenceWeight,0)/referredRows.length:0,
      matureAccountShare:referredRows.length?stageCounts.mature/referredRows.length:0,
      meanCompletedExchangesPerAccount:referredRows.length?referredRows.reduce((s,r)=>s+r.completedExchanges,0)/referredRows.length:0,
      meanRecent30dExchangesPerAccount:referredRows.length?referredRows.reduce((s,r)=>s+r.completedExchangesLast30d,0)/referredRows.length:0,
    });
    comparisons.push({
      scenario:"mature_inviter_no_reputation_transfer",leftCohort:"established_inviter",rightCohort:"referred_newcomers",
      maturityVectorsIdentical:false,meanInfluenceWeightDelta:hubRow.influenceWeight-(referredRows.reduce((s,r)=>s+r.influenceWeight,0)/referredRows.length),
      interpretation:"The inviter's own history does not propagate. Invitees earn only from their own prior successful completed exchanges.",
    });
  }

  return {
    schemaVersion:MATURATION_STRESS_VERSION,reportType:"reputation_maturation_adversarial_stress",
    asOf:new Date(now).toISOString(),rows,matchedComparisons:comparisons,
    safeguards:{
      incomingInfluenceDoesNotPropagate:true,inviterReputationDoesNotTransfer:true,
      labelsAreEvaluationOnly:true,noProductionPolicySelected:true,noAutomaticEnforcement:true,
    },
    limitations:[
      "This experiment assumes completed/successful exchange records are valid; it does not determine whether an exchange was genuine, economically meaningful or collusive.",
      "Repeated reciprocal exchanges can satisfy activity-based maturity requirements. The model therefore demonstrates a manipulable input, not a fraud detector.",
      "An honest user and an attacker with identical observable exchange histories are indistinguishable by this model.",
      "The inviter scenario checks only that reputation is not inherited; it does not establish that the inviter's own exchanges are trustworthy.",
      "No classifier, risk score, threshold, KYC escalation, reputation penalty, influence cap, moderation or ban is introduced.",
      "All cohorts and labels are synthetic evaluation fixtures, not real-world prevalence estimates.",
    ],
  };
}

export function exportMaturationStressMarkdown(report:MaturationStressReport):string {
  return [
    "# Reputation maturation adversarial stress test","",
    "- As of: "+report.asOf,
    "- Synthetic cohort rows: "+report.rows.length,
    "",
    "| Scenario | Cohort | Accounts | Mean own exchanges | Mean last-30d exchanges | Mean weight | Mature share |",
    "|---|---|---:|---:|---:|---:|---:|",
    ...report.rows.map(row=>`| ${row.scenario} | ${row.cohort} | ${row.accountCount} | ${row.meanCompletedExchangesPerAccount.toFixed(2)} | ${row.meanRecent30dExchangesPerAccount.toFixed(2)} | ${row.meanInfluenceWeight.toFixed(3)} | ${(row.matureAccountShare*100).toFixed(1)}% |`),
    "",
    "## Matched comparisons","",
    ...report.matchedComparisons.flatMap(row=>[
      `### ${row.scenario}: ${row.leftCohort} vs ${row.rightCohort}`,
      `- Maturity vectors identical: ${row.maturityVectorsIdentical}`,
      `- Mean influence-weight delta: ${row.meanInfluenceWeightDelta.toFixed(3)}`,
      "- "+row.interpretation,"",
    ]),
    "## Limitations and safeguards","",
    ...report.limitations.map(item=>"- "+item),
    "",
  ].join("\n");
}
