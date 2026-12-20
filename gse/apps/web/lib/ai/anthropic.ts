import { z } from "zod";

import type { SystemTextBlock } from "./prompt-cache";

/**
 * A minimal Anthropic Messages API client for the AI server routes (M5-02).
 *
 * Deliberately not the SDK: the routes need exactly one endpoint, the
 * transport has to be injectable so every test replays a recorded response
 * with no live call (AGENTS.md, "record, replay"), and a hand-rolled client is
 * a small, auditable seam for the one place the Anthropic key is used.
 *
 * Trust boundary: everything that comes back from the model is untrusted
 * input. {@link MessagesResponseSchema} parses the wire response as data; the
 * `input` of a `tool_use` block stays `unknown` until the tool runner
 * validates it against the tool's own Zod schema. Nothing here logs, throws
 * with, or echoes the key or the response body.
 */

export const ANTHROPIC_MESSAGES_URL = "https://api.anthropic.com/v1/messages";
export const ANTHROPIC_VERSION = "2023-06-01";

/** A text block, in either direction. */
export interface TextBlock {
  readonly type: "text";
  readonly text: string;
}

/** The model asking for a tool to run. `input` is untrusted until validated. */
export interface ToolUseBlock {
  readonly type: "tool_use";
  readonly id: string;
  readonly name: string;
  readonly input: unknown;
}

/** Our answer to a `tool_use` block. */
export interface ToolResultBlock {
  readonly type: "tool_result";
  readonly tool_use_id: string;
  readonly content: string;
  readonly is_error?: boolean;
}

export type AssistantBlock = TextBlock | ToolUseBlock;
export type UserBlock = TextBlock | ToolResultBlock;

export interface MessageParam {
  readonly role: "user" | "assistant";
  readonly content: readonly (UserBlock | AssistantBlock)[];
}

/** A tool the model may call. `input_schema` is JSON Schema; the runner re-validates with Zod. */
export interface ToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly input_schema: Record<string, unknown>;
}

export interface MessagesRequest {
  readonly model: string;
  readonly max_tokens: number;
  readonly system: readonly SystemTextBlock[];
  readonly tools?: readonly ToolDefinition[];
  readonly tool_choice?: { readonly type: "auto" | "any" | "none" };
  readonly messages: readonly MessageParam[];
}

export interface Usage {
  readonly input_tokens: number;
  readonly output_tokens: number;
  readonly cache_creation_input_tokens?: number;
  readonly cache_read_input_tokens?: number;
}

export interface MessagesResponse {
  readonly id: string;
  readonly role: "assistant";
  readonly content: readonly AssistantBlock[];
  readonly stop_reason: string | null;
  readonly usage: Usage;
}

const TextBlockSchema = z.object({ type: z.literal("text"), text: z.string() });
const ToolUseBlockSchema = z.object({
  type: z.literal("tool_use"),
  id: z.string().min(1),
  name: z.string().min(1),
  input: z.unknown(),
});
/**
 * Any other block type (e.g. `thinking`) is carried through the parse and then
 * ignored. A `text` or `tool_use` block that fails its own schema must not
 * fall through to here, so those two types are excluded.
 */
const OtherBlockSchema = z
  .object({ type: z.string().refine((type) => type !== "text" && type !== "tool_use") })
  .loose();

/**
 * The wire shape of a Messages response. Parsed with Zod because the body is
 * untrusted: a proxy, an outage page or a hostile upstream must fail here as
 * data, not deeper in the loop.
 */
export const MessagesResponseSchema = z
  .object({
    id: z.string(),
    role: z.literal("assistant"),
    content: z.array(z.union([TextBlockSchema, ToolUseBlockSchema, OtherBlockSchema])),
    stop_reason: z.string().nullable(),
    usage: z
      .object({
        input_tokens: z.number().int().nonnegative(),
        output_tokens: z.number().int().nonnegative(),
        cache_creation_input_tokens: z.number().int().nonnegative().optional(),
        cache_read_input_tokens: z.number().int().nonnegative().optional(),
      })
      .loose(),
  })
  .loose();

/** The subset of `fetch` the client needs; injectable so tests replay a fixture. */
export type AnthropicFetch = (
  input: string,
  init: { method: "POST"; headers: Record<string, string>; body: string },
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

/**
 * Raised when the upstream call fails. Carries only the HTTP status — never
 * the response body, which could echo request content — so it is safe to log
 * and to map to a route outcome.
 */
export class AnthropicApiError extends Error {
  constructor(readonly status: number) {
    super(`Anthropic Messages API request failed with status ${status}`);
    this.name = "AnthropicApiError";
  }
}

/** Raised when the upstream body is not a Messages response. */
export class AnthropicShapeError extends Error {
  constructor() {
    super("Anthropic Messages API response was not a valid message");
    this.name = "AnthropicShapeError";
  }
}

export interface AnthropicClient {
  messages(request: MessagesRequest): Promise<MessagesResponse>;
}

/**
 * Build a client bound to one key and one transport. The key lives in a
 * closure and is only ever written into the `x-api-key` header of the
 * outbound call; the client exposes no way to read it back.
 */
export function createAnthropicClient(options: {
  apiKey: string;
  fetch: AnthropicFetch;
  url?: string;
}): AnthropicClient {
  const url = options.url ?? ANTHROPIC_MESSAGES_URL;
  const transport = options.fetch;
  const apiKey = options.apiKey;
  return {
    async messages(request: MessagesRequest): Promise<MessagesResponse> {
      const response = await transport(url, {
        method: "POST",
        headers: {
          "x-api-key": apiKey,
          "anthropic-version": ANTHROPIC_VERSION,
          "content-type": "application/json",
        },
        body: JSON.stringify(request),
      });
      if (!response.ok) throw new AnthropicApiError(response.status);
      const parsed = MessagesResponseSchema.safeParse(await response.json());
      if (!parsed.success) throw new AnthropicShapeError();
      const content: AssistantBlock[] = [];
      for (const block of parsed.data.content) {
        if (block.type === "text") content.push({ type: "text", text: block.text as string });
        else if (block.type === "tool_use") {
          content.push({
            type: "tool_use",
            id: block.id as string,
            name: block.name as string,
            input: block.input,
          });
        }
      }
      return {
        id: parsed.data.id,
        role: "assistant",
        content,
        stop_reason: parsed.data.stop_reason,
        usage: parsed.data.usage,
      };
    },
  };
}

/** The platform `fetch`, narrowed to the client's transport type. */
export function platformAnthropicFetch(): AnthropicFetch {
  return globalThis.fetch as unknown as AnthropicFetch;
}
