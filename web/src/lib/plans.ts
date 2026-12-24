/**
 * Apply on my PC: the plan queue (M26-16; ADR-0050 decision 9 and its
 * amendment of 2026-12-14, "Pull plans, keep assets").
 *
 * A signed-in player's button posts the plan to `/api/plans`, which checks it
 * (`readPlan`) and queues it in their own `plans` row: an insert with the
 * player's own session through row-level security, never the service key. The
 * browser holds no token. The companion or `battlehoned sync apply` fetches it with an
 * outgoing request and applies it with no second question (ADR-0054: the
 * button is the player's yes), with the game closed, through battlehoned's write
 * gate (a snapshot first, and `battlehoned undo`); it then marks the plan applied,
 * with that snapshot, or refused. The site never writes to the player's
 * machine, and nothing there listens for it.
 *
 * A plan is a typed description of a change, never a file's bytes. Its shapes
 * are `battlehoned.syncplan`'s, and the migration's `_valid_plan` holds the
 * database to them:
 *
 * - `proposal`: `{character, changes}`, a proposal's changes (`lib/proposal`);
 * - `addons`: `{character, addon, state}`, one addon on or off for one character;
 * - `profile`: `{profile}`, a saved profile to put back.
 *
 * `web/fixtures/plans/*.json` are this module's output for the demo
 * fixtures; `tests/unit/plans.test.ts` holds them to it and
 * `lab/core/tests/test_syncplan.py` proves battlehoned takes each one.
 */

import { GENERATED_PLAN_KINDS, type GeneratedPlanBodies } from "@/generated/plans";

import type { Follow } from "./planfollow";
import { MAX_CHANGES, OP_FIELDS, proposalProblems, type Change } from "./proposal";
import { copySafe } from "./safetext";

export type ProposalPlanChange = Record<string, string>;

/** The first three kinds' bodies; later kinds' come from `generated/plans.ts`. */
interface BuiltinPlanBodies {
  proposal: { character: string; changes: ProposalPlanChange[] };
  addons: { character: string; addon: string; state: "enabled" | "disabled" };
  profile: { profile: string };
}

export type PlanBodies = BuiltinPlanBodies & GeneratedPlanBodies;
export type PlanKind = keyof PlanBodies;
export type Plan = { [K in PlanKind]: { kind: K; body: PlanBodies[K] } }[PlanKind];

/** Every kind the site may queue. */
export const PLAN_KINDS: readonly string[] = ["proposal", "addons", "profile", ...GENERATED_PLAN_KINDS];

export function isLivePlanKind(kind: string): boolean {
  return PLAN_KINDS.includes(kind);
}

/** How long a queued plan waits for the player's computer (the migration's expiry). */
export const PLAN_HOURS = 24;

/** `<realm folder>/<character folder>`, as the reports name a character: none of / or \ in either part. */
export function planCharacter(spec: string | null): string | null {
  if (!spec || !copySafe(spec)) return null;
  return /^[^/\\]{1,64}\/[^/\\]{1,64}$/.test(spec) ? spec : null;
}

/**
 * The Keybinds page's changes as a plan, or null when the reports name no
 * character a plan can carry or a change has a problem the page can see.
 */
export function proposalPlan(characterSpec: string | null, folder: string | null, changes: Change[]): Plan | null {
  const character = planCharacter(characterSpec);
  if (character === null || changes.length === 0 || proposalProblems(folder, changes).length > 0) return null;
  return {
    kind: "proposal",
    body: {
      character,
      changes: changes.map((c) => {
        const entry: ProposalPlanChange = { op: c.op };
        for (const field of OP_FIELDS[c.op]) entry[field] = (c as unknown as Record<string, string>)[field] ?? "";
        return entry;
      }),
    },
  };
}

