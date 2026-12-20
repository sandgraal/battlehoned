/**
 * Pinned constants for the AI server routes (`app/api/ai/**`).
 *
 * These are compile-time defaults. The single overridable value is the model
 * id, which `lib/ai/env.ts` resolves from `ANTHROPIC_MODEL` (validated) and
 * falls back to {@link DEFAULT_AI_MODEL}. Everything else here is a hard cap
 * the routes enforce so a request can never ask the model for more than the
 * product intends to pay for or parse.
 *
 * Nothing in this file reads a secret. It is safe to import from anywhere,
 * including the health route's JSON body.
 */

/**
 * The Claude model the routes call. Pinned in one place (the plan, §8: "the
 * current Claude family default … pinned in one env-validated constant").
 *
 * `ANTHROPIC_MODEL` overrides it (validated to the `claude-*` shape in
 * `env.ts`) so the owner can bump the family without a code change. The
 * default is the plan's concrete fallback id; see the ticket report for why
 * this exact id was chosen.
 */
export const DEFAULT_AI_MODEL = "claude-opus-5";

/**
 * The `claude-<slug>` shape a model id must match. Deliberately strict: a
 * model id ends up in an outbound API call and in the health route's JSON, so
 * it may only carry lowercase letters, digits, dots and hyphens after the
 * `claude-` prefix. This rejects a stray key value or an injected string
 * before it can be echoed anywhere.
 */
export const AI_MODEL_SHAPE = /^claude-[a-z0-9.]+(?:-[a-z0-9.]+)*$/;

/** Whether `value` is a well-formed Claude model id (see {@link AI_MODEL_SHAPE}). */
export function isModelId(value: string): boolean {
  return AI_MODEL_SHAPE.test(value);
}

/**
 * The largest request body an AI route will read, in bytes. A refine/critique
 * request carries a sequence model, a rule catalogue reference and maybe an
 * in-game report — comfortably under this. Anything larger is refused with
 * `413` before the body is parsed, so a hostile client cannot make the route
 * buffer megabytes or forward them to the model.
 */
export const MAX_REQUEST_BYTES = 64 * 1024;

/**
 * The `max_tokens` ceiling every route passes to the model. A GSE proposal is
 * a JSON revision plus a short rationale; 4096 output tokens is generous for
 * that and bounds the per-request cost. Routes may ask for less, never more.
 */
export const MAX_OUTPUT_TOKENS = 4096;

/**
 * Default per-identity rate-limit window: `RATE_LIMIT_MAX` requests per
 * `RATE_LIMIT_WINDOW_MS`. Applied per hashed IP and per user id (the routes
 * build both keys). Conservative by design — the AI routes are the only
 * server cost in the product and there is no account requirement to fall back
 * on.
 */
export const RATE_LIMIT_MAX = 20;
export const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;
