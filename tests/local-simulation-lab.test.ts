import { describe, expect, it } from "vitest";
import { executeLocalSimulationLabRun } from "../packages/simulation-engine/src/local-simulation-lab.js";

const base = {
  runId: "lab-organic-001",
  seed: 20261213,
  scenario: "organic_control",
  scenarioVersion: "1.0.0",
  environment: "local" as const,
  accountCount: 100,
  maxActions: 1200,
  maxConcurrency: 3,
  simulatedDurationHours: 72,
  asOf: "2026-12-13T10:00:00.000Z",
  dryRun: true as const,
};
const createdAt = "2026-12-13T10:01:00.000Z";

describe("local Simulation Lab orchestration", () => {
  it("executes a deterministic local run within the action budget", () => {
    const first = executeLocalSimulationLabRun({ config: base, createdAt });
    const second = executeLocalSimulationLabRun({ config: base, createdAt });
    expect(first.manifest.status).toBe("completed");
    expect(first.manifest.syntheticSubjects).toHaveLength(100);
    expect(first.result.population.accounts).toHaveLength(100);
    // 1,200 actions - 200 account actions = 1,000 exchange actions;
    // at four actions per exchange, the deterministic budget permits 250.
    expect(first.result.exchanges).toHaveLength(250);
    expect(first.budget.exchangeCount).toBe(250);
    expect(first.budget.estimatedActions).toBe(1200);
    expect(first.result.events).toEqual(second.result.events);
    expect(first.result.oracle?.scenario).toBe("organic_control");
    expect(first.result.events.every(event => !("oracle" in event.payload))).toBe(true);
  });

  it("rejects unknown scenarios and insufficient action budgets", () => {
    expect(() => executeLocalSimulationLabRun({
      config: { ...base, scenario: "hidden_scenario" },
      createdAt,
    })).toThrow(/Unsupported Simulation Lab scenario/);
    expect(() => executeLocalSimulationLabRun({
      config: { ...base, maxActions: 203 },
      createdAt,
    })).toThrow(/too small/);
  });

  it("rejects invalid founding cohort sizes", () => {
    expect(() => executeLocalSimulationLabRun({
      config: base,
      createdAt,
      foundingUsers: 101,
    })).toThrow(/foundingUsers/);
  });

  it("keeps the Neon environment disabled", () => {
    expect(() => executeLocalSimulationLabRun({
      config: { ...base, environment: "isolated-neon" } as unknown as typeof base,
      createdAt,
    })).toThrow(/Only the local environment/);
  });
});
