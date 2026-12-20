import { createHash } from "node:crypto";

/**
 * No-PII logging for the AI server routes (plan §8: "no PII in prompts or
 * logs (hash the body)").
 *
 * The rules this module exists to keep auditable:
 *
 * - The request body is never logged. Only its SHA-256 and its byte length
 *   are, so two identical requests can be correlated without the content ever
 *   touching a log line.
 * - An IP address is PII. It is never logged raw; {@link fingerprintIp} turns
 *   it into a salted, non-reversible key for rate limiting only.
 * - A secret (the Anthropic key, an Upstash token) must never reach a log.
 *   {@link AiLogRecord} has no field that could hold one, and
 *   {@link redactSecrets} is the belt-and-braces scrub for any free-text field
 *   before it is emitted.
 *
 * Nothing here reads `process.env`; callers pass what may be logged.
 */

/** SHA-256 of `value` as lowercase hex. The one-way function used everywhere below. */
export function sha256Hex(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

/**
 * A stable, non-reversible fingerprint of a request body: its SHA-256 and its
 * size in bytes. Logged in place of the body itself.
 */
export function hashBody(body: string | Uint8Array): { bodyHash: string; bodyBytes: number } {
  const bytes = typeof body === "string" ? Buffer.byteLength(body, "utf8") : body.byteLength;
  return { bodyHash: sha256Hex(body), bodyBytes: bytes };
}

/**
 * A rate-limit bucket key for an IP address that is safe to keep and to log:
 * `ip_<hex>` where the hex is `SHA-256(salt + ip)`. The salt (a server secret,
 * e.g. the Anthropic key or a dedicated value) means the digest cannot be
 * reversed to the address by rainbow table, and the raw IP is discarded.
 */
export function fingerprintIp(ip: string, salt: string): string {
  return `ip_${sha256Hex(`${salt}:${ip}`)}`;
}

/**
 * One structured log line for an AI request. Every field is non-PII by
 * construction: identities are hashes, the body is a hash, and there is
 * nowhere to put a prompt, a key or a raw address.
 */
export interface AiLogRecord {
  /** Coarse event name, e.g. `"ai.request"` or `"ai.rate_limited"`. */
  readonly event: string;
  /** Route path, e.g. `"/api/ai/health"`. A constant, never user input. */
  readonly route: string;
  /** HTTP method. */
  readonly method?: string;
  /** HTTP status the route returned. */
  readonly status?: number;
  /** Hashed request body (from {@link hashBody}); omit when there is no body. */
  readonly bodyHash?: string;
  /** Request body size in bytes. */
  readonly bodyBytes?: number;
  /** The pinned model id (not a secret). */
  readonly model?: string;
  /** Whether the request was allowed by the rate limiter. */
  readonly rateLimited?: boolean;
  /** Server-side duration in milliseconds. */
  readonly durationMs?: number;
  /** A short, non-PII outcome tag, e.g. `"ok"`, `"invalid_body"`, `"too_large"`. */
  readonly outcome?: string;
  /** How many tool calls the model made (M5-02). A count, never a name or an argument. */
  readonly toolCalls?: number;
  /** How many model turns the tool-use loop consumed (M5-02). */
  readonly rounds?: number;
  /** Token usage the upstream reported (M5-02). Numbers only. */
  readonly inputTokens?: number;
  readonly outputTokens?: number;
}

/**
 * The only keys a log line may carry, for the no-PII test to assert against.
 * Adding a field here is a review question: it must be a hash, a count, a
 * constant or a status — never player content, an address or a secret.
 */
export const AI_LOG_KEYS: readonly string[] = [
  "level",
  "event",
  "route",
  "method",
  "status",
  "bodyHash",
  "bodyBytes",
  "model",
  "rateLimited",
  "durationMs",
  "outcome",
  "toolCalls",
  "rounds",
  "inputTokens",
  "outputTokens",
];

/**
 * Replace every occurrence of each secret in `text` with `[redacted]`. A
 * defensive scrub for any string that might, through a bug upstream, carry a
 * key or token before it is logged. Empty and short secrets are ignored so a
 * blank env value cannot turn every log into `[redacted]`.
 */
export function redactSecrets(text: string, secrets: readonly (string | undefined)[]): string {
  let out = text;
  for (const secret of secrets) {
    if (secret && secret.length >= 8) {
      out = out.split(secret).join("[redacted]");
    }
  }
  return out;
}

/** Serialise a record to a single JSON log line, dropping `undefined` fields. */
export function formatAiLog(record: AiLogRecord): string {
  const entry: Record<string, unknown> = { level: "info", ...record };
  for (const key of Object.keys(entry)) {
    if (entry[key] === undefined) delete entry[key];
  }
  return JSON.stringify(entry);
}

/** Where a log line is written. Injectable so tests capture instead of printing. */
export type LogSink = (line: string) => void;

const defaultSink: LogSink = (line) => {
  process.stdout.write(`${line}\n`);
};

/**
 * A logger bound to a sink and an optional secret list. Every line is scrubbed
 * with {@link redactSecrets} before it is written, so even a future field that
 * carried a secret would be caught here.
 */
export function createAiLogger(
  options: { sink?: LogSink; secrets?: readonly (string | undefined)[] } = {},
) {
  const sink = options.sink ?? defaultSink;
  const secrets = options.secrets ?? [];
  return {
    log(record: AiLogRecord): void {
      sink(redactSecrets(formatAiLog(record), secrets));
    },
  };
}
