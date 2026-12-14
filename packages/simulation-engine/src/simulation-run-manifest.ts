import { createHash } from "node:crypto";

export const SIMULATION_LAB_VERSION = "1.0.0" as const;

export type SimulationRunStatus =
  | "draft" | "validated" | "running" | "paused"
  | "completed" | "failed" | "cancelled";

export type SimulationEnvironment = "local" | "isolated-neon";

export interface SimulationRunConfig {
  runId: string;
  seed: number;
  scenario: string;
  scenarioVersion: string;
  environment: SimulationEnvironment;
  accountCount: number;
  maxActions: number;
  maxConcurrency: number;
  simulatedDurationHours: number;
  asOf: string;
  dryRun: true;
}

export interface SimulationRunManifest {
  schemaVersion: 1;
  labVersion: typeof SIMULATION_LAB_VERSION;
  runId: string;
  config: Readonly<SimulationRunConfig>;
  configDigest: string;
  createdAt: string;
  status: SimulationRunStatus;
  statusChangedAt: string;
  syntheticSubjects: readonly string[];
}

const RUN_ID = /^[a-zA-Z0-9][a-zA-Z0-9_-]{2,63}$/;
const SCENARIO = /^[a-z][a-z0-9_]{1,63}$/;
const TERMINAL = new Set<SimulationRunStatus>(["completed", "failed", "cancelled"]);
const TRANSITIONS: Record<SimulationRunStatus, readonly SimulationRunStatus[]> = {
  draft: ["validated", "cancelled"],
  validated: ["running", "cancelled"],
  running: ["paused", "completed", "failed", "cancelled"],
  paused: ["running", "failed", "cancelled"],
  completed: [],
  failed: [],
  cancelled: [],
};

function validTimestamp(value: string, field: string): number {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) throw new Error(`Invalid ${field}`);
  return parsed;
}

function assertInteger(value: number, field: string, min: number, max: number): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${field} must be an integer between ${min} and ${max}`);
  }
}

/** Strictly validates a local-first, dry-run configuration. No live writes are enabled. */
export function validateSimulationRunConfig(input: SimulationRunConfig): SimulationRunConfig {
  if (!input || typeof input !== "object") throw new Error("Run config is required");
  if (!RUN_ID.test(input.runId)) throw new Error("runId must be 3-64 safe characters");
  if (!Number.isSafeInteger(input.seed) || input.seed < 0 || input.seed > 0xffffffff) {
    throw new Error("seed must be an unsigned 32-bit integer");
  }
  if (!SCENARIO.test(input.scenario)) throw new Error("Invalid scenario identifier");
  if (!/^[0-9]+\.[0-9]+\.[0-9]+$/.test(input.scenarioVersion)) throw new Error("scenarioVersion must be semver");
  if (input.environment !== "local") {
    throw new Error("Only the local environment is enabled in Simulation Lab v1");
  }
  assertInteger(input.accountCount, "accountCount", 1, 100);
  assertInteger(input.maxActions, "maxActions", 1, 5000);
  assertInteger(input.maxConcurrency, "maxConcurrency", 1, 5);
  assertInteger(input.simulatedDurationHours, "simulatedDurationHours", 1, 24 * 30);
  validTimestamp(input.asOf, "asOf");
  if (input.dryRun !== true) throw new Error("Simulation Lab v1 requires dryRun=true");
  return Object.freeze({ ...input, asOf: new Date(input.asOf).toISOString() });
}

/** Deterministic manifest: synthetic IDs are run-scoped and never resemble auth subjects. */
export function createSimulationRunManifest(
  input: SimulationRunConfig,
  createdAt: string,
): SimulationRunManifest {
  const config = validateSimulationRunConfig(input);
  const created = new Date(validTimestamp(createdAt, "createdAt")).toISOString();
  const configDigest = createHash("sha256")
    .update(JSON.stringify(config))
    .digest("hex");
  const syntheticSubjects = Object.freeze(
    Array.from({ length: config.accountCount }, (_, index) =>
      `sim:${config.runId}:acct:${String(index + 1).padStart(4, "0")}`),
  );
  return Object.freeze({
    schemaVersion: 1,
    labVersion: SIMULATION_LAB_VERSION,
    runId: config.runId,
    config,
    configDigest,
    createdAt: created,
    status: "draft",
    statusChangedAt: created,
    syntheticSubjects,
  });
}

/** Pure state transition; callers persist the returned manifest atomically. */
export function transitionSimulationRun(
  manifest: SimulationRunManifest,
  next: SimulationRunStatus,
  changedAt: string,
): SimulationRunManifest {
  if (!manifest || manifest.schemaVersion !== 1) throw new Error("Unsupported run manifest");
  if (TERMINAL.has(manifest.status)) throw new Error("Terminal runs cannot transition");
  if (!TRANSITIONS[manifest.status].includes(next)) {
    throw new Error(`Invalid simulation run transition: ${manifest.status} -> ${next}`);
  }
  const timestamp = new Date(validTimestamp(changedAt, "changedAt")).toISOString();
  if (Date.parse(timestamp) < Date.parse(manifest.statusChangedAt)) {
    throw new Error("Run status timestamp cannot move backwards");
  }
  return Object.freeze({ ...manifest, status: next, statusChangedAt: timestamp });
}

export function isTerminalSimulationRunStatus(status: SimulationRunStatus): boolean {
  return TERMINAL.has(status);
}
