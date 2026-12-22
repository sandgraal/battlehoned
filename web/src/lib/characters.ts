/**
 * Where the character page's reports come from (M26-12).
 *
 * - Demo mode (no Supabase variables): report rows in M26-11's shape
 *   (`{kind, schema_version, body, synced_at}`), for the characters
 *   `fixtures/character/demo-characters.json` lists. `fixtures/reports/` is
 *   M26-11's; `fixtures/character/` holds this page's own (its README says
 *   how each was made).
 * - Supabase mode: the `reports` table (M26-11), read with the player's own
 *   session (`player.ts`) so row-level security returns only their rows.
 *   `/c/[id]` is private to its owner: without a session nothing is read.
 */

import damagedGear from "../../fixtures/character/damaged/char-gear.json";
import demoCharacters from "../../fixtures/character/demo-characters.json";
import edgeGear from "../../fixtures/character/edge/char-gear.json";
import edgeHistory from "../../fixtures/character/edge/char-history.json";
import hostileGear from "../../fixtures/character/hostile/char-gear.json";
import hostileSimc from "../../fixtures/character/hostile/char-simc.json";
import hostileTalents from "../../fixtures/character/hostile/talents-char.json";
import l30Gear from "../../fixtures/character/level-30/char-gear.json";
import l30History from "../../fixtures/character/level-30/char-history.json";
import l30Simc from "../../fixtures/character/level-30/char-simc.json";
import l30Spells from "../../fixtures/character/level-30/char-spells.json";
import l30Twink from "../../fixtures/character/level-30/char-twink.json";
import l30Talents from "../../fixtures/character/level-30/talents-char.json";
import sourcedTwink from "../../fixtures/character/sourced/char-twink.json";
import m11Gear from "../../fixtures/reports/char-gear.json";
import m11History from "../../fixtures/reports/char-history.json";
import m11Simc from "../../fixtures/reports/char-simc.json";
import m11Spells from "../../fixtures/reports/char-spells.json";
import m11Talents from "../../fixtures/reports/talents-char.json";
import m11Twink from "../../fixtures/reports/char-twink.json";
import kbBinds from "../../fixtures/keybinds/constructed/binds-list.json";
import kbCoach from "../../fixtures/keybinds/constructed/binds-coach.json";
import kbCheck from "../../fixtures/keybinds/constructed/macros-check.json";
import kbMacros from "../../fixtures/keybinds/constructed/macros-list.json";
import hostileBinds from "../../fixtures/keybinds/hostile/binds-list.json";
import hostileMacros from "../../fixtures/keybinds/hostile/macros-list.json";
import m11CharBinds from "../../fixtures/reports/char-binds.json";
import kbCharBinds from "../../fixtures/keybinds/constructed/char-binds.json";
import m11Binds from "../../fixtures/reports/binds-list.json";
import m11Coach from "../../fixtures/reports/binds-coach.json";
import m11Check from "../../fixtures/reports/macros-check.json";
import m11Macros from "../../fixtures/reports/macros-list.json";
import { supabaseConfig } from "./data";
import { characterRows, isCharacterUuid, playerRows, type PlayerDeps } from "./player";
import { isPageKind, PAGE_KINDS, readReport, type CharacterReports, type PageKind, type SyncedReport } from "./reports";

export type CharacterResult =
  | { kind: "ok"; id: string; reports: CharacterReports; unreadable: PageKind[] }
  /** Supabase is configured but nobody is signed in. */
  | { kind: "signed-out" }
  | { kind: "not-found" };

/** A character id: a demo slug or a database UUID; anything else is never queried. */
export function isCharacterId(id: string): boolean {
  return /^[a-z0-9][a-z0-9-]{0,63}$/i.test(id);
}

export { isCharacterUuid };

/**
 * Rows of the `reports` table into the page's map: the newest row of each
 * kind the page reads, each body checked against its kind. A kind the page
 * does not read is ignored; a body that is not its kind's shape is listed as
 * unreadable rather than drawn.
 */
