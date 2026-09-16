import { readFileSync } from "node:fs";
import path from "node:path";

import { cloneModel, type Sequence } from "@gse/core";
import { generateBundle, getTemplate } from "@gse/rotations";
import { CURRENT_GAME_VERSION, createSpellResolver } from "@gse/wow-data";

import type { AnthropicFetch } from "./anthropic";
import type { LogSink } from "./logging";

/**
 * Test support for the AI routes: fixture loading and a replay transport.
 * Not a test file (Vitest only picks up `*.test.ts`), and never imported by
 * route code — `no-effect-imports.test.ts` checks that the route modules stay
 * free of `node:fs`.
 *
 * Fixtures under `fixtures/` are Anthropic Messages API response bodies in
 * wire shape, replayed in order. They are read with `JSON.parse`, not
 * imported as modules: a JSON module import can turn an own `"__proto__"` key
 * (which the hostile fixture carries on purpose) into an object-literal
 * prototype assignment, and the point of that fixture is to reach the route
 * as data.
 */

export interface ReplayFixture {
  readonly provenance: { readonly kind: string; readonly recorded: string; readonly note: string };
  /** The request body the fixture was recorded against. */
  readonly request: Record<string, unknown>;
  /** For refine fixtures: the revision the proposal is expected to carry. */
  readonly expectedRevision?: unknown;
  /** For critique fixtures: the grounded entries the model's final call carries. */
  readonly expectedEntries?: readonly Record<string, unknown>[];
  /** The Messages API responses, one per model turn. */
  readonly turns: readonly unknown[];
}

export function loadFixture(name: string): ReplayFixture {
  const file = path.join(import.meta.dirname, "fixtures", `${name}.json`);
  return JSON.parse(readFileSync(file, "utf8")) as ReplayFixture;
}

/** One recorded outbound call: the URL, the headers and the parsed JSON body. */
export interface RecordedCall {
  readonly url: string;
  readonly headers: Record<string, string>;
  readonly body: Record<string, unknown>;
}

export interface ReplayTransport {
  readonly fetch: AnthropicFetch;
  /** Every call made, in order, for assertions on the outbound contract. */
  readonly calls: RecordedCall[];
}

/**
 * A transport that answers the fixture's turns in order and records every
 * call. Running out of turns is a test failure, never a live call.
 */
export function replayTransport(turns: readonly unknown[]): ReplayTransport {
  const calls: RecordedCall[] = [];
  let next = 0;
  const fetch: AnthropicFetch = async (url, init) => {
    calls.push({
      url,
      headers: init.headers,
      body: JSON.parse(init.body) as Record<string, unknown>,
    });
    const turn = turns[next];
    next += 1;
    if (turn === undefined) {
      throw new Error(`replay fixture exhausted after ${turns.length} turn(s)`);
    }
    return { ok: true, status: 200, json: async () => turn };
  };
  return { fetch, calls };
}

/** A transport that fails every call with `status`, recording nothing. */
export function failingTransport(status: number): AnthropicFetch {
  return async () => ({ ok: false, status, json: async () => ({}) });
}

/** A capturing log sink: every line the routes wrote, for the no-PII assertions. */
export function captureSink(): { sink: LogSink; lines: string[] } {
  const lines: string[] = [];
  return { sink: (line) => lines.push(line), lines };
}

/** A JSON `POST` to a route, with the forwarded address the rate limiter keys on. */
export function jsonRequest(
  route: string,
  body: unknown,
  options: { ip?: string; contentLength?: string } = {},
): Request {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-forwarded-for": options.ip ?? "203.0.113.7",
  };
  if (options.contentLength !== undefined) headers["content-length"] = options.contentLength;
  return new Request(`http://localhost${route}`, { method: "POST", headers, body: text });
}

/** The wizard habits the M5 fixtures were generated with. */
export const FIXTURE_HABITS = { cooldowns: true, aoe: false, pet: true, autoTarget: false };

/** The real M4-02 bundle for Retribution (70) at level 90: what the M5-02 fixtures carry. */
export function realRetBundle() {
  const resolver = createSpellResolver(CURRENT_GAME_VERSION);
  const template = getTemplate(70);
  if (template === undefined) throw new Error("no Retribution template");
  const bundle = generateBundle({ template, level: 90, habits: FIXTURE_HABITS, resolver });
  if (bundle === null) throw new Error("no bundle at level 90");
  return bundle;
}

/**
 * The M5-03 critique fixtures' sequence: the real bundle with five deliberate
 * flaws appended to version 1, each of which the `@gse/core` validator raises
 * a catalogue rule for (`E_UNKNOWN_COMMAND`, `E_TALENT_COND`, `W_SPELL_NAME`,
 * `W_TARGETENEMY`, `W_KEYPRESS_LEGACY`). Rebuilt from the live generator so
 * the fixture is asserted against it, not trusted.
 */
export function flawedRetSequence(): Sequence {
  const sequence = cloneModel(realRetBundle().sequence);
  const version = sequence.Versions["1"];
  if (version === undefined) throw new Error("no version 1");
  const actions = version.Actions as Record<string, unknown>[];
  actions.push({ Type: "Action", type: "macro", macro: "/run print('hello')" });
  actions.push({ Type: "Action", type: "macro", macro: "/cast [talent:1/2] 85256" });
  actions.push({ Type: "Action", type: "macro", macro: "/cast Judgment" });
  actions.push({ Type: "Action", type: "macro", macro: "/targetenemy [noharm][dead]" });
  (version as Record<string, unknown>)["KeyPress"] = ["/startattack"];
  return sequence;
}

/** A configured env for the routes: a key of the shape `env.ts` accepts, nothing else. */
export const TEST_API_KEY = "sk-ant-test-0123456789abcdef";
export const TEST_ENV: Record<string, string | undefined> = { ANTHROPIC_API_KEY: TEST_API_KEY };
