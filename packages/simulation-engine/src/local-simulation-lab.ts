import type { AttackScenarioType } from "../../attack-library/src/index.js";
import { runSimulation, type SimulationResult } from "./runner.js";
import {
  createSimulationRunManifest,
  transitionSimulationRun,
  validateSimulationRunConfig,
  type SimulationRunConfig,
  type SimulationRunManifest,
} from "./simulation-run-manifest.js";

const SCENARIOS = new Set<AttackScenarioType>([
  "organic_control", "trusted_hub", "closed_ring", "sybil_cluster",
  "kyc_collusion", "repeated_pair", "distributed_network",
]);

export interface SimulationLabExecution {
  manifest: SimulationRunManifest;
  result: SimulationResult;
  budget: {
    maxActions: number;
    estimatedActions: number;
    exchangeCount: number;
    maxConcurrency: number;
    simulatedDurationHours: number;
  };
}

export interface SimulationLabExecutionOptions {
  config: SimulationRunConfig;
  createdAt: string;
  foundingUsers?: number;
}

/**
 * Local-only orchestration adapter. It composes the existing deterministic engine;
 * it never authenticates users, writes to Neon, calls Marketplace APIs or providers.
 */
export function executeLocalSimulationLabRun(
  options: SimulationLabExecutionOptions,
): SimulationLabExecution {
  const config = validateSimulationRunConfig(options.config);
  if (!SCENARIOS.has(config.scenario as AttackScenarioType)) {
    throw new Error(`Unsupported Simulation Lab scenario: ${config.scenario}`);
  }
  const foundingUsers = options.foundingUsers ?? Math.min(
    config.accountCount,
    Math.max(1, Math.floor(config.accountCount * 0.1)),
  );
  if (!Number.isInteger(foundingUsers) || foundingUsers < 0 || foundingUsers > config.accountCount) {
    throw new Error("foundingUsers must be an integer within the configured account count");
  }

  // Account creation + optional verification events consume at most two actions/account.
  // Exchange lifecycle is conservatively budgeted at four actions/exchange.
  const remaining = config.maxActions - (2 * config.accountCount);
  if (remaining < 4) throw new Error("maxActions budget is too small for this population");
  const exchangeCount = Math.floor(remaining / 4);
  const estimatedActions = (2 * config.accountCount) + (4 * exchangeCount);
  if (exchangeCount < 1) throw new Error("Action budget must allow at least one exchange");

  let manifest = createSimulationRunManifest(config, options.createdAt);
  manifest = transitionSimulationRun(manifest, "validated", options.createdAt);
  manifest = transitionSimulationRun(manifest, "running", options.createdAt);

  try {
    const result = runSimulation({
      runId: config.runId,
      seed: config.seed,
      totalUsers: config.accountCount,
      foundingUsers,
      asOf: config.asOf,
      exchangesToGenerate: exchangeCount,
      scenario: config.scenario as AttackScenarioType,
    });
    manifest = transitionSimulationRun(manifest, "completed", options.createdAt);
    return {
      manifest,
      result,
      budget: {
        maxActions: config.maxActions,
        estimatedActions,
        exchangeCount,
        maxConcurrency: config.maxConcurrency,
        simulatedDurationHours: config.simulatedDurationHours,
      },
    };
  } catch (error) {
    manifest = transitionSimulationRun(manifest, "failed", options.createdAt);
    throw Object.assign(
      error instanceof Error ? error : new Error(String(error)),
      { simulationRunManifest: manifest },
    );
  }
}
