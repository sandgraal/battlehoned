/**
 * Read requests, the site's side (M27-24, M27-25, M27-26; the player's PC's
 * side is M27-23, `battlehoned.syncrequest`).
 *
 * A signed-in player's page posts one allowlisted read command and its
 * arguments to `/api/requests`, which queues it in their own `requests` row
 * with their own session (never the service key; the browser holds no
 * token). `battlehoned sync` fetches it with an outgoing request, runs it on the
 * player's PC, and sends back the report cleaned of account-level
 * identifiers: only if the player turned `battlehoned sync requests on` there.
 * Until then a request waits, and after 24 hours it expires.
 *
 * Rules this module keeps:
 *
 * - **The checks are the migration's.** `requestProblem` refuses what
 *   `_valid_request` would refuse (a share string that is too long or not
 *   printable ASCII, a path with `..`), so a bad input never leaves the page.
 * - **The site never decodes anything.** A share string or a talent string
 *   goes to the PC unread; the answer is the PC's report.
 * - **A result is text.** `resultLines` turns the report into plain lines
 *   through `visible`; nothing in a result is ever markup, a link or a
 *   command to copy.
 */

import { REQUEST_COMMANDS, REQUEST_REASONS, type RequestArgs, type RequestCommand, type RequestReason } from "@/generated/requests";

import { copySafe, visible } from "./safetext";

export { REQUEST_COMMANDS };
export type { RequestArgs, RequestCommand, RequestReason };

/** A queued request waits this long for the player's computer (the migration's expiry). */
export const REQUEST_HOURS = 24;

/** The database's share string bounds. */
export const SHARE_MIN = 8;
export const SHARE_MAX = 131072;

export type RequestStatus = "pending" | "answered" | "refused" | "expired";

export interface ReadRequest<C extends RequestCommand = RequestCommand> {
  command: C;
  args: RequestArgs[C];
}

// ─── checking input ──────────────────────────────────────────────────────────

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Why a share string cannot be queued, in the page's words, or null when it can. */
export function shareProblem(text: unknown): string | null {
  if (typeof text !== "string") return "Paste a share string.";
  if (text.length < SHARE_MIN) return `A share string is at least ${SHARE_MIN} characters.`;
  if (text.length > SHARE_MAX) return `That string is over ${SHARE_MAX.toLocaleString("en-US")} characters, too long to send.`;
  if (!/^[\x20-\x7e\n]+$/.test(text)) {
    return "A share string is printable ASCII text. This one has characters that are not (a tab, a carriage return, a control or non-ASCII character), so nothing was sent.";
  }
  return null;
}

/** A game path as the database takes it: relative, no `..`, no backslash or colon. */
export function gamePathProblem(path: unknown): string | null {
  if (typeof path !== "string" || path.length < 1 || path.length > 512) return "A path is 1 to 512 characters.";
  if (!copySafe(path)) return "A path holds no control characters.";
  if (/[\\:]/.test(path) || path.startsWith("/")) return "Give a path relative to the game version folder, with / between parts.";
  if (path.split("/").some((p) => p === "" || p === "." || p === "..")) {
    return "A path has no empty, . or .. parts.";
  }
  return null;
}

/** Search words as `lookup` takes them: 1 to 100 characters on one line. */
export function wordsProblem(text: unknown): string | null {
  if (typeof text !== "string" || !/\S/.test(text)) return "Type a name to search for.";
  if (text.length > 100) return "A search is at most 100 characters.";
  if (!copySafe(text)) return "A search holds no control characters.";
  return null;
}

/** The kinds `lookup` searches: items, NPCs, quests and objects (the migration's check). No spells. */
export const LOOKUP_KINDS = ["item", "npc", "quest", "object"] as const;
export type LookupKind = (typeof LOOKUP_KINDS)[number];

const FLAVOR = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$/;

function flavorOk(v: unknown): boolean {
  return v === null || (typeof v === "string" && FLAVOR.test(v));
}

function keysAre(v: Record<string, unknown>, keys: readonly string[]): boolean {
  const have = Object.keys(v);
  return have.length === keys.length && keys.every((k) => Object.hasOwn(v, k));
}

