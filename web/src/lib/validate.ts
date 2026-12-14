import type {
  ClassRecord,
  ClassToken,
  DeathRecord,
  MatchSummary,
  OpponentRecord,
  PlayerRef,
  PlayerStats,
  PublicDeath,
  PublicRecap,
} from "./types";

/**
 * Runtime checks for data that crosses into the site: the demo fixtures and
 * rows read from Supabase. A check fails closed: a value that does not have
 * the expected shape is rejected, never guessed at. M26-05's generated schema
 * replaces the shapes; the fail-closed rule stays.
 */

const CLASSES: ReadonlySet<string> = new Set([
  "WARRIOR",
  "PALADIN",
  "HUNTER",
  "ROGUE",
  "PRIEST",
  "SHAMAN",
  "MAGE",
  "WARLOCK",
  "DRUID",
]);

export class ShapeError extends Error {}

type Obj = Record<string, unknown>;

function obj(v: unknown, where: string): Obj {
  if (typeof v !== "object" || v === null || Array.isArray(v)) {
    throw new ShapeError(`${where}: expected an object`);
  }
  return v as Obj;
}

function str(o: Obj, key: string, where: string): string {
  const v = o[key];
  if (typeof v !== "string") throw new ShapeError(`${where}.${key}: expected a string`);
  return v;
}

function num(o: Obj, key: string, where: string): number {
  const v = o[key];
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0) {
    throw new ShapeError(`${where}.${key}: expected a non-negative number`);
  }
  return v;
}

function arr(o: Obj, key: string, where: string): unknown[] {
  const v = o[key];
  if (!Array.isArray(v)) throw new ShapeError(`${where}.${key}: expected an array`);
  return v;
}

function oneOf<T extends string>(o: Obj, key: string, allowed: readonly T[], where: string): T {
  const v = str(o, key, where);
  if (!(allowed as readonly string[]).includes(v)) {
    throw new ShapeError(`${where}.${key}: unexpected value`);
  }
  return v as T;
}

function cls(o: Obj, key: string, where: string): ClassToken {
  const v = str(o, key, where);
  if (!CLASSES.has(v)) throw new ShapeError(`${where}.${key}: unknown class`);
  return v as ClassToken;
}

function player(v: unknown, where: string): PlayerRef {
  const o = obj(v, where);
  return {
    name: str(o, "name", where),
    realm: str(o, "realm", where),
    class: cls(o, "class", where),
    faction: oneOf(o, "faction", ["Alliance", "Horde"] as const, where),
    level: num(o, "level", where),
  };
}

function stats(v: unknown, where: string): PlayerStats {
  const o = obj(v, where);
  return {
    damage: num(o, "damage", where),
    healing: num(o, "healing", where),
    killing_blows: num(o, "killing_blows", where),
    deaths: num(o, "deaths", where),
  };
}

function classRecord(v: unknown, where: string): ClassRecord {
  const o = obj(v, where);
  return { class: cls(o, "class", where), kills: num(o, "kills", where), deaths: num(o, "deaths", where) };
}

function death(v: unknown, where: string): DeathRecord {
  const o = obj(v, where);
  return {
    at_s: num(o, "at_s", where),
    killer_name: str(o, "killer_name", where),
    killer_class: cls(o, "killer_class", where),
    ability: str(o, "ability", where),
  };
}

function publicDeath(v: unknown, where: string): PublicDeath {
  const o = obj(v, where);
  return {
    at_s: num(o, "at_s", where),
    killer_class: cls(o, "killer_class", where),
    ability: str(o, "ability", where),
  };
}

function opponent(v: unknown, where: string): OpponentRecord {
  const o = obj(v, where);
  return {
    name: str(o, "name", where),
    realm: str(o, "realm", where),
    class: cls(o, "class", where),
    kills: num(o, "kills", where),
    deaths: num(o, "deaths", where),
  };
}

const STATUS = ["provisional", "final"] as const;
const RESULT = ["win", "loss", "draw"] as const;

/** A full summary: the player's own, with opponent names. */
export function parseMatchSummary(v: unknown, where = "summary"): MatchSummary {
  const o = obj(v, where);
  if (o.schema_version !== 1) throw new ShapeError(`${where}.schema_version: expected 1`);
  return {
    schema_version: 1,
    match_id: str(o, "match_id", where),
    status: oneOf(o, "status", STATUS, where),
    map: str(o, "map", where),
    bracket: str(o, "bracket", where),
    result: oneOf(o, "result", RESULT, where),
    started_at: str(o, "started_at", where),
    duration_s: num(o, "duration_s", where),
    player: player(o.player, `${where}.player`),
    stats: stats(o.stats, `${where}.stats`),
    killed_by: arr(o, "killed_by", where).map((d, i) => death(d, `${where}.killed_by[${i}]`)),
    opponents: arr(o, "opponents", where).map((d, i) => opponent(d, `${where}.opponents[${i}]`)),
    classes: arr(o, "classes", where).map((d, i) => classRecord(d, `${where}.classes[${i}]`)),
  };
}

/**
 * A public recap row. Rebuilt from an allowlist, so a column the row should
 * not have had (a killer's name, an opponent list) is dropped here even if a
 * database view leaks it.
 */
export function parsePublicRecap(v: unknown, where = "recap"): PublicRecap {
  const o = obj(v, where);
  return {
    match_id: str(o, "match_id", where),
    status: oneOf(o, "status", STATUS, where),
    map: str(o, "map", where),
    bracket: str(o, "bracket", where),
    result: oneOf(o, "result", RESULT, where),
    started_at: str(o, "started_at", where),
    duration_s: num(o, "duration_s", where),
    player: player(o.player, `${where}.player`),
    stats: stats(o.stats, `${where}.stats`),
    killed_by: arr(o, "killed_by", where).map((d, i) => publicDeath(d, `${where}.killed_by[${i}]`)),
    classes: arr(o, "classes", where).map((d, i) => classRecord(d, `${where}.classes[${i}]`)),
    opponent_count: num(o, "opponent_count", where),
  };
}