/** One addon turned on or off for one character, or null when a name cannot be carried. */
export function addonsPlan(characterSpec: string | null, addon: string, state: "enabled" | "disabled"): Plan | null {
  const character = planCharacter(characterSpec);
  if (character === null) return null;
  if (!addon || addon.length > 128 || !copySafe(addon) || /[/\\]/.test(addon) || addon === "." || addon === "..") {
    return null;
  }
  return { kind: "addons", body: { character, addon, state } };
}

/** A profile's name as `battlehoned profile save` takes it. */
export const PROFILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/** A saved profile to put back, or null for a name battlehoned would not take. */
export function profilePlan(name: string): Plan | null {
  return PROFILE_NAME.test(name) ? { kind: "profile", body: { profile: name } } : null;
}

/** The profile a snapshot label names (`profile:<name>` and an optional ` presets=…`), or null. */
export function profileOfLabel(label: string): string | null {
  if (!label.startsWith("profile:")) return null;
  const name = label.slice("profile:".length).split(" ", 1)[0] ?? "";
  return PROFILE_NAME.test(name) ? name : null;
}

// ─── checking what the browser posted ──────────────────────────────────────

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** `v` holds exactly these fields, each a string. */
function strings(v: unknown, fields: readonly string[]): v is Record<string, string> {
  return isObj(v) && Object.keys(v).length === fields.length && fields.every((f) => typeof v[f] === "string");
}

function readProposal(body: Obj): Plan | null {
  const { character, changes } = body;
  if (Object.keys(body).length !== 2 || typeof character !== "string") return null;
  if (!Array.isArray(changes) || changes.length > MAX_CHANGES) return null;
  const shaped = changes.every((c) => {
    if (!isObj(c) || typeof c.op !== "string" || !Object.hasOwn(OP_FIELDS, c.op)) return false;
    return strings(c, ["op", ...OP_FIELDS[c.op as Change["op"]]]);
  });
  if (!shaped) return null;
  return proposalPlan(character, character.slice(character.indexOf("/") + 1), changes as Change[]);
}

/**
 * A plan as `/api/plans` takes it, `{kind, body}`, or null. The first three
 * kinds are rebuilt by the builders above; a later generated kind must be an
 * object, and the database's `_valid_plan` holds its shape.
 */
export function readPlan(v: unknown): Plan | null {
  if (!isObj(v) || Object.keys(v).length !== 2 || typeof v.kind !== "string" || !isObj(v.body)) return null;
  const { kind, body } = v;
  if (kind === "proposal") return readProposal(body);
  if (kind === "addons") {
    if (!strings(body, ["character", "addon", "state"])) return null;
    const { character, addon, state } = body as Record<"character" | "addon" | "state", string>;
    return state === "enabled" || state === "disabled" ? addonsPlan(character, addon, state) : null;
  }
  if (kind === "profile") {
    return strings(body, ["profile"]) ? profilePlan((body as Record<"profile", string>).profile) : null;
  }
  return (GENERATED_PLAN_KINDS as readonly string[]).includes(kind) ? ({ kind, body } as unknown as Plan) : null;
}

// ─── queueing ────────────────────────────────────────────────────────────────

/** Whether this page may queue plans: only for a signed-in player (`planSetup` in `player.ts`). */
export type PlanSetup = { kind: "off" } | { kind: "on" };

/** The one call the button makes, typed structurally so a test can stand in. */
export interface PlansClient {
  from(table: "plans"): {
    insert(row: { kind: Plan["kind"]; body: Plan["body"] }): {
      select(columns: "id, expires_at"): {
        single(): PromiseLike<{
          data: { id: string; expires_at: string } | null;
          error: { code?: string; message: string } | null;
        }>;
      };
    };
  };
}

export type QueueResult =
  | { kind: "queued"; id: string; expiresAt: string }
  | { kind: "no-device" }
  | { kind: "too-many" }
  | { kind: "signed-out" }
  | { kind: "failed" };

/**
 * Queue a plan: an insert of its kind and body only. Who owns it, its status
 * and its expiry are set by the database; the player's session decides whose
 * row it is.
 */
