import { describe, expect, it } from "vitest";
import { generatePopulation } from "../packages/simulation-engine/src/population.js";
import { generateAttackScenario } from "../packages/attack-library/src/index.js";
import { runSimulation } from "../packages/simulation-engine/src/runner.js";

const base = { seed: 20261209, totalUsers: 500, foundingUsers: 25, asOf: "2026-12-09T10:00:00.000Z" };
const population = generatePopulation(base);
const config = (scenario: "trusted_hub" | "closed_ring" | "sybil_cluster" | "kyc_collusion" | "repeated_pair" | "distributed_network" | "organic_control") => ({
  runId: `test-${scenario}`, seed: 12345, asOf: base.asOf, exchangeCount: 90, scenario,
});

describe("attack scenario library", () => {
  it("creates a trusted hub with one founding account and many newcomer targets", () => {
    const result = generateAttackScenario(population.accounts, config("trusted_hub"));
    expect(result.exchanges).toHaveLength(90);
    expect(result.oracle.coordinatedAccountIds).toHaveLength(1);
    expect(result.oracle.targetAccountIds.length).toBeGreaterThan(1);
    const hub = result.oracle.coordinatedAccountIds[0]!;
    expect(result.exchanges.every(e => e.participantA === hub || e.participantB === hub)).toBe(true);
  });

  it("keeps a closed ring inside its coordinated membership", () => {
    const result = generateAttackScenario(population.accounts, config("closed_ring"));
    const members = new Set(result.oracle.coordinatedAccountIds);
    expect(members.size).toBeGreaterThanOrEqual(3);
    expect(result.exchanges.every(e => members.has(e.participantA) && members.has(e.participantB))).toBe(true);
  });

  it("records one hidden controller for a multi-account Sybil cluster", () => {
    const result = generateAttackScenario(population.accounts, config("sybil_cluster"));
    expect(new Set(Object.values(result.oracle.controllerByAccount))).toEqual(new Set(["controller_single_operator"]));
    expect(result.oracle.coordinatedAccountIds.length).toBeGreaterThanOrEqual(3);
  });

  it("models KYC collusion as distinct verified identities under one campaign", () => {
    const result = generateAttackScenario(population.accounts, config("kyc_collusion"));
    const accounts = new Map(population.accounts.map(a => [a.id, a]));
    expect(result.oracle.coordinatedAccountIds.every(id => accounts.get(id)?.verification === "kyc")).toBe(true);
    expect(new Set(Object.values(result.oracle.controllerByAccount)).size).toBe(result.oracle.coordinatedAccountIds.length);
    expect(result.oracle.campaignId).toBe("campaign_test-kyc_collusion");
  });

  it("creates a repeated-pair pattern with only two participants", () => {
    const result = generateAttackScenario(population.accounts, config("repeated_pair"));
    const pairs = new Set(result.exchanges.map(e => [e.participantA, e.participantB].sort().join(":")));
    expect(pairs.size).toBe(1);
  });

  it("creates a multi-cluster network with bridge edges", () => {
    const result = generateAttackScenario(population.accounts, config("distributed_network"));
    expect(new Set(Object.values(result.oracle.controllerByAccount)).size).toBe(4);
    const edges = new Set(result.exchanges.map(e => [e.participantA, e.participantB].sort().join(":")));
    expect(edges.size).toBeGreaterThan(4);
  });

  it("creates an organic control without coordinated identities", () => {
    const result = generateAttackScenario(population.accounts, config("organic_control"));
    expect(result.oracle.coordinatedAccountIds).toEqual([]);
    expect(result.oracle.controllerByAccount).toEqual({});
  });

  it("does not leak oracle labels, controller IDs or campaign IDs into observable events", () => {
    const result = runSimulation({ ...base, runId: "oracle-separation", exchangesToGenerate: 80, scenario: "sybil_cluster" });
    const serializedEvents = JSON.stringify(result.events);
    expect(serializedEvents).not.toContain("controller_single_operator");
    expect(serializedEvents).not.toContain(result.oracle!.campaignId);
    expect(serializedEvents).not.toContain("sybil_cluster");
    expect(result.oracle?.scenario).toBe("sybil_cluster");
  });

  it("replays identical scenarios deterministically", () => {
    const a = runSimulation({ ...base, runId: "repeatable", exchangesToGenerate: 80, scenario: "closed_ring" });
    const b = runSimulation({ ...base, runId: "repeatable", exchangesToGenerate: 80, scenario: "closed_ring" });
    expect(a).toEqual(b);
  });
});
