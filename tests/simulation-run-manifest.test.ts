import { describe, expect, it } from "vitest";
import {
  createSimulationRunManifest,
  transitionSimulationRun,
  validateSimulationRunConfig,
} from "../packages/simulation-engine/src/simulation-run-manifest.js";

const config = {
  runId: "local-baseline-001",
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

describe("Simulation Lab run manifest", () => {
  it("creates deterministic run-scoped synthetic subjects", () => {
    const first = createSimulationRunManifest(config, "2026-12-13T10:00:00.000Z");
    const second = createSimulationRunManifest(config, "2026-12-13T10:00:00.000Z");
    expect(first.configDigest).toBe(second.configDigest);
    expect(first.syntheticSubjects).toHaveLength(100);
    expect(first.syntheticSubjects[0]).toBe("sim:local-baseline-001:acct:0001");
    expect(first.syntheticSubjects[99]).toBe("sim:local-baseline-001:acct:0100");
    expect(first.status).toBe("draft");
  });

  it("rejects non-local environments and unsafe run limits", () => {
    expect(() => validateSimulationRunConfig({ ...config, environment: "isolated-neon" } as unknown as typeof config)).toThrow(/Only the local/);
    expect(() => validateSimulationRunConfig({ ...config, accountCount: 101 })).toThrow(/accountCount/);
    expect(() => validateSimulationRunConfig({ ...config, dryRun: false } as unknown as typeof config)).toThrow(/dryRun/);
    expect(() => validateSimulationRunConfig({ ...config, maxConcurrency: 6 })).toThrow(/maxConcurrency/);
  });

  it("enforces valid lifecycle transitions and monotonic timestamps", () => {
    const initial = createSimulationRunManifest(config, "2026-12-13T10:00:00.000Z");
    const validated = transitionSimulationRun(initial, "validated", "2026-12-13T10:01:00.000Z");
    const running = transitionSimulationRun(validated, "running", "2026-12-13T10:02:00.000Z");
    const paused = transitionSimulationRun(running, "paused", "2026-12-13T10:03:00.000Z");
    expect(paused.status).toBe("paused");
    expect(() => transitionSimulationRun(paused, "completed", "2026-12-13T10:04:00.000Z")).toThrow(/Invalid simulation run transition/);
    expect(() => transitionSimulationRun(paused, "running", "2026-12-13T10:00:00.000Z")).toThrow(/cannot move backwards/);
    const resumed = transitionSimulationRun(paused, "running", "2026-12-13T10:05:00.000Z");
    const completed = transitionSimulationRun(resumed, "completed", "2026-12-13T10:06:00.000Z");
    expect(() => transitionSimulationRun(completed, "failed", "2026-12-13T10:07:00.000Z")).toThrow(/Terminal runs/);
  });
});
