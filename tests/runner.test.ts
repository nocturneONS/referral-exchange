import { describe, expect, it } from "vitest";
import { exportJson, exportMarkdown, runSimulation } from "../packages/simulation-engine/src/index.js";

const config = {
  runId: "test-run", seed: 20261209, totalUsers: 50, foundingUsers: 5,
  exchangesToGenerate: 120, asOf: "2026-12-09T10:00:00.000Z",
};

describe("simulation runner", () => {
  it("generates a deterministic run and event replay", () => {
    const a = runSimulation(config);
    const b = runSimulation(config);
    expect(a).toEqual(b);
    expect(a.summary.users).toBe(50);
    expect(a.summary.exchanges).toBe(120);
    expect(a.replay.eventCount).toBe(a.events.length);
    expect(a.replay.exchangesProposed).toBe(120);
  });
  it("keeps the complete event log globally chronological", () => {
    const result = runSimulation(config);
    for (let i = 1; i < result.events.length; i++) {
      expect(result.events[i]!.occurredAt >= result.events[i - 1]!.occurredAt).toBe(true);
      expect(result.events[i]!.sequence).toBe(i + 1);
    }
  });
  it("exports JSON and a human-readable report", () => {
    const result = runSimulation(config);
    expect(JSON.parse(exportJson(result)).runId).toBe("test-run");
    expect(exportMarkdown(result)).toContain("Replay integrity");
    expect(exportMarkdown(result)).toContain("No reputation score");
  });
});
