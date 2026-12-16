import type {
  ClassRecord,
  ClassToken,
  DeathRecord,
  MatchSummary,
  OpponentRecord,
  PlayerRef,
  PlayerStats,
  PublicRecap,
  TeamScore,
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
const RESULT = ["win", "loss", "draw", "unknown"] as const;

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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function optStr(o: Obj, key: string, where: string): string | null {
  const v = o[key];
  if (v === null || v === undefined) return null;
  if (typeof v !== "string") throw new ShapeError(`${where}.${key}: expected a string or null`);
  return v;
}

function optNum(o: Obj, key: string, where: string): number | null {
  const v = o[key];
  if (v === null || v === undefined) return null;
  return num(o, key, where);
}

/** A class name as the database holds it ("Warrior", "WARRIOR"), or null. */
export function classToken(v: string | null): ClassToken | null {
  if (v === null) return null;
  const token = v.trim().toUpperCase();
  return CLASSES.has(token) ? (token as ClassToken) : null;
}

/** One entry of the row's public `classes` array: {class_name, opponents, wins, losses}. */
function rowClass(v: unknown, where: string): ClassRecord | null {
  const o = obj(v, where);
  const token = classToken(optStr(o, "class_name", where));
  if (token === null) return null;
  return { class: token, kills: num(o, "wins", where), deaths: num(o, "losses", where) };
}

function bool(o: Obj, key: string, where: string): boolean {
  const v = o[key];
  if (typeof v !== "boolean") throw new ShapeError(`${where}.${key}: expected a boolean`);
  return v;
}

function teamScore(v: unknown, where: string): TeamScore | null {
  if (v === null || v === undefined) return null;
  const o = obj(v, where);
  return { player_team: num(o, "player_team", where), enemy_team: num(o, "enemy_team", where) };
}

/**
 * A row from the database's `public_recap(recap_id)` function (the
 * `public_recaps` view's columns), as a `PublicRecap`. Built from an
 * allowlist, field by field: a column the row should not have had (an
 * opponent list, the private summary) is never read, so a leak in the view
 * stops here too (ADR-0050 decision 7). For an unclaimed character
 * (`character_claimed` false) no name or realm is read at all, whatever the
 * row holds: the page shows "An unclaimed character" with class and level.
 */
export function publicRecapFromRow(v: unknown, where = "recap"): PublicRecap {
  const o = obj(v, where);
  const claimed = bool(o, "character_claimed", where);
  const id = str(o, "id", where);
  if (!UUID.test(id)) throw new ShapeError(`${where}.id: expected a UUID`);
  const classesRaw = arr(o, "classes", where);
  const classes: ClassRecord[] = [];
  let opponents = 0;
  for (const [i, c] of classesRaw.entries()) {
    const at = `${where}.classes[${i}]`;
    opponents += num(obj(c, at), "opponents", at);
    const rec = rowClass(c, at);
    if (rec) classes.push(rec);
  }
  return {
    match_id: id,
    status: oneOf(o, "status", STATUS, where),
    map: str(o, "map_name", where),
    bracket: optStr(o, "bracket", where),
    result: oneOf(o, "result", RESULT, where),
    started_at: str(o, "started_at", where),
    duration_s: num(o, "duration_seconds", where),
    player: {
      name: claimed ? optStr(o, "character_name", where) : null,
      realm: claimed ? optStr(o, "character_realm", where) : null,
      class: classToken(optStr(o, "character_class", where)),
      faction: null,
      // The match's own level only: the character's level now is not the level then.
      level: optNum(o, "level", where),
    },
    stats: {
      damage: num(o, "damage", where),
      healing: num(o, "healing", where),
      killing_blows: num(o, "killing_blows", where),
      deaths: num(o, "deaths", where),
    },
    // Who killed the player is private in the database: never on this row.
    killed_by: [],
    classes,
    opponent_count: opponents,
    team_score: teamScore(o.team_score, `${where}.team_score`),
  };
}
