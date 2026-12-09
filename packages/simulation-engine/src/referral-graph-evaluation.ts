export const REFERRAL_GRAPH_VERSION = "1.0.0";
export const REFERRAL_GRAPH_PATTERNS = [
  "single_inviter_burst_vs_distributed_viral",
  "campaign_fanout_exact_match",
  "organic_tree_exact_match",
] as const;
export type ReferralGraphPattern = typeof REFERRAL_GRAPH_PATTERNS[number];
export interface ReferralAttribution {
  inviterAccountId: string;
  inviteeAccountId: string;
  invitedAt: string;
}
export interface ReferralGraphMetrics {
  accountCount: number;
  attributedInviteCount: number;
  attributedShare: number;
  rootCount: number;
  maxDepth: number;
  meanDepth: number;
  maxInvitesByOneAccount: number;
  topInviterShare: number;
  inviterHhi: number;
  medianInviteToNextInviteHours: number | null;
  inviteeActivationWithin48hShare: number;
}
export interface ReferralGraphComparison {
  seed: number;
  pattern: ReferralGraphPattern;
  attack: ReferralGraphMetrics;
  honest: ReferralGraphMetrics;
  exactObservableGraphMatch: boolean;
  differingMetrics: string[];
}
export interface ReferralGraphReport {
  schemaVersion: typeof REFERRAL_GRAPH_VERSION;
  reportType: "referral_attribution_graph_evaluation";
  runId: string;
  asOf: string;
  seeds: number[];
  comparisons: ReferralGraphComparison[];
  summaries: Array<{ pattern: ReferralGraphPattern; comparisons: number; exactGraphMatchRate: number; meanAbsoluteDepthDelta: number; meanAbsoluteTopInviterShareDelta: number }>;
  safeguards: {
    labelsJoinedAfterMetrics: true;
    attributionIsNotPrivateRelationshipEvidence: true;
    noIpDeviceOrSharedNetworkSignals: true;
    noClassifierThresholdOrEnforcement: true;
    noProductionPolicySelected: true;
  };
  limitations: string[];
}
const HOUR = 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString();
type Graph = { ids: string[]; edges: ReferralAttribution[] };
function makeGraph(seed: number, pattern: ReferralGraphPattern, side: "attack" | "honest", now: number): Graph {
  const prefix = side + "_" + seed + "_" + pattern;
  const ids = Array.from({ length: 13 }, (_, i) => prefix + "_u" + i);
  let parentIndexes: number[];
  if (pattern === "single_inviter_burst_vs_distributed_viral") {
    parentIndexes = side === "attack"
      ? [0,0,0,0,0,0,0,0,0,0,0,0]
      : [0,0,1,1,2,2,3,3,4,4,5,5];
  } else if (pattern === "campaign_fanout_exact_match") {
    parentIndexes = [0,0,0,0,0,0,0,0,0,0,0,0];
  } else {
    parentIndexes = [0,0,1,1,2,2,3,3,4,4,5,5];
  }
  const edges = parentIndexes.map((parent, i) => ({
    inviterAccountId: ids[parent]!,
    inviteeAccountId: ids[i + 1]!,
    invitedAt: iso(now - (12 - i) * 6 * HOUR),
  }));
  return { ids, edges };
}
function metrics(graph: Graph, now: number): ReferralGraphMetrics {
  const incoming = new Map<string, string>();
  const children = new Map<string, number>();
  const times = new Map<string, number>();
  for (const id of graph.ids) { children.set(id, 0); }
  for (const edge of graph.edges) {
    if (!graph.ids.includes(edge.inviterAccountId) || !graph.ids.includes(edge.inviteeAccountId)) throw new Error("Referral edge references an unknown account");
    if (edge.inviterAccountId === edge.inviteeAccountId || incoming.has(edge.inviteeAccountId)) throw new Error("Referral graph must be a forest with one inviter per invitee");
    const at = Date.parse(edge.invitedAt);
    if (!Number.isFinite(at) || at > now) throw new Error("Invalid referral timestamp");
    incoming.set(edge.inviteeAccountId, edge.inviterAccountId);
    children.set(edge.inviterAccountId, (children.get(edge.inviterAccountId) ?? 0) + 1);
    times.set(edge.inviteeAccountId, at);
  }
  const depth = (id: string): number => {
    let current = id, value = 0;
    const seen = new Set<string>();
    while (incoming.has(current)) {
      if (seen.has(current)) throw new Error("Referral cycle detected");
      seen.add(current); current = incoming.get(current)!; value++;
    }
    return value;
  };
  const depths = graph.ids.map(depth);
  const counts = [...children.values()];
  const total = graph.edges.length;
  const sorted = [...times.values()].sort((a,b) => a-b);
  const lags: number[] = [];
  for (const [invitee, at] of times) {
    const nextInvite = graph.edges.filter(edge => edge.inviterAccountId === invitee).map(edge => Date.parse(edge.invitedAt)).sort((a,b)=>a-b)[0];
    if (nextInvite !== undefined && nextInvite >= at) lags.push((nextInvite-at)/HOUR);
  }
  const median = (values: number[]) => {
    if (!values.length) return null;
    const s=[...values].sort((a,b)=>a-b), m=Math.floor(s.length/2);
    return s.length%2 ? s[m]! : (s[m-1]!+s[m]!)/2;
  };
  const max = counts.length ? Math.max(...counts) : 0;
  const activeWithin48 = graph.edges.filter(edge => now - Date.parse(edge.invitedAt) <= 48*HOUR).length;
  return {
    accountCount: graph.ids.length, attributedInviteCount: total,
    attributedShare: graph.ids.length ? total/graph.ids.length : 0,
    rootCount: graph.ids.filter(id=>!incoming.has(id)).length,
    maxDepth: depths.length ? Math.max(...depths) : 0,
    meanDepth: depths.length ? depths.reduce((a,b)=>a+b,0)/depths.length : 0,
    maxInvitesByOneAccount: max,
    topInviterShare: total ? max/total : 0,
    inviterHhi: total ? counts.reduce((sum,n)=>sum+(n/total)**2,0) : 0,
    medianInviteToNextInviteHours: median(lags),
    inviteeActivationWithin48hShare: total ? activeWithin48/total : 0,
  };
}
function equal(a: ReferralGraphMetrics,b: ReferralGraphMetrics): boolean {
  return Object.keys(a).every(key => a[key as keyof ReferralGraphMetrics] === b[key as keyof ReferralGraphMetrics]);
}
export function runReferralGraphEvaluation(config: { runId: string; asOf: string; seeds?: number[] }): ReferralGraphReport {
  if (!config.runId.trim()) throw new Error("A runId is required");
  const now=Date.parse(config.asOf);
  if (!Number.isFinite(now)) throw new Error("Invalid asOf timestamp");
  const seeds=config.seeds ?? [20261209,20261210,20261211];
  if (!seeds.length || seeds.some(seed=>!Number.isInteger(seed))) throw new Error("Integer seeds are required");
  const comparisons: ReferralGraphComparison[]=[];
  for (const seed of seeds) for (const pattern of REFERRAL_GRAPH_PATTERNS) {
    const attackGraph=makeGraph(seed,pattern,"attack",now);
    const honestGraph=makeGraph(seed,pattern,"honest",now);
    const attack=metrics(attackGraph,now), honest=metrics(honestGraph,now);
    const differingMetrics=(Object.keys(attack) as (keyof ReferralGraphMetrics)[]).filter(key=>attack[key]!==honest[key]);
    comparisons.push({seed,pattern,attack,honest,exactObservableGraphMatch:differingMetrics.length===0,differingMetrics});
  }
  const summaries=REFERRAL_GRAPH_PATTERNS.map(pattern=>{
    const rows=comparisons.filter(row=>row.pattern===pattern);
    return {
      pattern, comparisons:rows.length,
      exactGraphMatchRate:rows.filter(row=>row.exactObservableGraphMatch).length/rows.length,
      meanAbsoluteDepthDelta:rows.reduce((s,row)=>s+Math.abs(row.attack.meanDepth-row.honest.meanDepth),0)/rows.length,
      meanAbsoluteTopInviterShareDelta:rows.reduce((s,row)=>s+Math.abs(row.attack.topInviterShare-row.honest.topInviterShare),0)/rows.length,
    };
  });
  return {
    schemaVersion:REFERRAL_GRAPH_VERSION, reportType:"referral_attribution_graph_evaluation",
    runId:config.runId, asOf:new Date(now).toISOString(), seeds:[...seeds], comparisons, summaries,
    safeguards:{labelsJoinedAfterMetrics:true,attributionIsNotPrivateRelationshipEvidence:true,noIpDeviceOrSharedNetworkSignals:true,noClassifierThresholdOrEnforcement:true,noProductionPolicySelected:true},
    limitations:[
      "Referral attribution records an explicit inviter-to-invitee product event; it does not infer family, friendship, household, workplace or other private relationships.",
      "A concentrated inviter, branching cascade, short invite-to-next-invite lag or synchronized campaign can occur in legitimate creator, marketing, community and viral-growth programs.",
      "The graph experiment uses synthetic forests and fixed invitation schedules; it does not estimate real-world abuse prevalence or detection accuracy.",
      "The exact-match campaign and organic-tree controls demonstrate that identical observable referral graphs cannot reveal hidden intent.",
      "Missing, delayed, reassigned or fraudulent attribution data can distort graph metrics; production data quality and attribution semantics require separate review.",
      "No classifier, risk score, threshold, KYC escalation, reputation penalty, influence cap, moderation or ban is introduced.",
    ],
  };
}
export function exportReferralGraphMarkdown(report: ReferralGraphReport): string {
  return [
    "# Referral attribution graph evaluation: "+report.runId,"",
    "- As of: "+report.asOf,"- Seeds: "+report.seeds.join(", "),"- Matched comparisons: "+report.comparisons.length,"",
    "| Pattern | Exact observable graph match | Mean depth delta | Mean top-inviter share delta |",
    "|---|---:|---:|---:|",
    ...report.summaries.map(row=>"| "+row.pattern+" | "+(row.exactGraphMatchRate*100).toFixed(0)+"% | "+row.meanAbsoluteDepthDelta.toFixed(3)+" | "+row.meanAbsoluteTopInviterShareDelta.toFixed(3)+" |"),
    "","## Interpretation",
    "- The burst comparison varies inviter concentration while keeping invite count and timestamps fixed.",
    "- The campaign-fanout and organic-tree controls deliberately produce identical observable referral graphs under both hidden labels.",
    "- Referral attribution is a product-level provenance record, not evidence of private relationships or intent.",
    "","## Safeguards and limitations",...report.limitations.map(item=>"- "+item),"",
  ].join("\n");
}
