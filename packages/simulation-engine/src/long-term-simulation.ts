import type { BehaviorArchetype, SyntheticAccount, SyntheticExchange } from "../../domain/src/types.js";
import type { AttackScenarioType } from "../../attack-library/src/index.js";
import { generateAttackScenario } from "../../attack-library/src/index.js";
import { generatePopulation } from "./population.js";
import { SeededRandom } from "./prng.js";
import { measureInfluenceExposure, type InfluenceExposurePolicy } from "./influence-exposure.js";

export const LONG_TERM_VERSION = "1.0.0";
const DAY = 86_400_000;

export type AttackTimingStrategy = "uniform" | "window_edge_30d" | "window_edge_90d" | "window_edge_180d" | "window_edge_365d" | "burst_return";
export const LONG_TERM_POLICIES: Array<{id:string; policy:InfluenceExposurePolicy}> = [
  { id:"baseline_30d", policy:{windowDays:30,accountWindowCap:3,counterpartyWindowCap:1,sourceWindowCap:5,diminishingReturnsExponent:0.5} },
  { id:"long_90d", policy:{windowDays:90,accountWindowCap:3,counterpartyWindowCap:1,sourceWindowCap:5,diminishingReturnsExponent:0.5} },
  { id:"long_180d", policy:{windowDays:180,accountWindowCap:3,counterpartyWindowCap:1,sourceWindowCap:5,diminishingReturnsExponent:0.5} },
  { id:"long_365d", policy:{windowDays:365,accountWindowCap:3,counterpartyWindowCap:1,sourceWindowCap:5,diminishingReturnsExponent:0.5} },
];
export const LONG_TERM_ATTACKS: AttackScenarioType[] = ["trusted_hub","distributed_network","repeated_pair","closed_ring","kyc_collusion"];
export const HONEST_ARCHETYPES: BehaviorArchetype[] = ["single_partner","multi_partner","returning","inactive_aged","steady","sporadic"];

export interface LongTermConfig {
  runId:string; seeds:number[]; horizonsDays:number[]; totalUsers:number; foundingUsers:number;
  exchangesPerAttack:number; asOf:string; timings?:AttackTimingStrategy[];
}
export interface LongTermRow {
  policyId:string; horizonDays:number; scenario:string; timing:string; runs:number;
  exchanges:number; completedExchanges:number; candidateContributions:number; cappedContributions:number;
  capPressureRate:number; totalExposure:number; exposurePerCompletedExchange:number;
  evaluatedAccounts:number; evaluatedGroupExposure:number; exposurePerAccount:number;
  maxAccountWindowExposure:number; maxSourceWindowExposure:number;
}
export interface LongTermReport {
  schemaVersion:typeof LONG_TERM_VERSION; reportType:"long_horizon_scenario_only_stress_test";
  runId:string; seeds:number[]; horizonsDays:number[]; rows:LongTermRow[];
  safeguards:{oracleUsedOnlyForGrouping:true; archetypesUsedOnlyToGenerateAndGroupSyntheticControls:true; noAutomaticEnforcement:true; noPrivateRelationshipInference:true};
}

