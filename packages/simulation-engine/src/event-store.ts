import type { SimulationEvent, SimulationEventType } from "../../domain/src/types.js";

export interface NewSimulationEvent<T = Record<string, unknown>> {
  id: string;
  runId: string;
  occurredAt: string;
  type: SimulationEventType;
  aggregateId: string;
  payload: T;
}

/** In-memory append-only event log. Events are copied on write and read. */
export class EventStore {
  private readonly events: SimulationEvent[] = [];
  private readonly ids = new Set<string>();
  private lastTimestamp = "";

  append<T>(input: NewSimulationEvent<T>): SimulationEvent<T> {
    if (this.ids.has(input.id)) throw new Error(`Duplicate event id: ${input.id}`);
    if (!Number.isFinite(Date.parse(input.occurredAt))) throw new Error("Invalid event timestamp");
    if (this.lastTimestamp && input.occurredAt < this.lastTimestamp) {
      throw new Error("Events must be appended in chronological order");
    }
    const event: SimulationEvent<T> = structuredClone({
      ...input,
      sequence: this.events.length + 1,
    });
    this.events.push(event as SimulationEvent);
    this.ids.add(event.id);
    this.lastTimestamp = event.occurredAt;
    return structuredClone(event);
  }

  appendMany(inputs: NewSimulationEvent[]): SimulationEvent[] {
    return inputs.map((event) => this.append(event));
  }

  all(): SimulationEvent[] {
    return structuredClone(this.events);
  }

  byAggregate(aggregateId: string): SimulationEvent[] {
    return this.events.filter((event) => event.aggregateId === aggregateId).map((event) => structuredClone(event));
  }

  get length(): number { return this.events.length; }
}
