import { NextResponse } from "next/server";
import type { z } from "zod";

import {
  type AnthropicClient,
  AnthropicApiError,
  type AnthropicFetch,
  AnthropicShapeError,
  createAnthropicClient,
  platformAnthropicFetch,
  type ToolDefinition,
  type Usage,
} from "./anthropic";
import { type RunResult, runToolUseLoop, type ToolRunner } from "./conversation";
import { AiEnvError, type AiRuntimeConfig, type AiSecrets, loadAiEnv } from "./env";
import { createAiLogger, fingerprintIp, hashBody, type LogSink } from "./logging";
import type { SystemTextBlock } from "./prompt-cache";
import { createRateLimiter, type RateLimiter } from "./rate-limit";
import { readBodyWithinCap, RequestTooLargeError } from "./request";

/**
 * The request pipeline every AI route runs (M5-01 foundation, factored out of
 * the M5-02 handler when M5-05 added a route with no input sequence):
 *
 * env → configured? → rate limit → size cap → body hash → the route's own
 * handling → the model → the response.
 *
 * The pieces that touch a secret, an address or a log line live here, once:
 * the key is read from the validated env and handed to the Anthropic client
 * and to nothing else; the address is fingerprinted for the limiter and
 * discarded; the body is hashed for the log and never logged. A route
 * supplies only its own resolution of the body and its response.
 */

/** Hard caps on the tool-use loop. */
export const MAX_ROUNDS = 6;
export const MAX_TOOL_CALLS_PER_ROUND = 8;

/** Everything a test injects. Production uses the defaults. */
export interface AiRouteDeps {
  readonly env?: Record<string, string | undefined>;
  readonly fetch?: AnthropicFetch;
  readonly limiter?: RateLimiter;
  readonly sink?: LogSink;
  readonly now?: () => number;
  readonly maxRounds?: number;
}

export interface UsageSummary {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadInputTokens: number;
  readonly cacheCreationInputTokens: number;
}

/** Every error the routes return: a status, a machine tag and a value-free detail. */
interface ErrorBody {
  readonly status: "error";
  readonly outcome: string;
  readonly detail: string;
  readonly issues?: string[];
}

/**
 * A route failure. `outcome` is the machine tag the client sees; `logOutcome`
 * is what the log line carries when it should say more (an upstream status)
 * without the client learning it.
 */
export class RouteError extends Error {
  constructor(
    readonly httpStatus: number,
    readonly outcome: string,
    detail: string,
    readonly issues?: string[],
    readonly logOutcome: string = outcome,
  ) {
    super(detail);
    this.name = "RouteError";
  }
}

export function errorResponse(error: RouteError, headers?: Record<string, string>): NextResponse {
  const body: ErrorBody = {
    status: "error",
    outcome: error.outcome,
    detail: error.message,
    ...(error.issues === undefined ? {} : { issues: error.issues }),
  };
  return NextResponse.json(body, { status: error.httpStatus, headers });
}

/** Zod issues as `path: message`; the offending values are never echoed. */
export function issueStrings(error: z.ZodError): string[] {
  return error.issues
    .slice(0, 20)
    .map((issue) => `${issue.path.map(String).join(".") || "(root)"}: ${issue.message}`);
}

/** The first hop of `x-forwarded-for`, else `x-real-ip`, else a constant. Fingerprinted, never kept raw. */
function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded !== null) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

let sharedLimiter: { backend: string; limiter: RateLimiter } | undefined;

/** One limiter per process, matching the env's backend. Tests inject their own. */
function limiterFor(config: AiRuntimeConfig, secrets: AiSecrets): RateLimiter {
  if (sharedLimiter === undefined || sharedLimiter.backend !== config.rateLimitBackend) {
    sharedLimiter = {
      backend: config.rateLimitBackend,
      limiter: createRateLimiter(config, secrets),
    };
  }
  return sharedLimiter.limiter;
}

export function summariseUsage(usage: Usage): UsageSummary {
  return {
    inputTokens: usage.input_tokens,
    outputTokens: usage.output_tokens,
    cacheReadInputTokens: usage.cache_read_input_tokens ?? 0,
    cacheCreationInputTokens: usage.cache_creation_input_tokens ?? 0,
  };
}

/** The fields a route may add to its log line. Counts and tags only (`AI_LOG_KEYS`). */
export interface RouteLogFields {
  readonly status: number;
  readonly outcome: string;
  readonly toolCalls?: number;
  readonly rounds?: number;
  readonly inputTokens?: number;
  readonly outputTokens?: number;
}

/** What a route's handler gets once the request has passed every gate. */
export interface PipelineContext {
  readonly config: AiRuntimeConfig;
  /** The request body, within the size cap. Parsed by the route; never logged. */
  readonly text: string;
  readonly client: AnthropicClient;
  readonly maxRounds: number;
  /** Log a line for this request: the body hash and rate-limit fields are added here. */
  readonly log: (fields: RouteLogFields) => void;
}

/** What a route needs from the model: the prompt, the tools and the runner that guards them. */
export interface ModelRun {
  readonly system: readonly SystemTextBlock[];
  readonly tools: readonly ToolDefinition[];
  readonly userText: string;
  readonly runTool: ToolRunner;
}

