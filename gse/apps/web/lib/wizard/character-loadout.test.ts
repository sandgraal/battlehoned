import type { SpellResolver } from "@gse/core";
import { describe, expect, it } from "vitest";

import { loadoutTalentSet, resolverWithLoadout } from "./character-loadout";

/**
 * M7-04: the wizard derives this character's known-spell set from the imported
 * talent loadout. `resolverWithLoadout` widens `knownAt` with the loadout's
 * talent ids while leaving name/icon resolution to the underlying
 * `@gse/wow-data` resolver — CONVENIENCE ONLY (ADR-0007), never a game-data
 * source.
 */

/** A tiny stub resolver: knows one baseline spell at level 10, and names two ids. */
function stubResolver(): SpellResolver {
  const names = new Map<number, string>([
    [100, "Baseline Strike"],
    [200, "Named Talent"],
  ]);
  return {
    nameOf: (id) => names.get(id),
    idOf: (name) => [...names].find(([, n]) => n === name)?.[0],
    iconOf: () => undefined,
    knownAt: (_specId, level) => (level >= 10 ? new Set([100]) : new Set<number>()),
  };
}

describe("resolverWithLoadout", () => {
  it("unions the loadout's talent ids into knownAt on top of the spec baseline", () => {
    const resolver = resolverWithLoadout(stubResolver(), [200, 300]);
    const known = resolver.knownAt(70, 10);
    expect(known.has(100)).toBe(true); // spec baseline
    expect(known.has(200)).toBe(true); // loadout talent (resolvable name)
    expect(known.has(300)).toBe(true); // loadout talent (no name in data)
  });

  it("adds the loadout talents even when the baseline is empty at a low level", () => {
    const resolver = resolverWithLoadout(stubResolver(), [200]);
    const known = resolver.knownAt(70, 1);
    expect(known.has(100)).toBe(false); // baseline learns nothing yet
    expect(known.has(200)).toBe(true); // but the talent is still on the loadout
  });

  it("leaves name / icon resolution to the underlying resolver (names never come from the loadout)", () => {
    const resolver = resolverWithLoadout(stubResolver(), [200, 300]);
    expect(resolver.nameOf(200)).toBe("Named Talent");
    // An id the game data has no name for stays nameless — the caller falls back
    // to the bare id; we never invent a name from the loadout.
    expect(resolver.nameOf(300)).toBeUndefined();
  });

  it("returns the same resolver instance when there are no talent ids (spec baseline path)", () => {
    const base = stubResolver();
    expect(resolverWithLoadout(base, [])).toBe(base);
    expect(resolverWithLoadout(base)).toBe(base);
  });

  it("does not mutate the underlying resolver's known set", () => {
    const base = stubResolver();
    const wrapped = resolverWithLoadout(base, [999]);
    wrapped.knownAt(70, 10);
    expect(base.knownAt(70, 10).has(999)).toBe(false);
  });
});

describe("loadoutTalentSet", () => {
  it("builds a set from the ids, and an empty set from nothing", () => {
    expect([...loadoutTalentSet([1, 2, 2, 3])].sort((a, b) => a - b)).toEqual([1, 2, 3]);
    expect(loadoutTalentSet().size).toBe(0);
    expect(loadoutTalentSet([]).size).toBe(0);
  });
});
