import { describe, expect, it } from "vitest";
import { EventStore } from "../packages/simulation-engine/src/event-store.js";
import { replayEvents } from "../packages/simulation-engine/src/replay.js";

const event = (id: string, occurredAt: string) => ({
  id, runId: "run-test", occurredAt, type: "account.created" as const,
  aggregateId: "acct_1", payload: { nested: { value: 1 } },
});

describe("EventStore", () => {
  it("appends immutable copies with contiguous sequence numbers", () => {
    const store = new EventStore();
    const source = event("e1", "2026-01-01T00:00:00.000Z");
    store.append(source);
    source.payload.nested.value = 99;
    const returned = store.all();
    expect(returned[0]!.sequence).toBe(1);
    expect((returned[0]!.payload as any).nested.value).toBe(1);
    (returned[0]!.payload as any).nested.value = 77;
    expect((store.all()[0]!.payload as any).nested.value).toBe(1);
  });
  it("rejects duplicate IDs and out-of-order events", () => {
    const store = new EventStore();
    store.append(event("e1", "2026-01-02T00:00:00.000Z"));
    expect(() => store.append(event("e1", "2026-01-03T00:00:00.000Z"))).toThrow();
    expect(() => store.append(event("e2", "2026-01-01T00:00:00.000Z"))).toThrow();
  });
  it("replays the log and rejects sequence gaps", () => {
    const store = new EventStore();
    store.append(event("e1", "2026-01-01T00:00:00.000Z"));
    expect(replayEvents(store.all()).accountsCreated).toBe(1);
    expect(() => replayEvents([{ ...store.all()[0]!, sequence: 3 }])).toThrow();
  });
});