/** The commands the pages queue, and the checks for each. The PC checks the rest again. */
const CHECKS: Partial<Record<RequestCommand, (a: Record<string, unknown>) => string | null>> = {
  tree: (a) =>
    !keysAre(a, ["flavor", "path", "explain"]) || !flavorOk(a.flavor) || typeof a.explain !== "boolean"
      ? "bad arguments"
      : a.path === null
        ? null
        : gamePathProblem(a.path),
  explain: (a) => (!keysAre(a, ["flavor", "path"]) || !flavorOk(a.flavor) ? "bad arguments" : gamePathProblem(a.path)),
  lookup: (a) =>
    !keysAre(a, ["flavor", "text", "kind", "limit"]) ||
    !flavorOk(a.flavor) ||
    !(a.kind === null || (typeof a.kind === "string" && (LOOKUP_KINDS as readonly string[]).includes(a.kind))) ||
    !(typeof a.limit === "number" && Number.isInteger(a.limit) && a.limit >= 1 && a.limit <= 50)
      ? "bad arguments"
      : wordsProblem(a.text),
  "share show": (a) => (!keysAre(a, ["text"]) ? "bad arguments" : shareProblem(a.text)),
  "share diff": (a) => {
    if (!keysAre(a, ["flavor", "texts", "config"]) || !flavorOk(a.flavor) || typeof a.config !== "boolean") {
      return "bad arguments";
    }
    if (!Array.isArray(a.texts) || a.texts.length !== (a.config ? 1 : 2)) return "bad arguments";
    for (const t of a.texts) {
      const p = shareProblem(t);
      if (p) return p;
    }
    return null;
  },
};

/** The commands this site queues (the rest of the allowlist waits for their pages). */
export const QUEUED_COMMANDS = Object.keys(CHECKS) as RequestCommand[];

/** The table's cap on `args::text` (`requests_args`). */
export const ARGS_MAX_BYTES = 196608;

/** The size of the arguments as jsonb writes them as text (`", "` and `": "` spacing). */
export function argsBytes(args: unknown): number {
  const text = JSON.stringify(args).replaceAll('":', '": ').replaceAll(",", ", ");
  return new TextEncoder().encode(text).length;
}

/** Why this request is not queued, or null. Shapes only; the database holds the same line. */
export function requestProblem(command: unknown, args: unknown): string | null {
  if (typeof command !== "string" || !(QUEUED_COMMANDS as string[]).includes(command)) return "unknown command";
  if (!isObj(args)) return "bad arguments";
  const check = CHECKS[command as RequestCommand];
  if (!check) return "unknown command";
  const problem = check(args);
  if (problem !== null) return problem;
  if (argsBytes(args) > ARGS_MAX_BYTES) {
    return "Together the strings are too long to send: the limit is about 190,000 characters for one request, and a line break counts as two.";
  }
  return null;
}

/** A body posted to `/api/requests`, or null. */
export function readRequestBody(v: unknown): ReadRequest | null {
  if (!isObj(v) || !keysAre(v, ["command", "args"])) return null;
  return requestProblem(v.command, v.args) === null ? (v as unknown as ReadRequest) : null;
}

// ─── queueing and reading ────────────────────────────────────────────────────

/** The two calls, typed structurally so a test can stand in. */
export interface RequestsClient {
  from(table: "requests"): {
    insert(row: { command: string; args: unknown }): {
      select(columns: "id, expires_at"): {
        single(): PromiseLike<{
          data: { id: string; expires_at: string } | null;
          error: { code?: string; message: string } | null;
        }>;
      };
    };
    select(columns: string): {
      eq(column: "id", value: string): {
        maybeSingle(): PromiseLike<{ data: unknown; error: { message: string } | null }>;
      };
    };
  };
}

export type QueueRequestResult =
  | { kind: "queued"; id: string; expiresAt: string }
  | { kind: "no-device" }
  | { kind: "too-many" }
  | { kind: "signed-out" }
  | { kind: "failed" };

