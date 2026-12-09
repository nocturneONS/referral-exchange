import type { PopulationConfig, SimulationEvent, SyntheticExchange } from "../../domain/src/types.js";
import { EventStore } from "./event-store.js";
import { generatePopulation } from "./population.js";
import { generateExchanges } from "./scenarios.js";
import { replayEvents } from "./replay.js";

export interface SimulationRunConfig extends PopulationConfig {
  runId: string;
  exchangesToGenerate: number;
  completionRate?: number;
  disputeRate?: number;
}

export interface SimulationResult {
  runId: string;
  seed: number;
  generatedAt: string;
  population: ReturnType<typeof generatePopulation>;
  exchanges: SyntheticExchange[];
  events: SimulationEvent[];
  replay: ReturnType<typeof replayEvents>;
  summary: {
    users: number; foundingUsers: number; newcomerUsers: number; exchanges: number;
    completed: number; disputed: number; pending: number; eventCount: number;
  };
}

export function runSimulation(config: SimulationRunConfig): SimulationResult {
  if (!config.runId.trim()) throw new Error("runId is required");
  const population = generatePopulation(config);
  const exchanges = generateExchanges(population.accounts, {
    runId: config.runId, seed: config.seed ^ 0x5f3759df, asOf: config.asOf,
    exchangesToGenerate: config.exchangesToGenerate,
    completionRate: config.completionRate, disputeRate: config.disputeRate,
  });

  // Collect first; append only after sorting the complete timeline.
  const drafts: Array<Omit<SimulationEvent, "sequence">> = [];
  let eventIndex = 0;
  const emit = (occurredAt: string, type: SimulationEvent["type"], aggregateId: string, payload: Record<string, unknown>) => {
    drafts.push({
      id: `evt_${config.runId}_${String(++eventIndex).padStart(7, "0")}`,
      runId: config.runId, occurredAt, type, aggregateId, payload,
    });
  };
  for (const account of population.accounts) {
    emit(account.createdAt, "account.created", account.id, {
      kind: account.kind, verification: account.verification, archetype: account.archetype,
    });
    if (account.verification !== "none") emit(account.createdAt, "account.verified", account.id, { tier: account.verification });
  }
  for (const exchange of exchanges) {
    emit(exchange.createdAt, "exchange.proposed", exchange.id, {
      participantA: exchange.participantA, participantB: exchange.participantB, scenarioTag: exchange.scenarioTag,
    });
    if (exchange.status !== "proposed") emit(exchange.createdAt, "exchange.accepted", exchange.id, { status: exchange.status });
    if (exchange.status === "completed") emit(exchange.createdAt, "exchange.completed", exchange.id, { outcome: exchange.outcome });
    if (exchange.status === "disputed") emit(exchange.createdAt, "exchange.disputed", exchange.id, { outcome: exchange.outcome });
  }
  drafts.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id));
  const store = new EventStore();
  for (const draft of drafts) store.append(draft);
  const events = store.all();
  const replay = replayEvents(events);
  const completed = exchanges.filter(x => x.status === "completed").length;
  const disputed = exchanges.filter(x => x.status === "disputed").length;
  return {
    runId: config.runId, seed: config.seed, generatedAt: new Date(config.asOf).toISOString(),
    population, exchanges, events, replay,
    summary: {
      users: population.accounts.length,
      foundingUsers: population.accounts.filter(x => x.kind === "founding").length,
      newcomerUsers: population.accounts.filter(x => x.kind === "newcomer").length,
      exchanges: exchanges.length, completed, disputed,
      pending: exchanges.length - completed - disputed, eventCount: events.length,
    },
  };
}
