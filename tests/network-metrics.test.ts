import { describe, expect, it } from "vitest";
import type { SyntheticAccount, SyntheticExchange } from "../packages/domain/src/types.js";
import { calculateNetworkMetrics } from "../packages/simulation-engine/src/network-metrics.js";

const account = (id: string) => ({
  id, kind: "newcomer", createdAt: "2026-01-01T00:00:00.000Z", verification: "none",
  archetype: "steady", cohort: "ordinary", activityStartedAt: null, completedExchangeCount: 0, uniquePartnerCount: 0,
}) as SyntheticAccount;
const exchange = (id: string, a: string, b: string) => ({
  id, participantA: a, participantB: b, createdAt: "2026-01-02T00:00:00.000Z", status: "completed", outcome: "success",
}) as SyntheticExchange;

describe("network metrics", () => {
  it("counts components, isolates, degrees and clustering on a triangle plus isolate", () => {
    const metrics = calculateNetworkMetrics(["a","b","c","d"].map(account), [
      exchange("1","a","b"), exchange("2","b","c"), exchange("3","c","a"),
    ]);
    expect(metrics.nodeCount).toBe(4);
    expect(metrics.edgeCount).toBe(3);
    expect(metrics.connectedComponents).toBe(2);
    expect(metrics.isolatedNodeCount).toBe(1);
    expect(metrics.largestComponentShare).toBe(0.75);
    expect(metrics.averageLocalClustering).toBeCloseTo(0.75);
    expect(metrics.globalClustering).toBe(1);
  });

  it("measures repeat transactions separately from unique relationships", () => {
    const metrics = calculateNetworkMetrics(["a","b","c"].map(account), [
      exchange("1","a","b"), exchange("2","a","b"), exchange("3","a","c"),
    ]);
    expect(metrics.edgeCount).toBe(2);
    expect(metrics.repeatedExchangeShare).toBeCloseTo(1 / 3);
    expect(metrics.maxWeightedDegree).toBe(3);
    expect(metrics.topAccountExchangeShare).toBe(0.5);
  });

  it("returns finite zero metrics for an empty graph", () => {
    const metrics = calculateNetworkMetrics([], []);
    expect(metrics.connectedComponents).toBe(0);
    expect(metrics.globalClustering).toBe(0);
    expect(metrics.exchangeVolumeHhi).toBe(0);
  });

  it("rejects unknown participants and self exchanges", () => {
    expect(() => calculateNetworkMetrics([account("a")], [exchange("x","a","missing")])).toThrow(/unknown account/);
    expect(() => calculateNetworkMetrics([account("a")], [exchange("y","a","a")])).toThrow(/Self exchange/);
  });
});