/** Queue a request: an insert of its command and arguments only; the database sets the rest. */
export async function queueRequest(client: RequestsClient, request: ReadRequest): Promise<QueueRequestResult> {
  const { data, error } = await client
    .from("requests")
    .insert({ command: request.command, args: request.args })
    .select("id, expires_at")
    .single();
  if (error) {
    if (error.code === "23503") return { kind: "no-device" };
    if (error.code === "54000") return { kind: "too-many" };
    return { kind: "failed" };
  }
  if (!data || typeof data.id !== "string") return { kind: "failed" };
  return { kind: "queued", id: data.id, expiresAt: data.expires_at };
}

/** What a poll returns: the status, and the report or the reason when there is one. */
export type RequestView =
  | { status: "pending"; expiresAt: string }
  | { status: "answered"; result: Record<string, unknown>; answeredAt: string | null }
  | { status: "refused"; reason: RequestReason | "other" }
  | { status: "expired" }
  | { status: "missing" };

export const COLUMNS = "status, result, reason, expires_at, answered_at";

/** One request row as the page shows it: unknown values become the fixed words, never passed on. */
export function viewOf(row: unknown): RequestView {
  if (!isObj(row)) return { status: "missing" };
  switch (row.status) {
    case "pending":
      // A pending request past its expiry reads as expired until the PC's next call marks it.
      if (typeof row.expires_at === "string" && Date.parse(row.expires_at) <= Date.now()) return { status: "expired" };
      return { status: "pending", expiresAt: typeof row.expires_at === "string" ? row.expires_at : "" };
    case "answered":
      return isObj(row.result)
        ? { status: "answered", result: row.result, answeredAt: typeof row.answered_at === "string" ? row.answered_at : null }
        : { status: "missing" };
    case "refused":
      return {
        status: "refused",
        reason: (REQUEST_REASONS as readonly unknown[]).includes(row.reason) ? (row.reason as RequestReason) : "other",
      };
    case "expired":
      return { status: "expired" };
    default:
      return { status: "missing" };
  }
}

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isRequestId(id: unknown): id is string {
  return typeof id === "string" && ID.test(id);
}

/** One of the player's own requests; row-level security makes anyone else's `missing`. */
export async function readRequest(client: RequestsClient, id: string): Promise<RequestView | "failed"> {
  if (!isRequestId(id)) return { status: "missing" };
  const { data, error } = await client.from("requests").select(COLUMNS).eq("id", id).maybeSingle();
  if (error) return "failed";
  return data === null ? { status: "missing" } : viewOf(data);
}

// ─── what the pages say ──────────────────────────────────────────────────────

/** Said wherever a request waits: read requests are off until the player turns them on. */
export const OPT_IN_WORDS =
  "Your PC answers only if you turned read requests on there: run battlehoned sync requests on once. It answers the next time battlehoned sync runs, and a request expires after 24 hours.";

export const WAITING_WORDS = "Waiting for your PC. Run battlehoned sync on your computer to answer it.";

export const REASON_WORDS: Record<RequestReason | "other", string> = {
  not_opted_in:
    "No character in that game version (or on that PC) is opted into reports. Opt one in there with battlehoned sync scopes --character NAME --on reports, or pick another game version, then ask again.",
  invalid:
    "Your PC did not accept the request. If characters of more than one game version are opted in there, it needs to know which: pick the game version and ask again.",
  failed: "The command failed on your PC.",
  too_large: "The answer was too large to send back.",
  withheld: "Your PC held the answer back because it still named an account-level identifier or a path.",
  other_account: "The answer named another account's folder, so your PC did not send it.",
  other: "Your PC refused the request.",
};

export function queueWords(result: QueueRequestResult): string {
  switch (result.kind) {
    case "queued":
      return WAITING_WORDS;
    case "signed-out":
      return "You are signed out, so nothing was queued. Reload this page, and sign in again if it asks.";
    case "no-device":
      return "Follow \"Set up your computer\" on My account first, then ask again.";
    case "too-many":
      return "You have 5 requests waiting, or have asked 30 times this hour. Wait for your PC to answer or for them to expire.";
    default:
      return "The request could not be queued. Nothing was sent; try again, or run the command on your computer.";
  }
}

