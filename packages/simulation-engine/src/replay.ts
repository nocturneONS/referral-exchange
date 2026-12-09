import type { SimulationEvent } from "../../domain/src/types.js";

export interface ReplayState {
  eventCount: number;
  accountsCreated: number;
  exchangesProposed: number;
  exchangesCompleted: number;
  exchangesDisputed: number;
  securityFlags: number;
  lastSequence: number;
}

export function replayEvents(events: SimulationEvent[]): ReplayState {
  const state: ReplayState = {
    eventCount: 0, accountsCreated: 0, exchangesProposed: 0,
    exchangesCompleted: 0, exchangesDisputed: 0, securityFlags: 0, lastSequence: 0,
  };
  const ids = new Set<string>();
  let lastTime = "";
  for (const event of events) {
    if (ids.has(event.id)) throw new Error(`Duplicate event id during replay: ${event.id}`);
    if (event.sequence !== state.lastSequence + 1) throw new Error("Event sequence is not contiguous");
    if (lastTime && event.occurredAt < lastTime) throw new Error("Event log is not chronological");
    ids.add(event.id);
    lastTime = event.occurredAt;
    state.eventCount++;
    state.lastSequence = event.sequence;
    switch (event.type) {
      case "account.created": state.accountsCreated++; break;
      case "exchange.proposed": state.exchangesProposed++; break;
      case "exchange.completed": state.exchangesCompleted++; break;
      case "exchange.disputed": state.exchangesDisputed++; break;
      case "security.flagged": state.securityFlags++; break;
      case "account.verified":
      case "exchange.accepted": break;
    }
  }
  return state;
}