/**
 * Run the tool-use loop for a route. Upstream failures become a 502
 * {@link RouteError}, with the upstream status in the log tag only.
 */
export async function runModel(context: PipelineContext, run: ModelRun): Promise<RunResult> {
  try {
    return await runToolUseLoop({
      client: context.client,
      base: {
        model: context.config.model,
        max_tokens: context.config.maxOutputTokens,
        system: run.system,
        tools: run.tools,
        tool_choice: { type: "auto" },
      },
      initialMessages: [{ role: "user", content: [{ type: "text", text: run.userText }] }],
      runTool: run.runTool,
      maxRounds: context.maxRounds,
      maxToolCallsPerRound: MAX_TOOL_CALLS_PER_ROUND,
    });
  } catch (error) {
    if (error instanceof AnthropicApiError) {
      throw new RouteError(
        502,
        "upstream_error",
        "The model request failed",
        undefined,
        `upstream_${error.status}`,
      );
    }
    if (error instanceof AnthropicShapeError) {
      throw new RouteError(502, "upstream_shape", "The model response was malformed");
    }
    throw new RouteError(502, "upstream_unreachable", "The model could not be reached");
  }
}

/**
 * Wrap a route's handler in the pipeline. `handle` receives the body text and
 * a logger and returns the response; a {@link RouteError} it throws is logged
 * by its tag and returned as JSON, and any other throw is a value-free 500.
 */
export function createAiPipeline(
  mode: string,
  deps: AiRouteDeps,
  handle: (context: PipelineContext) => Promise<NextResponse>,
): (request: Request) => Promise<NextResponse> {
  const route = `/api/ai/${mode}`;
  const event = `ai.${mode}`;
  const now = deps.now ?? Date.now;
  const maxRounds = deps.maxRounds ?? MAX_ROUNDS;

  return async (request: Request): Promise<NextResponse> => {
    const started = now();
    let loaded: ReturnType<typeof loadAiEnv>;
    try {
      loaded = loadAiEnv(deps.env ?? process.env);
    } catch (error) {
      const logger = createAiLogger({ sink: deps.sink });
      logger.log({ event, route, method: "POST", status: 503, outcome: "env_invalid" });
      const detail = error instanceof AiEnvError ? error.message : "AI environment failed to load";
      return errorResponse(new RouteError(503, "env_invalid", detail));
    }
    const { config, secrets } = loaded;
    const logger = createAiLogger({
      sink: deps.sink,
      secrets: [secrets.anthropicApiKey, secrets.upstashRedisRestToken],
    });
    const log = (
      fields: RouteLogFields & {
        bodyHash?: string;
        bodyBytes?: number;
        rateLimited?: boolean;
      },
    ): void => {
      logger.log({
        event,
        route,
        method: "POST",
        model: config.model,
        durationMs: now() - started,
        ...fields,
      });
    };

    if (!config.anthropicConfigured || secrets.anthropicApiKey === undefined) {
      log({ status: 503, outcome: "unconfigured" });
      return errorResponse(
        new RouteError(503, "unconfigured", "AI assist is not configured on this server"),
      );
    }

    // Rate limit by a salted, non-reversible fingerprint of the address.
    const limiter = deps.limiter ?? limiterFor(config, secrets);
    let limit: Awaited<ReturnType<RateLimiter["limit"]>>;
    try {
      limit = await limiter.limit(fingerprintIp(clientIp(request), secrets.anthropicApiKey));
    } catch {
      log({ status: 503, outcome: "rate_limiter_unavailable" });
      return errorResponse(new RouteError(503, "rate_limiter_unavailable", "Try again shortly"));
    }
    if (!limit.success) {
      log({ status: 429, outcome: "rate_limited", rateLimited: true });
      const retryAfter = Math.max(1, Math.ceil((limit.reset - now()) / 1000));
      return errorResponse(new RouteError(429, "rate_limited", "Too many requests"), {
        "retry-after": String(retryAfter),
      });
    }

    let text: string;
    try {
      text = await readBodyWithinCap(request, config.maxRequestBytes);
    } catch (error) {
      if (error instanceof RequestTooLargeError) {
        log({ status: 413, outcome: "too_large", rateLimited: false });
        return errorResponse(
          new RouteError(413, "too_large", `Request body exceeds ${config.maxRequestBytes} bytes`),
        );
      }
      log({ status: 400, outcome: "unreadable_body", rateLimited: false });
      return errorResponse(
        new RouteError(400, "unreadable_body", "Request body could not be read"),
      );
    }
    const { bodyHash, bodyBytes } = hashBody(text);
    const common = { bodyHash, bodyBytes, rateLimited: false };

    const client = createAnthropicClient({
      apiKey: secrets.anthropicApiKey,
      fetch: deps.fetch ?? platformAnthropicFetch(),
    });
    const context: PipelineContext = {
      config,
      text,
      client,
      maxRounds,
      log: (fields) => log({ ...common, ...fields }),
    };

    try {
      return await handle(context);
    } catch (error) {
      if (error instanceof RouteError) {
        log({ ...common, status: error.httpStatus, outcome: error.logOutcome });
        return errorResponse(error);
      }
      log({ ...common, status: 500, outcome: "internal" });
      return errorResponse(new RouteError(500, "internal", "Unexpected error"));
    }
  };
}