function dateAt(end:number, dayOffset:number, rng:SeededRandom):string {
  return new Date(end - dayOffset*DAY - rng.int(0, DAY-1)).toISOString();
}
function spreadExchanges(exchanges:SyntheticExchange[], end:number, horizon:number, strategy:"uniform"|"window_edge"|"burst_return", windowDays:number, seed:number):SyntheticExchange[] {
  const rng=new SeededRandom(seed);
  return exchanges.map((exchange,index)=>{
    let offset:number;
    if(strategy==="uniform") offset=rng.int(0,horizon-1);
    else if(strategy==="window_edge") {
      const bucketCount=Math.max(1,Math.ceil(horizon/(windowDays+2)));
      const bucket=Math.min(bucketCount-1,Math.floor(index*bucketCount/Math.max(1,exchanges.length)));
      offset=Math.min(horizon-1,bucket*(windowDays+2)+rng.int(0,1));
    } else {
      const episode=Math.floor(index/Math.max(1,Math.ceil(exchanges.length/Math.max(2,Math.floor(horizon/45)))));
      const episodes=Math.max(2,Math.floor(horizon/45));
      const center=Math.min(horizon-1,Math.floor(episode* horizon/episodes));
      offset=Math.max(0,Math.min(horizon-1,center+rng.int(0,3)));
    }
    return {...exchange,createdAt:dateAt(end,offset,rng)};
  }).sort((a,b)=>a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id));
}
function makeHonestProfileExchanges(accounts:SyntheticAccount[], end:number, horizon:number, seed:number):Array<{profile:BehaviorArchetype;exchanges:SyntheticExchange[];ids:string[]}> {
  const rng=new SeededRandom(seed);
  const result:Array<{profile:BehaviorArchetype;exchanges:SyntheticExchange[];ids:string[]}>=[];
  for(const profile of HONEST_ARCHETYPES){
    const members=accounts.filter(a=>a.archetype===profile);
    const exchanges:SyntheticExchange[]=[];
    for(const [memberIndex,member] of members.entries()){
      const others=accounts.filter(a=>a.id!==member.id);
      if(!others.length) continue;
      const count=profile==="inactive_aged"?2:profile==="sporadic"?5:profile==="returning"?6:10;
      const shuffled=[...others];
      for(let k=shuffled.length-1;k>0;k--){const j=rng.int(0,k);[shuffled[k],shuffled[j]]=[shuffled[j]!,shuffled[k]!];}
      // Randomized per-account partner allocation avoids accidentally turning the
      // synthetic control into a shared-source hub due to account-ID ordering.
      const partnerPool=profile==="single_partner"?[rng.pick(others)]
        :shuffled.slice(0,Math.min(profile==="multi_partner"?4:count,shuffled.length));
      for(let j=0;j<count;j++){
        let offset:number;
        if(profile==="returning") {
          const episodes=[0,Math.floor(horizon*0.22),Math.floor(horizon*0.48),Math.floor(horizon*0.74),horizon-1];
          offset=Math.min(horizon-1,episodes[Math.min(episodes.length-1,Math.floor(j*episodes.length/count))]!+rng.int(0,2));
        } else if(profile==="inactive_aged") offset=rng.int(0,Math.min(7,horizon-1));
        else if(profile==="sporadic") offset=rng.int(0,horizon-1);
        else offset=Math.floor(j*horizon/count)+rng.int(0,Math.max(0,Math.min(2,horizon-1-Math.floor(j*horizon/count))));
        const partner=partnerPool[j%partnerPool.length]!;
        exchanges.push({id:`honest_${profile}_${member.id}_${j}`,participantA:member.id,participantB:partner.id,initiatorId:member.id,createdAt:dateAt(end,offset,rng),status:"completed",outcome:"success"});
      }
    }
    result.push({profile,exchanges:exchanges.sort((a,b)=>a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id)),ids:members.map(a=>a.id)});
  }
  return result;
}
function accumulate(row:Omit<LongTermRow,"capPressureRate"|"exposurePerCompletedExchange"|"exposurePerAccount"|"evaluatedAccounts"|"evaluatedGroupExposure"|"maxAccountWindowExposure"|"maxSourceWindowExposure">, exposure:ReturnType<typeof measureInfluenceExposure>, groupIds:Set<string>) {
  const group=exposure.accounts.filter(a=>groupIds.has(a.accountId));
  return {...row,capPressureRate:exposure.totals.candidateContributions?exposure.totals.cappedContributions/exposure.totals.candidateContributions:0,
    exposurePerCompletedExchange:exposure.totals.completedExchanges?exposure.totals.totalExposure/exposure.totals.completedExchanges:0,
    exposurePerAccount:group.length?group.reduce((s,a)=>s+a.receivedExposure,0)/group.length:0,
    evaluatedAccounts:group.length,evaluatedGroupExposure:group.reduce((s,a)=>s+a.receivedExposure,0),
    maxAccountWindowExposure:exposure.totals.maxAccountWindowExposure,maxSourceWindowExposure:exposure.totals.maxSingleSourceWindowExposure};
}

