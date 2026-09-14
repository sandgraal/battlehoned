import { z } from "zod";

import {
  DEFAULT_AI_MODEL,
  MAX_OUTPUT_TOKENS,
  MAX_REQUEST_BYTES,
  RATE_LIMIT_MAX,
  RATE_LIMIT_WINDOW_MS,
  isModelId,
} from "./model";

/**
 * Env validation for the AI server routes.
 *
 * Two hard rules make this module the auditable seam for secrets:
 *
 * 1. It is server-only. {@link loadAiEnv} throws if it ever runs in a browser
 *    bundle, so a refactor that imports it into a client component fails loudly
 *    instead of shipping `ANTHROPIC_API_KEY` to the browser.
 * 2. It splits its result in two. {@link AiRuntimeConfig} carries only
 *    non-secret facts (the model id, whether a key is present, which
 *    rate-limit backend is configured) and is what the health route and the
 *    logger may see. {@link AiSecrets} carries the key and the Upstash token
 *    and is returned separately so it can only reach the code that makes the
 *    outbound call — never a log, never a JSON response.
 *
 * A validation failure never echoes a value: the error lists the offending
 * variable names and what was wrong, so a malformed key cannot leak through a
 * stack trace.
 */

/** Non-secret configuration. Safe to log and to return from the health route. */
export interface AiRuntimeConfig {
  /** The pinned Claude model id the routes call. */
  readonly model: string;
  /** Whether `ANTHROPIC_API_KEY` is present and well-formed. Never the key itself. */
  readonly anthropicConfigured: boolean;
  /** Which rate-limit store the env selects. */
  readonly rateLimitBackend: "upstash" | "memory";
  /** The request-body cap the routes enforce, in bytes. */
  readonly maxRequestBytes: number;
  /** The `max_tokens` ceiling the routes pass to the model. */
  readonly maxOutputTokens: number;
  /** The per-identity rate-limit window. */
  readonly rateLimit: { readonly max: number; readonly windowMs: number };
}

/** Secret configuration. Never logged, never serialised, never sent to the client. */
export interface AiSecrets {
  readonly anthropicApiKey?: string;
  readonly upstashRedisRestUrl?: string;
  readonly upstashRedisRestToken?: string;
}

/** The full result of loading env: non-secret config plus the secrets, kept apart. */
export interface LoadedAiEnv {
  readonly config: AiRuntimeConfig;
  readonly secrets: AiSecrets;
}

/** A trimmed, non-empty string, or `undefined` when the variable is unset/blank. */
const optionalTrimmed = z
  .string()
  .transform((value) => value.trim())
  .transform((value) => (value.length === 0 ? undefined : value))
  .optional();

/** Positive-integer override read from a string env var. */
const optionalPositiveInt = z
  .string()
  .transform((value) => value.trim())
  .refine((value) => /^[0-9]+$/.test(value) && Number(value) > 0, {
    message: "must be a positive integer",
  })
  .transform((value) => Number(value))
  .optional();

const aiEnvSchema = z
  .object({
    ANTHROPIC_API_KEY: optionalTrimmed.refine((value) => value === undefined || value.length >= 8, {
      message: "must be at least 8 characters",
    }),
    ANTHROPIC_MODEL: optionalTrimmed.refine((value) => value === undefined || isModelId(value), {
      message: "must be a claude-* model id (lowercase letters, digits, dots, hyphens)",
    }),
    UPSTASH_REDIS_REST_URL: optionalTrimmed.refine(
      (value) => value === undefined || /^https:\/\/[^\s]+$/.test(value),
      { message: "must be an https URL" },
    ),
    UPSTASH_REDIS_REST_TOKEN: optionalTrimmed,
    RATE_LIMIT_MAX: optionalPositiveInt,
    RATE_LIMIT_WINDOW_MS: optionalPositiveInt,
  })
  .superRefine((env, ctx) => {
    const hasUrl = env.UPSTASH_REDIS_REST_URL !== undefined;
    const hasToken = env.UPSTASH_REDIS_REST_TOKEN !== undefined;
    if (hasUrl !== hasToken) {
      ctx.addIssue({
        code: "custom",
        message:
          "UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN must be set together or not at all",
        path: [hasUrl ? "UPSTASH_REDIS_REST_TOKEN" : "UPSTASH_REDIS_REST_URL"],
      });
    }
  });

/** Raised when env validation fails. Its message names variables, never values. */
export class AiEnvError extends Error {
  constructor(issues: readonly { path: string; message: string }[]) {
    const summary = issues.map((i) => `${i.path}: ${i.message}`).join("; ");
    super(`Invalid AI environment: ${summary}`);
    this.name = "AiEnvError";
  }
}

/**
 * Validate and split the AI environment. Reads from `source` (defaulting to
 * `process.env`) so tests never touch the real environment.
 *
 * @throws {AiEnvError} when a variable is present but malformed. Absent
 * optional variables are not an error: the app must build, validate, simulate
 * and export with no key at all (`docs/PRODUCT.md`, principle 1) — the AI
 * routes simply report themselves unconfigured.
 */
export function loadAiEnv(source: Record<string, string | undefined> = process.env): LoadedAiEnv {
  if (typeof window !== "undefined") {
    throw new Error("loadAiEnv() is server-only and must never run in the browser");
  }

  const parsed = aiEnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => ({
      path: issue.path.length > 0 ? String(issue.path[issue.path.length - 1]) : "(root)",
      message: issue.message,
    }));
    throw new AiEnvError(issues);
  }

  const env = parsed.data;
  const upstashConfigured =
    env.UPSTASH_REDIS_REST_URL !== undefined && env.UPSTASH_REDIS_REST_TOKEN !== undefined;

  const config: AiRuntimeConfig = {
    model: env.ANTHROPIC_MODEL ?? DEFAULT_AI_MODEL,
    anthropicConfigured: env.ANTHROPIC_API_KEY !== undefined,
    rateLimitBackend: upstashConfigured ? "upstash" : "memory",
    maxRequestBytes: MAX_REQUEST_BYTES,
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    rateLimit: {
      max: env.RATE_LIMIT_MAX ?? RATE_LIMIT_MAX,
      windowMs: env.RATE_LIMIT_WINDOW_MS ?? RATE_LIMIT_WINDOW_MS,
    },
  };

  const secrets: AiSecrets = {
    anthropicApiKey: env.ANTHROPIC_API_KEY,
    upstashRedisRestUrl: env.UPSTASH_REDIS_REST_URL,
    upstashRedisRestToken: env.UPSTASH_REDIS_REST_TOKEN,
  };

  return { config, secrets };
}
