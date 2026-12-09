import { describe, expect, it } from "vitest";
import { generatePopulation } from "../packages/simulation-engine/src/population.js";

const config = { seed: 20261209, totalUsers: 500, foundingUsers: 25, asOf: "2026-12-09T10:00:00.000Z" };

describe("generatePopulation", () => {
  it("creates the requested 25/475 cohort split", () => {
    const result = generatePopulation(config);
    expect(result.accounts).toHaveLength(500);
    expect(result.accounts.filter(a => a.kind === "founding")).toHaveLength(25);
    expect(result.accounts.filter(a => a.kind === "newcomer")).toHaveLength(475);
    expect(result.accounts.filter(a => a.cohort === "trusted_seed")).toHaveLength(25);
  });
  it("is deterministic for a fixed seed and input", () => {
    expect(generatePopulation(config)).toEqual(generatePopulation(config));
  });
  it("varies account age, verification, archetypes and histories", () => {
    const users = generatePopulation(config).accounts;
    expect(new Set(users.map(a => a.verification)).size).toBeGreaterThan(1);
    expect(new Set(users.map(a => a.archetype)).size).toBeGreaterThan(3);
    expect(new Set(users.map(a => a.createdAt)).size).toBeGreaterThan(20);
    expect(users.some(a => a.completedExchangeCount === 0)).toBe(true);
    expect(users.some(a => a.completedExchangeCount > 0)).toBe(true);
  });
  it("rejects impossible cohort sizes", () => {
    expect(() => generatePopulation({ ...config, foundingUsers: 501 })).toThrow();
  });
});
