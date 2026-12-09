import { describe, expect, it } from "vitest";
import { SeededRandom } from "../packages/simulation-engine/src/prng.js";

describe("SeededRandom", () => {
  it("replays the same sequence for the same seed", () => {
    const a = new SeededRandom(42), b = new SeededRandom(42);
    expect(Array.from({ length: 20 }, () => a.next())).toEqual(Array.from({ length: 20 }, () => b.next()));
  });
  it("produces values in [0, 1)", () => {
    const rng = new SeededRandom(7);
    for (let i = 0; i < 500; i++) expect(rng.next()).toBeGreaterThanOrEqual(0);
    const check = new SeededRandom(7);
    for (let i = 0; i < 500; i++) expect(check.next()).toBeLessThan(1);
  });
  it("rejects invalid ranges and empty picks", () => {
    const rng = new SeededRandom(1);
    expect(() => rng.int(3, 2)).toThrow();
    expect(() => rng.pick([])).toThrow();
  });
});