export function runLongTermSimulation(config:LongTermConfig):LongTermReport {
  if(!config.runId.trim()||!config.seeds.length||!config.horizonsDays.length) throw new Error("runId, seeds and horizons are required");
  if(config.seeds.some(s=>!Number.isInteger(s))||config.horizonsDays.some(d=>!Number.isInteger(d)||d<30||d>365)) throw new RangeError("Seeds must be integers and horizons must be 30..365 days");
  const timings=config.timings??["uniform","window_edge_30d","window_edge_90d","window_edge_180d","window_edge_365d","burst_return"];
  const end=Date.parse(config.asOf); if(!Number.isFinite(end)) throw new Error("Invalid asOf");
  const rows:LongTermRow[]=[];
  for(const seed of config.seeds) for(const horizon of config.horizonsDays){
    const population=generatePopulation({seed,totalUsers:config.totalUsers,foundingUsers:config.foundingUsers,asOf:config.asOf});
    const honest=makeHonestProfileExchanges(population.accounts,end,horizon,seed+horizon);
    for(const profile of honest){
      const exposureByPolicy=LONG_TERM_POLICIES.map(p=>({p,e:measureInfluenceExposure(population.accounts,profile.exchanges,p.policy)}));
      for(const {p,e} of exposureByPolicy){
        const group=new Set(profile.ids);
        const accountRows=e.accounts.filter(a=>group.has(a.accountId));
        const candidate=profile.exchanges.filter(x=>x.status==="completed").reduce((sum,x)=>sum+(group.has(x.participantA)?1:0)+(group.has(x.participantB)?1:0),0);
        const capped=accountRows.reduce((s,a)=>s+a.cappedContributions,0);
        rows.push({...accumulate({policyId:p.id,horizonDays:horizon,scenario:"organic_"+profile.profile,timing:"profile_pattern",runs:1,exchanges:profile.exchanges.length,completedExchanges:e.totals.completedExchanges,candidateContributions:candidate,cappedContributions:capped,totalExposure:e.totals.totalExposure},e,group),capPressureRate:candidate?capped/candidate:0});
      }
    }
    for(const scenario of LONG_TERM_ATTACKS){
      const generated=generateAttackScenario(population.accounts,{runId:`${config.runId}_${seed}_${horizon}_${scenario}`,seed:seed^0x5f3759df,asOf:config.asOf,exchangeCount:config.exchangesPerAttack,scenario});
      for(const timing of timings){
        const edgeWindow=timing.startsWith("window_edge_")?Number(timing.replace("window_edge_","").replace("d","")):90;
        const exchanges=spreadExchanges(generated.exchanges,end,horizon,timing==="uniform"||timing==="burst_return"?timing:"window_edge",edgeWindow,seed+horizon+timing.length);
        for(const {id,policy} of LONG_TERM_POLICIES){
          const exposure=measureInfluenceExposure(population.accounts,exchanges,policy);
          const ids=scenario==="trusted_hub"?generated.oracle.targetAccountIds:generated.oracle.coordinatedAccountIds;
          const group=new Set(ids);
          const base={policyId:id,horizonDays:horizon,scenario,timing,runs:1,exchanges:exchanges.length,completedExchanges:exposure.totals.completedExchanges,candidateContributions:exposure.totals.candidateContributions,cappedContributions:exposure.totals.cappedContributions,totalExposure:exposure.totals.totalExposure};
          rows.push(accumulate(base,exposure,group));
        }
      }
    }
  }
  return {schemaVersion:LONG_TERM_VERSION,reportType:"long_horizon_scenario_only_stress_test",runId:config.runId,seeds:[...config.seeds],horizonsDays:[...config.horizonsDays],rows,safeguards:{oracleUsedOnlyForGrouping:true,archetypesUsedOnlyToGenerateAndGroupSyntheticControls:true,noAutomaticEnforcement:true,noPrivateRelationshipInference:true}};
}
export function exportLongTermMarkdown(report:LongTermReport):string {
 const lines=[`# Long-term adversarial simulation: ${report.runId}`,"",`- Schema: ${report.schemaVersion}`,`- Seeds: ${report.seeds.join(", ")}`,`- Horizons: ${report.horizonsDays.join(", ")} days`,"- Scenario-only research; no production policy is selected.","",
 "| Policy | Horizon | Scenario/profile | Timing | Runs | Completed | Cap pressure | Exposure/completed exchange | Exposure/account | Max rolling account/source |","|---|---:|---|---|---:|---:|---:|---:|---:|---:|"];
 lines.push(...report.rows.map(r=>`| ${r.policyId} | ${r.horizonDays} | ${r.scenario} | ${r.timing} | ${r.runs} | ${r.completedExchanges} | ${(r.capPressureRate*100).toFixed(1)}% | ${r.exposurePerCompletedExchange.toFixed(3)} | ${r.exposurePerAccount.toFixed(3)} | ${r.maxAccountWindowExposure.toFixed(2)} / ${r.maxSourceWindowExposure.toFixed(2)} |`));
 lines.push("","## Interpretation guardrails","- Organic profile cap pressure is not a false-positive rate or evidence of abuse.","- Profile archetypes are synthetic generator/evaluation labels only; they are not inferred from real users.","- Oracle labels are used only to aggregate attack cohorts after simulation.","- No family/friend inference, classifier, KYC trigger, reputation penalty, moderation or ban is implemented.","- Timing strategies test uniform activity, rolling-window boundary evasion, and repeated burst/return episodes.","");
 return lines.join("\n");
}
