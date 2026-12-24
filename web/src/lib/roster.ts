/**
 * My characters (M27-04): one card for each synced character, and one for
 * each character Blizzard listed that no computer has sent yet. Server-only.
 *
 * - Demo mode: the two real demo saves and one constructed listing.
 * - Supabase mode: `characters`, `bnet_listed` and `reports` under the
 *   player's own session, so row-level security returns only their rows.
 *   Nothing is read without a session, and the service key is never used.
 *
 * Every figure comes from a synced report or the character's row; gains are
 * the last two saves of `char history`.
 */

import "server-only";

import { cookies } from "next/headers";

import type { CharGearReport, CharHistoryReport } from "@/generated/reports";

import { playerClient } from "./account";
import { ACCESS_COOKIE } from "./authRoutes";
import { timelineView } from "./character";
import { demoRoster, demoRows } from "./characters";
import { DEMO_LISTED_NAMES } from "./demoblizzard";
import { supabaseConfig, type SupabaseConfig } from "./data";
import { classByToken, classIconUrl, iconUrl, raceByToken, raceIconUrl } from "./gamenames";
import { loadRows, type LoadedReports } from "./reportstore";
import { visible } from "./safetext";

export const CARD_KINDS = ["char gear", "char show", "char history", "talents char"] as const;
type Kind = (typeof CARD_KINDS)[number];

export interface Named {
  name: string;
  /** On Blizzard's render host; null when the site has no icon for it. */
  icon: string | null;
}

export type Gains =
  /** `char history` holds one save: nothing to compare. */
  | { kind: "first" }
  | {
      kind: "since";
      /** When the save before was made. */
      since: string;
      levelFrom: number | null;
      levelTo: number | null;
      itemLevelFrom: string | null;
      itemLevelTo: string | null;
      gearChanges: number;
    };

export interface SyncedCard {
  id: string;
  name: string;
  realm: string | null;
  region: string | null;
  level: number | null;
  classToken: string | null;
  cls: Named | null;
  race: Named | null;
  spec: Named | null;
  itemLevel: string | null;
  /** Null when no `char history` was synced. */
  gains: Gains | null;
  syncedAt: string | null;
  /** A synced report this page could not read. */
  unreadable: boolean;
}

export interface ListedCard {
  region: string;
  name: string;
}

export type RosterResult =
  | {
      kind: "ok";
      synced: SyncedCard[];
      /** Listed by Blizzard and not synced; null when the list could not be read. */
      listed: ListedCard[] | null;
    }
  | { kind: "signed-out" };

type Obj = Record<string, unknown>;

const obj = (v: unknown): Obj => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const count = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const oneDecimal = (v: number | null): string | null => (v === null ? null : v.toFixed(1));

/** `First-Second`, as synced and as Blizzard lists it, in the game's form. */
function gameName(name: string): string {
  return visible(name.replace("-", " "));
}

/**
 * The talent tree with the most points, from `talents char`: its trees are
 * named by their place (left, middle, right), which is the order the class's
 * trees are listed in. Else the recorded spec name, when it names a tree. A
 * tie or neither is null.
 */
function specOf(classToken: string | null, gear: Obj, talents: Obj, region: string): Named | null {
  const trees = classByToken(classToken)?.specs ?? [];
  const places = ["left", "middle", "right"];
  const spent = list(obj(talents.plan).classic_points)
    .map((p) => ({ tree: trees[places.indexOf(String(obj(p).label))], spent: count(obj(p).spent) ?? 0 }))
    .filter((p) => p.tree !== undefined && p.spent > 0)
    .sort((a, b) => b.spent - a.spent);
  const [first, second] = spent;
  const named = text(obj(gear.names).spec)?.toLowerCase();
  const found =
    first && (!second || second.spent < first.spent) ? first.tree : trees.find((t) => t.name.toLowerCase() === named);
  return found ? { name: found.name, icon: iconUrl(found.icon, region) } : null;
}

/** The last save of `char history` against the save before it. */
export function gainsOf(history: CharHistoryReport): Gains | null {
  const view = timelineView(history);
  const last = view.points.at(-1);
  const before = view.points.at(-2);
  if (!last) return null;
  if (!before) return { kind: "first" };
  return {
    kind: "since",
    since: before.savedAt,
    levelFrom: before.level,
    levelTo: last.level,
    itemLevelFrom: oneDecimal(before.itemLevel),
    itemLevelTo: oneDecimal(last.itemLevel),
    gearChanges: view.entries[0]?.changes.filter((c) => c.kind === "gear").length ?? 0,
  };
}

export interface Base {
  id: string;
  name: string;
  realm: string | null;
  region: string | null;
  level: number | null;
  classToken: string | null;
  snapshotAt: string | null;
}

