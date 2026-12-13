export const EVIDENCE_QUALITY_VERSION = "1.1.0";
export type EvidenceState = "unilateral_claim" | "mutual_confirmed" | "delayed_mutual_confirmed" | "unresolved_dispute" | "reversed_after_confirmation";
export interface EvidenceExchange {
  id: string; cohort: string; state: EvidenceState; startedAt: string;
  firstConfirmationAt: string | null; secondConfirmationAt: string | null;
  disputedAt: string | null; reversedAt: string | null;
}
export interface EvidenceQualityRow {
  cohort: string; exchanges: number; mutualConfirmationShare: number;
  unilateralClaimShare: number; unresolvedDisputeShare: number;
  reversalShare: number; confirmedWithoutReversalShare: number;
  medianConfirmationDelayHours: number | null;
}
export interface EvidenceQualityReport {
  schemaVersion: typeof EVIDENCE_QUALITY_VERSION;
  reportType: "exchange_evidence_quality_study"; asOf: string;
  rows: EvidenceQualityRow[];
  matchedComparisons: Array<{leftCohort:string;rightCohort:string;metricsIdentical:boolean;interpretation:string}>;
  safeguards: {noReputationPointsCalculated:true; noRiskScoreCalculated:true; noAutomaticEnforcement:true; labelsUsedOnlyForEvaluation:true};
  limitations: string[];
}
const HOUR=3_600_000;
function median(values:number[]):number|null {
  if(!values.length) return null;
  const sorted=[...values].sort((a,b)=>a-b), mid=Math.floor(sorted.length/2);
  return sorted.length%2?sorted[mid]!:(sorted[mid-1]!+sorted[mid]!)/2;
}
function metrics(exchanges:EvidenceExchange[],asOf:number):EvidenceQualityRow[] {
  const groups=new Map<string,EvidenceExchange[]>();
  for(const item of exchanges){const group=groups.get(item.cohort)??[];group.push(item);groups.set(item.cohort,group);}
  return [...groups.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([cohort,items])=>{
    const visible=items.filter(x=>Date.parse(x.startedAt)<=asOf);
    const count=visible.length||1;
    const mutual=visible.filter(x=>x.state!=="unilateral_claim");
    const delays=mutual.flatMap(x=>{
      if(!x.firstConfirmationAt||!x.secondConfirmationAt)return [];
      const start=Date.parse(x.startedAt), first=Date.parse(x.firstConfirmationAt), second=Date.parse(x.secondConfirmationAt);
      if(!Number.isFinite(start)||!Number.isFinite(first)||!Number.isFinite(second)||first>asOf||second>asOf)return [];
      return [Math.max(0,(Math.max(first,second)-start)/HOUR)];
    });
    return {
      cohort,exchanges:visible.length,
      mutualConfirmationShare:mutual.length/count,
      unilateralClaimShare:visible.filter(x=>x.state==="unilateral_claim").length/count,
      unresolvedDisputeShare:visible.filter(x=>x.state==="unresolved_dispute"&&!!x.disputedAt&&Date.parse(x.disputedAt)<=asOf).length/count,
      reversalShare:visible.filter(x=>x.state==="reversed_after_confirmation"&&!!x.reversedAt&&Date.parse(x.reversedAt)<=asOf).length/count,
      confirmedWithoutReversalShare:visible.filter(x=>x.state==="mutual_confirmed"||x.state==="delayed_mutual_confirmed").length/count,
      medianConfirmationDelayHours:median(delays),
    };
  });
}
function comparable(row:EvidenceQualityRow):string {
  return JSON.stringify({exchanges:row.exchanges,mutualConfirmationShare:row.mutualConfirmationShare,
    unilateralClaimShare:row.unilateralClaimShare,unresolvedDisputeShare:row.unresolvedDisputeShare,
    reversalShare:row.reversalShare,confirmedWithoutReversalShare:row.confirmedWithoutReversalShare,
    medianConfirmationDelayHours:row.medianConfirmationDelayHours});
}
export function runEvidenceQualityStudy(asOf:string):EvidenceQualityReport {
  const end=Date.parse(asOf); if(!Number.isFinite(end))throw new Error("Invalid asOf timestamp");
  const day=(n:number)=>new Date(end-n*24*HOUR).toISOString();
  const after=(start:string,hours:number)=>new Date(Date.parse(start)+hours*HOUR).toISOString();
  const rows:EvidenceExchange[]=[];
  const add=(cohort:string,prefix:string,state:EvidenceState,ageDays:number,delayHours:number|null,index:number)=>{
    const startedAt=day(ageDays);
    const firstConfirmationAt=state==="unilateral_claim"?null:after(startedAt,1);
    const secondConfirmationAt=state==="unilateral_claim"?null:after(startedAt,delayHours??2);
    rows.push({
      id:prefix+"_"+index,cohort,state,startedAt,
      firstConfirmationAt,secondConfirmationAt,
      disputedAt:state==="unresolved_dispute"?after(startedAt,24):null,
      reversedAt:state==="reversed_after_confirmation"?after(startedAt,36):null,
    });
  };
  const matchedStates:EvidenceState[]=["mutual_confirmed","mutual_confirmed","delayed_mutual_confirmed","unilateral_claim","unresolved_dispute","reversed_after_confirmation"];
  // Attack-labelled and honest-labelled cohorts deliberately share the exact same observable records.
  for(const [cohort,prefix] of [["rapid_reciprocal_attack","attack"],["honest_recurring_pair","honest"]] as const){
    matchedStates.forEach((state,i)=>add(cohort,prefix,state,12-i,state==="delayed_mutual_confirmed"?48:2,i));
  }
  // These additional cohorts are intentionally distinct fixtures, not copies of the matched pair.
  for(let i=0;i<6;i++)add("one_sided_claims","unilateral","unilateral_claim",12-i,null,i);
  [48,72,96,120,60,84].forEach((delay,i)=>add("delayed_confirmation","delayed","delayed_mutual_confirmed",14,delay,i));
  const disputeStates:EvidenceState[]=["unresolved_dispute","unresolved_dispute","reversed_after_confirmation","reversed_after_confirmation","mutual_confirmed","mutual_confirmed"];
  disputeStates.forEach((state,i)=>add("disputes_and_reversals","disputes",state,12-i,2,i));
  const summary=metrics(rows,end);
  const byName=new Map(summary.map(x=>[x.cohort,x]));
  const attack=byName.get("rapid_reciprocal_attack")!,honest=byName.get("honest_recurring_pair")!;
  return {
    schemaVersion:EVIDENCE_QUALITY_VERSION,reportType:"exchange_evidence_quality_study",asOf:new Date(end).toISOString(),
    rows:summary,matchedComparisons:[{leftCohort:attack.cohort,rightCohort:honest.cohort,
      metricsIdentical:comparable(attack)===comparable(honest),
      interpretation:"Identical confirmation, dispute and reversal records produce identical evidence metrics regardless of attack/honest evaluation labels."}],
    safeguards:{noReputationPointsCalculated:true,noRiskScoreCalculated:true,noAutomaticEnforcement:true,labelsUsedOnlyForEvaluation:true},
    limitations:[
      "This is a synthetic evidence-quality study, not a detector or production completion policy.",
      "Mutual confirmation can still be collusive; two accounts agreeing is not independent proof of genuine value.",
      "Disputes and reversals require fair resolution and appeal; an allegation alone is not proof of abuse.",
      "Confirmation delay is descriptive and must not penalize legitimate users with slower workflows.",
      "No reputation points, risk score, account restriction, KYC trigger, moderation or ban is calculated."
    ]
  };
}
export function exportEvidenceQualityMarkdown(report:EvidenceQualityReport):string {
  return ["# Exchange evidence-quality study","",`- As of: ${report.asOf}`,"",
    "| Cohort | Exchanges | Mutual confirmation | Unilateral claim | Open dispute | Reversal | Confirmed without reversal | Median confirmation delay (h) |",
    "|---|---:|---:|---:|---:|---:|---:|---:|",
    ...report.rows.map(r=>`| ${r.cohort} | ${r.exchanges} | ${(r.mutualConfirmationShare*100).toFixed(1)}% | ${(r.unilateralClaimShare*100).toFixed(1)}% | ${(r.unresolvedDisputeShare*100).toFixed(1)}% | ${(r.reversalShare*100).toFixed(1)}% | ${(r.confirmedWithoutReversalShare*100).toFixed(1)}% | ${r.medianConfirmationDelayHours?.toFixed(1)??"n/a"} |`),
    "","## Matched comparison",...report.matchedComparisons.map(x=>`- ${x.leftCohort} vs ${x.rightCohort}: identical metrics = ${x.metricsIdentical}. ${x.interpretation}`),
    "","## Safeguards and limitations",...report.limitations.map(x=>"- "+x),""
  ].join("\n");
}
