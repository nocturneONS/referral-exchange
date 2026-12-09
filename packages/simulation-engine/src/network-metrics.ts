import type { SyntheticAccount, SyntheticExchange } from "../../domain/src/types.js";

export interface NetworkMetrics {
  nodeCount: number;
  isolatedNodeCount: number;
  edgeCount: number;
  exchangeCount: number;
  meanDegree: number;
  maxDegree: number;
  meanWeightedDegree: number;
  maxWeightedDegree: number;
  connectedComponents: number;
  largestComponentSize: number;
  largestComponentShare: number;
  averageLocalClustering: number;
  globalClustering: number;
  repeatedExchangeShare: number;
  topAccountExchangeShare: number;
  exchangeVolumeHhi: number;
}

export function calculateNetworkMetrics(accounts: SyntheticAccount[], exchanges: SyntheticExchange[]): NetworkMetrics {
  const adjacency = new Map<string, Set<string>>();
  const weightedDegree = new Map<string, number>();
  const pairCounts = new Map<string, number>();
  for (const account of accounts) {
    if (adjacency.has(account.id)) throw new Error(`Duplicate account id: ${account.id}`);
    adjacency.set(account.id, new Set());
    weightedDegree.set(account.id, 0);
  }
  for (const exchange of exchanges) {
    if (exchange.participantA === exchange.participantB) throw new Error(`Self exchange: ${exchange.id}`);
    const a = adjacency.get(exchange.participantA);
    const b = adjacency.get(exchange.participantB);
    if (!a || !b) throw new Error(`Exchange ${exchange.id} references an unknown account`);
    a.add(exchange.participantB);
    b.add(exchange.participantA);
    weightedDegree.set(exchange.participantA, weightedDegree.get(exchange.participantA)! + 1);
    weightedDegree.set(exchange.participantB, weightedDegree.get(exchange.participantB)! + 1);
    const pair = [exchange.participantA, exchange.participantB].sort().join("|");
    pairCounts.set(pair, (pairCounts.get(pair) ?? 0) + 1);
  }

  const degrees = [...adjacency.values()].map(n => n.size);
  const weighted = [...weightedDegree.values()];
  const nodeCount = accounts.length;
  const edgeCount = pairCounts.size;
  const exchangeCount = exchanges.length;
  const isolatedNodeCount = degrees.filter(d => d === 0).length;

  const visited = new Set<string>();
  let connectedComponents = 0;
  let largestComponentSize = 0;
  for (const account of accounts) {
    if (visited.has(account.id)) continue;
    connectedComponents++;
    const stack = [account.id];
    visited.add(account.id);
    let componentSize = 0;
    while (stack.length) {
      const current = stack.pop()!;
      componentSize++;
      for (const neighbor of adjacency.get(current)!) {
        if (!visited.has(neighbor)) {
          visited.add(neighbor);
          stack.push(neighbor);
        }
      }
    }
    largestComponentSize = Math.max(largestComponentSize, componentSize);
  }

  let localClusteringSum = 0;
  let triangleTriples = 0;
  let connectedTriples = 0;
  for (const [node, neighbors] of adjacency) {
    const list = [...neighbors];
    const k = list.length;
    if (k < 2) continue;
    const possible = k * (k - 1) / 2;
    let links = 0;
    for (let i = 0; i < list.length; i++) {
      const neighborSet = adjacency.get(list[i]!)!;
      for (let j = i + 1; j < list.length; j++) if (neighborSet.has(list[j]!)) links++;
    }
    localClusteringSum += links / possible;
    connectedTriples += possible;
    triangleTriples += links;
  }
  const totalDegree = degrees.reduce((sum, d) => sum + d, 0);
  const totalWeighted = weighted.reduce((sum, d) => sum + d, 0);
  const topWeighted = weighted.length ? Math.max(...weighted) : 0;
  const shares = exchangeCount === 0 ? [] : weighted.map(d => d / (2 * exchangeCount));
  const exchangeVolumeHhi = shares.reduce((sum, share) => sum + share * share, 0);

  return {
    nodeCount,
    isolatedNodeCount,
    edgeCount,
    exchangeCount,
    meanDegree: nodeCount ? totalDegree / nodeCount : 0,
    maxDegree: degrees.length ? Math.max(...degrees) : 0,
    meanWeightedDegree: nodeCount ? totalWeighted / nodeCount : 0,
    maxWeightedDegree: topWeighted,
    connectedComponents,
    largestComponentSize,
    largestComponentShare: nodeCount ? largestComponentSize / nodeCount : 0,
    averageLocalClustering: nodeCount ? localClusteringSum / nodeCount : 0,
    globalClustering: connectedTriples ? triangleTriples / connectedTriples : 0,
    repeatedExchangeShare: exchangeCount ? 1 - edgeCount / exchangeCount : 0,
    topAccountExchangeShare: exchangeCount ? topWeighted / exchangeCount / 2 : 0,
    exchangeVolumeHhi,
  };
}