/** One card from a character's row and its loaded reports. */
export function card(base: Base, reports: LoadedReports<Kind>): SyncedCard {
  const gear = obj(reports["char gear"].report);
  const show = obj(reports["char show"].report);
  const identity: Obj = { ...obj(show.identity), ...obj(gear.identity) };
  const region = base.region && iconUrl("x", base.region) ? base.region : "us";
  const classToken = text(identity.class_file) ?? base.classToken;
  const cls = classByToken(classToken);
  const raceId = count(identity.race_id);
  const race = raceByToken(raceId ?? text(obj(gear.names).race));
  const sex = count(identity.sex);

  let gains: Gains | null = null;
  let unreadable = CARD_KINDS.some((k) => reports[k].unreadable);
  const history = reports["char history"].report;
  if (history) {
    try {
      gains = gainsOf(history);
    } catch {
      unreadable = true;
    }
  }

  const times = [base.snapshotAt, ...CARD_KINDS.map((k) => reports[k].synced_at)]
    .filter((t): t is string => t !== null && !Number.isNaN(Date.parse(t)))
    .sort((a, b) => Date.parse(b) - Date.parse(a));
  const average = count(obj((gear as Partial<CharGearReport>).average).equipped);

  return {
    id: base.id,
    name: gameName(base.name),
    realm: base.realm === null ? null : visible(base.realm),
    region: base.region,
    level: count(gear.level) ?? base.level,
    classToken: cls?.token ?? null,
    cls: cls ? { name: cls.name, icon: classIconUrl(cls.token, region) } : null,
    race: race ? { name: race.name, icon: sex === null ? null : raceIconUrl(race.id, sex, region) } : null,
    spec: specOf(classToken, gear, obj(reports["talents char"].report), region),
    itemLevel: oneDecimal(average),
    gains,
    syncedAt: times[0] ?? null,
    unreadable,
  };
}

function ordered(cards: SyncedCard[]): SyncedCard[] {
  return cards.sort((a, b) => (b.level ?? 0) - (a.level ?? 0) || a.name.localeCompare(b.name));
}

/** The listed characters no computer has sent, as /me matches them: region and name, whatever the case. */
export function waitingOf(listed: unknown, bases: Pick<Base, "region" | "name">[]): ListedCard[] {
  const key = (region: string | null, name: string) => `${region}/${name.toLowerCase()}`;
  const have = new Set(bases.map((b) => key(b.region, b.name)));
  return list(listed).flatMap((row): ListedCard[] => {
    const r = obj(row);
    const region = text(r.region);
    const name = text(r.name);
    return region && name && !have.has(key(region, name)) ? [{ region, name: gameName(name) }] : [];
  });
}

// ─── demo ───────────────────────────────────────────────────────────────────

/** Constructed: a listing no demo computer has sent. */
const DEMO_LISTED: ListedCard[] = DEMO_LISTED_NAMES.map((name) => ({ region: "us", name }));

function demo(): RosterResult {
  const synced = demoRoster().map(({ id }) => {
    const rows = demoRows(id) ?? [];
    const who = obj(rows.map((r) => obj(r).character).find(Boolean));
    const base: Base = {
      id,
      name: text(who.name) ?? id,
      realm: text(who.realm),
      region: text(who.region),
      level: null,
      classToken: null,
      snapshotAt: null,
    };
    return card(base, loadRows(rows, CARD_KINDS));
  });
  return { kind: "ok", synced: ordered(synced), listed: DEMO_LISTED };
}

// ─── supabase ───────────────────────────────────────────────────────────────

interface Answer {
  data: unknown[] | null;
  error: { message: string } | null;
}

interface Query extends PromiseLike<Answer> {
  eq(column: string, value: string): Query;
  in(column: string, values: readonly string[]): Query;
}

/** The part of the database client this calls, so a test can stand in. */
export interface RosterClient {
  auth: { getUser(token: string): PromiseLike<{ data: { user: { id: string } | null }; error: unknown }> };
  from(table: "characters" | "bnet_listed" | "reports"): { select(columns: string): Query };
}

export interface RosterDeps {
  env?: Record<string, string | undefined>;
  accessToken?: () => Promise<string | undefined>;
  client?: (config: SupabaseConfig, token: string) => RosterClient;
}

const TOKEN = /^[A-Za-z0-9._-]{8,4096}$/;

export async function getRoster(deps: RosterDeps = {}): Promise<RosterResult> {
  const config = supabaseConfig(deps.env ?? process.env);
  if (!config) return demo();
  const token = deps.accessToken ? await deps.accessToken() : (await cookies()).get(ACCESS_COOKIE)?.value;
  if (!token || !TOKEN.test(token)) return { kind: "signed-out" };
  const make =
    deps.client ??
    ((c: SupabaseConfig, t: string) => {
      const made: unknown = playerClient(c, t);
      return made as RosterClient;
    });
  const db = make(config, token);
  const who = await db.auth.getUser(token);
  if (who.error || !who.data.user) return { kind: "signed-out" };
  const player = who.data.user.id;

  const [characters, listed] = await Promise.all([
    db.from("characters").select("id,name,realm,region,level,class_name,snapshot_at").eq("player_id", player),
    db.from("bnet_listed").select("region,name").eq("player_id", player),
  ]);
  if (characters.error) throw new Error(`characters: ${characters.error.message}`);
  const bases = list(characters.data).flatMap((row): Base[] => {
    const r = obj(row);
    const id = text(r.id);
    const name = text(r.name);
    if (!id || !name) return [];
    return [
      {
        id,
        name,
        realm: text(r.realm),
        region: text(r.region),
        level: count(r.level),
        classToken: text(r.class_name),
        snapshotAt: text(r.snapshot_at),
      },
    ];
  });

  let rows: unknown[] = [];
  if (bases.length > 0) {
    const reports = await db
      .from("reports")
      .select("character_id,kind,body,synced_at")
      .in("character_id", bases.map((b) => b.id))
      .in("kind", CARD_KINDS);
    if (reports.error) throw new Error(`reports: ${reports.error.message}`);
    rows = list(reports.data);
  }
  const synced = bases.map((b) =>
    card(
      b,
      loadRows(
        rows.filter((r) => obj(r).character_id === b.id),
        CARD_KINDS,
      ),
    ),
  );

  const waiting = listed.error ? null : waitingOf(listed.data, bases);
  return { kind: "ok", synced: ordered(synced), listed: waiting };
}