// ─── showing a result as text ────────────────────────────────────────────────

/** How much of a result a page shows. */
export const MAX_LINES = 400;
export const MAX_LINE_CHARS = 300;
const MAX_DEPTH = 6;

/**
 * A report as plain lines: `key: value` for each leaf, nested keys joined by
 * a dot, list items by `[n]`. Every string goes through `visible`, so a
 * control or formatting character shows as a code. Bounded in lines, depth
 * and line length; the last line says how much was left out.
 */
export function resultLines(result: Record<string, unknown>): string[] {
  const out: string[] = [];
  let left = 0;
  const put = (key: string, value: string) => {
    if (out.length >= MAX_LINES) {
      left += 1;
      return;
    }
    const line = `${visible(key)}: ${visible(value)}`;
    out.push(line.length > MAX_LINE_CHARS ? `${line.slice(0, MAX_LINE_CHARS)}…` : line);
  };
  const walk = (key: string, v: unknown, depth: number) => {
    if (v === null || v === undefined) { put(key, "none"); return; }
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") { put(key, String(v)); return; }
    if (depth >= MAX_DEPTH) { put(key, "(nested too deeply to show)"); return; }
    if (Array.isArray(v)) {
      if (v.length === 0) { put(key, "(empty)"); return; }
      v.forEach((item, i) => { walk(`${key}[${i}]`, item, depth + 1); });
      return;
    }
    if (isObj(v)) {
      const keys = Object.keys(v);
      if (keys.length === 0) { put(key, "(empty)"); return; }
      for (const k of keys) walk(key ? `${key}.${k}` : k, v[k], depth + 1);
    }
  };
  walk("", result, 0);
  if (left > 0) out.push(`… ${left} more line${left === 1 ? "" : "s"} not shown`);
  return out;
}

// ─── polling ─────────────────────────────────────────────────────────────────

export const POLL_MS = 4000;
/** A page stops polling after this long; the request itself waits 24 hours. */
export const POLL_LIMIT_MS = 30 * 60 * 1000;

/** How a poll ended: a settled view, the sign-in gone, or the page's patience out. */
export type PollEnd =
  | { end: "view"; view: Exclude<RequestView, { status: "pending" }> }
  | { end: "signed-out" }
  | { end: "gave-up" }
  | { end: "stopped" };

/**
 * Ask `/api/requests?id=` until the request settles. A failed poll is tried
 * again; a 401 ends it as `signed-out`; after `limitMs` it ends as `gave-up`.
 * `alive` is checked after every wait, so a newer request stops this one.
 */
export async function pollRequest(
  id: string,
  deps: {
    send: typeof fetch;
    sleep: (ms: number) => Promise<void>;
    now: () => number;
    alive: () => boolean;
    pollMs?: number;
    limitMs?: number;
  },
): Promise<PollEnd> {
  const started = deps.now();
  for (;;) {
    await deps.sleep(deps.pollMs ?? POLL_MS);
    if (!deps.alive()) return { end: "stopped" };
    try {
      const reply = await deps.send(`/api/requests?id=${encodeURIComponent(id)}`, {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!deps.alive()) return { end: "stopped" };
      if (reply.status === 401) return { end: "signed-out" };
      if (reply.ok) {
        const view = (await reply.json()) as RequestView;
        if (!deps.alive()) return { end: "stopped" };
        if (view.status !== "pending") return { end: "view", view };
      }
    } catch {
      // tried again
    }
    if (deps.now() - started > (deps.limitMs ?? POLL_LIMIT_MS)) return { end: "gave-up" };
  }
}

/**
 * What the share page checks before it queues or says "sign in": each string
 * on its own (`second` names which one when two are given), then the built
 * request as a whole, so a pair that is too long together is refused with its
 * own words. Null when the request may be queued.
 */
export function shareRequestProblem(texts: readonly string[], request: ReadRequest | null): string | null {
  for (const [i, t] of texts.entries()) {
    const p = shareProblem(t);
    if (p) return texts.length === 2 && i === 1 && texts[0] !== t ? `The second string: ${p}` : p;
  }
  return request === null ? null : requestProblem(request.command, request.args);
}
