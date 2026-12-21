// Probe from review of m1/05-compiler-simulator (PR #57); reproduces a Random
// Loop with a huge Repeat spinning through empty repetitions unbudgeted: the
// pool is empty after the first repetition, nothing is pushed, nothing is
// charged, and the loop still runs `Repeat` times. Sequential / Priority /
// ReversePriority (the positive control) throw CompileBudgetError at once.
import { describe, expect, it } from "vitest";

import { CompileBudgetError, compile, type Version } from "../../src";

const cast = { Type: "Action", type: "macro", macro: "/cast 1" };
const loopOf = (StepFunction: string, Repeat: string): Version =>
  ({ Actions: [{ Type: "Loop", StepFunction, Repeat, 1: cast }] }) as unknown as Version;

function timed(fn: () => unknown): { ms: number; error?: unknown } {
  const t0 = performance.now();
  try {
    fn();
    return { ms: performance.now() - t0 };
  } catch (error) {
    return { ms: performance.now() - t0, error };
  }
}

describe("huge Repeat on a one-child Loop", () => {
  it.each(["Sequential", "Priority", "ReversePriority"])(
    "%s Repeat 1e9: CompileBudgetError well under a second (positive control)",
    (sf) => {
      const r = timed(() => compile(loopOf(sf, "1000000000")));
      expect(r.error).toBeInstanceOf(CompileBudgetError);
      expect(r.ms).toBeLessThan(500);
    },
  );

  it("Random Repeat 1e8: finishes under a second (or throws CompileBudgetError)", () => {
    const r = timed(() => compile(loopOf("Random", "100000000")));
    // eslint-disable-next-line no-console
    console.log(
      "Random 1e8:",
      r.error ? (r.error as Error).name : "returned",
      Math.round(r.ms),
      "ms",
    );
    expect(r.ms).toBeLessThan(1000);
  });

  it("Random Repeat 1e9: finishes under a second (or throws CompileBudgetError)", () => {
    const r = timed(() => compile(loopOf("Random", "1000000000")));
    // eslint-disable-next-line no-console
    console.log(
      "Random 1e9:",
      r.error ? (r.error as Error).name : "returned",
      Math.round(r.ms),
      "ms",
    );
    expect(r.ms).toBeLessThan(1000);
  });
});
