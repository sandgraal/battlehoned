import { readFileSync } from "node:fs";
import path from "node:path";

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

/** A configured env for the routes: a key of the shape `env.ts` accepts, nothing else. */
export const TEST_API_KEY = "sk-ant-test-0123456789abcdef";
export const TEST_ENV: Record<string, string | undefined> = { ANTHROPIC_API_KEY: TEST_API_KEY };