export function collectReports(rows: unknown[]): { reports: CharacterReports; unreadable: PageKind[] } {
  const newest = new Map<PageKind, { synced_at: string; schema_version: string | null; body: unknown }>();
  for (const row of rows) {
    if (typeof row !== "object" || row === null) continue;
    const r = row as Record<string, unknown>;
    const kind = typeof r.kind === "string" ? r.kind : "";
    const syncedAt = typeof r.synced_at === "string" ? r.synced_at : null;
    if (!isPageKind(kind) || syncedAt === null || Number.isNaN(Date.parse(syncedAt))) continue;
    const have = newest.get(kind);
    if (have && Date.parse(have.synced_at) >= Date.parse(syncedAt)) continue;
    newest.set(kind, {
      synced_at: syncedAt,
      schema_version:
        typeof r.schema_version === "string" && /^[0-9a-f]{16}$/.test(r.schema_version) ? r.schema_version : null,
      body: r.body,
    });
  }
  const reports: CharacterReports = {};
  const unreadable: PageKind[] = [];
  const put = (kind: PageKind, row: { synced_at: string; schema_version: string | null; body: unknown }) => {
    const body = readReport(kind, row.body);
    if (body === null) {
      unreadable.push(kind);
      return;
    }
    const synced: SyncedReport = { kind, synced_at: row.synced_at, schema_version: row.schema_version, body };
    // readReport checked the body against this kind, so the map's own typing holds.
    (reports as Record<PageKind, SyncedReport>)[kind] = synced;
  };
  for (const kind of PAGE_KINDS) {
    const row = newest.get(kind);
    if (row) put(kind, row);
  }
  return { reports, unreadable };
}

// ─── demo ───────────────────────────────────────────────────────────────────

const DEMO_ROWS: Record<string, unknown> = {
  "level-30/char-gear": l30Gear,
  "level-30/char-twink": l30Twink,
  "level-30/talents-char": l30Talents,
  "level-30/char-spells": l30Spells,
  "level-30/char-simc": l30Simc,
  "level-30/char-history": l30History,
  "reports/char-gear": m11Gear,
  "reports/talents-char": m11Talents,
  "reports/char-twink": m11Twink,
  "reports/char-spells": m11Spells,
  "reports/char-simc": m11Simc,
  "reports/char-history": m11History,
  "hostile/char-gear": hostileGear,
  "hostile/char-simc": hostileSimc,
  "hostile/talents-char": hostileTalents,
  "damaged/char-gear": damagedGear,
  "reports/char-binds": m11CharBinds,
  "reports/binds-list": m11Binds,
  "reports/binds-coach": m11Coach,
  "reports/macros-list": m11Macros,
  "reports/macros-check": m11Check,
  "keybinds/constructed/char-binds": kbCharBinds,
  "keybinds/constructed/binds-list": kbBinds,
  "keybinds/constructed/binds-coach": kbCoach,
  "keybinds/constructed/macros-list": kbMacros,
  "keybinds/constructed/macros-check": kbCheck,
  "keybinds/hostile/binds-list": hostileBinds,
  "keybinds/hostile/macros-list": hostileMacros,
  "edge/char-gear": edgeGear,
  "edge/char-history": edgeHistory,
  "sourced/char-twink": sourcedTwink,
};

interface DemoCharacter {
  id: string;
  rows: string[];
}

function demoList(): DemoCharacter[] {
  return demoCharacters.characters;
}

export function demoCharacterIds(): string[] {
  return demoList().map((c) => c.id);
}

/** The demo character the site's nav links to. */
export const DEMO_CHARACTER = "sandgraal-rizzen";

/** A demo character's report rows as `wowlab sync` sends them; null for no such character. */
export function demoRows(id: string): unknown[] | null {
  return demoList().find((c) => c.id === id)?.rows.map((key) => DEMO_ROWS[key]) ?? null;
}