export async function queuePlan(client: PlansClient, plan: Plan): Promise<QueueResult> {
  const { data, error } = await client.from("plans").insert({ kind: plan.kind, body: plan.body }).select("id, expires_at").single();
  if (error) {
    // 23503: no players row yet, which only a device login makes.
    if (error.code === "23503") return { kind: "no-device" };
    if (error.code === "54000") return { kind: "too-many" };
    return { kind: "failed" };
  }
  if (!data || typeof data.id !== "string") return { kind: "failed" };
  return { kind: "queued", id: data.id, expiresAt: data.expires_at };
}

/** The button's press: the plan posted to this site, whose route reads the session cookie. */
export async function postPlan(plan: Plan, send: typeof fetch = fetch): Promise<QueueResult> {
  const reply = await send("/api/plans", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind: plan.kind, body: plan.body }),
    credentials: "same-origin",
    cache: "no-store",
  });
  if (reply.status === 401) return { kind: "signed-out" };
  const said: unknown = await reply.json().catch(() => null);
  if (!isObj(said)) return { kind: "failed" };
  if (said.kind === "queued" && typeof said.id === "string" && typeof said.expiresAt === "string") {
    return { kind: "queued", id: said.id, expiresAt: said.expiresAt };
  }
  return said.kind === "no-device" || said.kind === "too-many" ? { kind: said.kind } : { kind: "failed" };
}

/** What the page says after a press. */
export function queueWords(result: QueueResult): string {
  switch (result.kind) {
    case "queued":
      return `Waiting for the app on your computer. The app applies it as soon as the game is closed; if nothing happens, start the app there. A change to your game folder gets a backup first, so you can undo it. The request waits ${PLAN_HOURS} hours.`;
    case "signed-out":
      return "You are signed out, so nothing was queued. Reload this page, and sign in again if it asks.";
    case "no-device":
      return "Follow \"Set up your computer\" on My account first, then press again.";
    case "too-many":
      return "You have 20 plans waiting. Let your computer apply them first (close the game, start the app), or delete some.";
    default:
      return "That could not be sent to your computer. Nothing was changed; try again.";
  }
}

/**
 * How the site gets new lists after a change. A companion from 0.8.2 on sends
 * them right after it applies a plan, an older one does not: the words are
 * true for both. "Sync now" is the tray menu's own label.
 */
export const LISTS_HOW =
  "reload in a minute. If nothing has changed, close the game and choose Sync now in the app's tray menu; otherwise the app sends your reports after you next play and close the game, or when it starts again.";

export const LISTS_LATER = `This page's lists may not show it yet. To update them, ${LISTS_HOW}`;

/** What the page says about a queued plan as it is followed (M30-29); `lists` false where the page says it already. */
export function followWords(follow: Follow, lists = true): string {
  switch (follow.phase) {
    case "waiting": {
      const said = follow.claimed
        ? "Your computer is applying it now."
        : queueWords({ kind: "queued", id: "", expiresAt: "" });
      return follow.unreachable ? `${said} The site could not be reached just now; still checking.` : said;
    }
    case "applied":
      return lists ? `Done: applied on your computer. ${LISTS_LATER}` : "Done: applied on your computer.";
    case "not-applied":
      return "Not done: your computer did not apply it. If that computer is still connected, the app there shows why. You can press again.";
    case "expired":
      return `Not done: it expired before your computer applied it (a plan waits ${PLAN_HOURS} hours). Start the app on your computer, then press again.`;
    case "missing":
      return "This plan is no longer on the site, so what became of it cannot be shown.";
    case "gave-up":
      return "Not done yet, and this page stopped checking. Start the app on your computer if it is not running, then check again or reload the page.";
    case "signed-out":
      return "You are signed out, so this page cannot check any more. The plan stays queued: reload this page, and sign in again if it asks.";
  }
}
