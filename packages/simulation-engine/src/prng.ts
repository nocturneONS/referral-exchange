/**
 * Mulberry32 deterministic PRNG. Simulation-only: never use for security,
 * credentials, identity tokens, or any production cryptographic purpose.
 */
export class SeededRandom {
  private state: number;
  constructor(seed: number) { this.state = seed >>> 0; }

  next(): number {
    let t = (this.state += 0x6D2B79F5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  int(min: number, max: number): number {
    if (!Number.isInteger(min) || !Number.isInteger(max) || max < min) {
      throw new RangeError("Expected integer bounds with max >= min");
    }
    return min + Math.floor(this.next() * (max - min + 1));
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new RangeError("Cannot pick from an empty list");
    return items[this.int(0, items.length - 1)]!;
  }

  bool(probability = 0.5): boolean {
    if (probability < 0 || probability > 1) throw new RangeError("Probability must be between 0 and 1");
    return this.next() < probability;
  }
}
