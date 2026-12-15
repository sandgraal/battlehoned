/**
 * Apply on my PC: the plan queue (M26-16; ADR-0050 decision 9 and its
 * amendment of 2026-12-14, "Pull plans, keep assets").
 *
 * A signed-in player's button queues a plan in their own `plans` row: an
 * insert with the player's own session through row-level security, never the
 * service key. The companion or `wowlab sync apply` fetches it with an
 * outgoing request, shows the whole change on the player's computer, and
 * applies it only after the player says yes there, with the game closed,
 * through wowlab's write gate (a snapshot first, and `wowlab undo`). The site
 * never writes to the player's machine, and nothing there listens for it.
 *
 * A plan is a typed description of a change, never a file's bytes. Its shapes
 * are `wowlab_core.syncplan`'s, and the migration's `_valid_plan` holds the
 * database to them:
 *
 * - `proposal`: `{character, changes}`, a proposal's changes (`lib/proposal`);
 * - `addons`: `{character, addon, state}`, one addon on or off for one character;
 * - `profile`: `{profile}`, a saved profile to put back.
 *
 * `web/fixtures/plans/*.json` are this module's output for the demo
 * fixtures; `tests/unit/plans.test.ts` holds them to it and
 * `lab/core/tests/test_syncplan.py` proves wowlab takes each one.
 */

import { GENERATED_PLAN_KINDS, type GeneratedPlanBodies } from "@/generated/plans";

import { OP_FIELDS, proposalProblems, type Change } from "./proposal";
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

/** A profile's name as `wowlab profile save` takes it. */
export const PROFILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/** A saved profile to put back, or null for a name wowlab would not take. */
export function profilePlan(name: string): Plan | null {
  return PROFILE_NAME.test(name) ? { kind: "profile", body: { profile: name } } : null;
}

/** The profile a snapshot label names (`profile:<name>` and an optional ` presets=…`), or null. */
export function profileOfLabel(label: string): string | null {
  if (!label.startsWith("profile:")) return null;
  const name = label.slice("profile:".length).split(" ", 1)[0] ?? "";
  return PROFILE_NAME.test(name) ? name : null;
}

// ─── queueing ────────────────────────────────────────────────────────────────

/** Whether this page may queue plans: only with the player's own session. */
export type PlanSetup =
  | { kind: "off" }
  | { kind: "on"; url: string; publishableKey: string; accessToken: string };

/**
 * The setup for this request. No player session exists until Battle.net
 * sign-in (M26-09), so the button stays hidden; sign-in passes the player's
 * access token here.
 */
export function planSetup(): PlanSetup {
  return { kind: "off" };
}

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

/** What the page says after a press. */
export function queueWords(result: QueueResult): string {
  switch (result.kind) {
    case "queued":
      return `Queued. On your computer, with the game closed, run wowlab sync apply within ${PLAN_HOURS} hours: it shows the whole change and applies it only if you say yes there.`;
    case "no-device":
      return "Log your computer in first with wowlab sync login, then press again.";
    case "too-many":
      return "You have 20 plans waiting. Apply or decline them on your computer first, or delete some.";
    default:
      return "The plan could not be queued. Nothing was changed; try again, or use the command instead.";
  }
}