/** The demo characters the header's picker offers: the two real saves, by level. */
export function demoRoster(): { id: string; label: string }[] {
  return [
    { id: DEMO_CHARACTER, label: "30 · Sandgraal" },
    { id: `${DEMO_CHARACTER}-13`, label: "13 · Sandgraal" },
  ];
}

/** Whether `/c/<id>/…` can name a character: a demo one, or with a database a uuid. */
export function isKnownRoute(id: string, env: Env = process.env): boolean {
  return isDemo(env) ? demoCharacterIds().includes(id) : isCharacterUuid(id);
}

export function demoCharacter(id: string): CharacterResult {
  const found = demoList().find((c) => c.id === id);
  if (!found) return { kind: "not-found" };
  const rows = found.rows.map((key) => DEMO_ROWS[key]);
  return { kind: "ok", id, ...collectReports(rows) };
}

// ─── supabase ───────────────────────────────────────────────────────────────

type Env = Record<string, string | undefined>;

/** Whether this process renders from the demo fixtures. */
export function isDemo(env: Env = process.env): boolean {
  return supabaseConfig(env) === null;
}

/** The character page's data: the demo's, or the signed-in player's own reports. */
export async function getCharacter(
  id: string,
  env: Env = process.env,
  deps: PlayerDeps = {},
): Promise<CharacterResult> {
  if (!isCharacterId(id)) return { kind: "not-found" };
  if (isDemo(env)) return demoCharacter(id);
  const got = await characterRows(id, PAGE_KINDS, { ...deps, env });
  return got.kind === "ok" ? { kind: "ok", id, ...collectReports(got.rows) } : got;
}

// ─── the player's other characters' keys (M26-13) ───────────────────────────

/** Another character of the player's, with the lines of its synced bindings file. */
export interface KeySource {
  id: string;
  /** Its character folder, raw (shown through `visible`). */
  folder: string;
  bindings: { key: string; action: string }[];
}

function keySource(id: string, result: CharacterResult): KeySource | null {
  if (result.kind !== "ok") return null;
  const body = result.reports["binds list"]?.body;
  if (!body) return null;
  const bindings: KeySource["bindings"] = [];
  for (const b of Array.isArray(body.bindings) ? (body.bindings as unknown[]) : []) {
    const r = (typeof b === "object" && b !== null ? b : {}) as Record<string, unknown>;
    if (typeof r.key === "string" && r.key && typeof r.action === "string") bindings.push({ key: r.key, action: r.action });
  }
  const spec = typeof body.character === "string" ? body.character : "";
  return { id, folder: spec.slice(spec.lastIndexOf("/") + 1) || id, bindings };
}

/**
 * The player's other characters that have a synced `binds list`, for "Copy
 * the keys of another character". In the demo, the other demo characters;
 * signed in, the player's own rows under row-level security.
 */
export async function getKeySources(id: string, env: Env = process.env, deps: PlayerDeps = {}): Promise<KeySource[]> {
  let results: [string, CharacterResult][];
  if (isDemo(env)) {
    results = demoCharacterIds().map((other) => [other, demoCharacter(other)]);
  } else {
    const got = await playerRows(["binds list"], { ...deps, env });
    if (got.kind !== "ok") return [];
    const byCharacter = new Map<string, unknown[]>();
    for (const row of got.rows) {
      const other = (row as Record<string, unknown> | null)?.character_id;
      if (typeof other !== "string") continue;
      byCharacter.set(other, [...(byCharacter.get(other) ?? []), row]);
    }
    results = [...byCharacter].map(([other, rows]) => [other, { kind: "ok", id: other, ...collectReports(rows) }]);
  }
  const out: KeySource[] = [];
  for (const [other, result] of results) {
    if (other === id) continue;
    const source = keySource(other, result);
    if (source && source.bindings.length) out.push(source);
  }
  return out;
}
