/**
 * `@gse/rotations` — per-spec rotation templates and spec coverage.
 *
 * A template is data, not code: an ordered priority of spell ids for one spec
 * with provenance on every line and an unlock per line. The AIO wizard (M4)
 * filters it by the player's level against `@gse/wow-data` and compiles the
 * result through `@gse/core`.
 *
 * Templates are hand-authored for Fire (63), Retribution (70) and Fury (72)
 * (M3-03) and drafted from SimulationCraft APLs for the other damage and tank
 * specs (M3-04, M10-01). Where a one-button rotation is a poor fit — healers,
 * and the mitigation half of a tank's kit — `coverage.ts` answers the spec
 * with an honest scope note instead (or in addition to) a template.
 */
export * from "./coverage";
export * from "./generate";
export * from "./macro";
export * from "./schema";
export * from "./spell-data";
export * from "./templates-registry";
export * from "./timeline";
