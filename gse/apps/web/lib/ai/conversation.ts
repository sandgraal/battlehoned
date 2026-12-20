import type {
  AnthropicClient,
  AssistantBlock,
  MessageParam,
  MessagesRequest,
  ToolResultBlock,
  Usage,
} from "./anthropic";
import type { ToolOutcome } from "./tools";

/**
 * The tool-use loop (M5-02): send the conversation, run every tool the model
 * asks for, feed the results back, repeat until the model stops or a cap is
 * hit. The loop is generic over {@link ToolRunner} so the routes decide which
 * tools exist and what they may touch.
 *
 * Caps are hard: {@link RunOptions.maxRounds} model turns and
 * {@link RunOptions.maxToolCallsPerRound} tool calls in one turn. A hostile or
 * looping model runs out of rounds and the route reports `round_cap`; it can
 * never make the server loop indefinitely or call a tool without a result
 * being recorded.
 */

/** Runs one tool call. The `input` is untrusted model output; the runner validates it. */
export type ToolRunner = (name: string, input: unknown) => ToolOutcome;

export interface RunOptions {
  readonly client: AnthropicClient;
  /** The request without `messages`; the loop supplies those. */
  readonly base: Omit<MessagesRequest, "messages">;
  readonly initialMessages: readonly MessageParam[];
  readonly runTool: ToolRunner;
  readonly maxRounds: number;
  readonly maxToolCallsPerRound: number;
}

/** One tool call the loop made, for the response and the (count-only) log. */
export interface ToolCallRecord {
  readonly name: string;
  readonly isError: boolean;
}

export interface RunResult {
  /** Every text block the model produced, in order, joined by blank lines. */
  readonly text: string;
  readonly toolCalls: ToolCallRecord[];
  /** Model turns consumed. */
  readonly rounds: number;
  /** The last turn's `stop_reason`, or `"round_cap"` when the loop cut the model off mid-tool-use. */
  readonly stopReason: string;
  readonly usage: Usage;
}

function addUsage(total: Usage, turn: Usage): Usage {
  return {
    input_tokens: total.input_tokens + turn.input_tokens,
    output_tokens: total.output_tokens + turn.output_tokens,
    cache_creation_input_tokens:
      (total.cache_creation_input_tokens ?? 0) + (turn.cache_creation_input_tokens ?? 0),
    cache_read_input_tokens:
      (total.cache_read_input_tokens ?? 0) + (turn.cache_read_input_tokens ?? 0),
  };
}

const TOO_MANY_TOOL_CALLS: ToolOutcome = {
  content: JSON.stringify({ error: "too many tool calls in one turn; this call was not run" }),
  isError: true,
};

/**
 * Run the loop. Every `tool_use` block gets exactly one `tool_result` (so the
 * conversation stays well-formed for the API), even when the call was refused
 * for exceeding the per-round cap.
 */
export async function runToolUseLoop(options: RunOptions): Promise<RunResult> {
  const messages: MessageParam[] = [...options.initialMessages];
  const texts: string[] = [];
  const toolCalls: ToolCallRecord[] = [];
  let usage: Usage = { input_tokens: 0, output_tokens: 0 };
  let rounds = 0;
  let stopReason = "";

  while (rounds < options.maxRounds) {
    rounds += 1;
    const response = await options.client.messages({ ...options.base, messages });
    usage = addUsage(usage, response.usage);
    stopReason = response.stop_reason ?? "";

    const assistantContent: AssistantBlock[] = [];
    const toolUses: { id: string; name: string; input: unknown }[] = [];
    for (const block of response.content) {
      assistantContent.push(block);
      if (block.type === "text") texts.push(block.text);
      else toolUses.push({ id: block.id, name: block.name, input: block.input });
    }

    if (toolUses.length === 0 || response.stop_reason !== "tool_use") break;

    const results: ToolResultBlock[] = toolUses.map((use, index) => {
      const outcome =
        index < options.maxToolCallsPerRound
          ? options.runTool(use.name, use.input)
          : TOO_MANY_TOOL_CALLS;
      toolCalls.push({ name: use.name, isError: outcome.isError });
      return {
        type: "tool_result",
        tool_use_id: use.id,
        content: outcome.content,
        ...(outcome.isError ? { is_error: true } : {}),
      };
    });

    messages.push({ role: "assistant", content: assistantContent });
    messages.push({ role: "user", content: results });

    if (rounds >= options.maxRounds) {
      stopReason = "round_cap";
      break;
    }
  }

  return { text: texts.join("\n\n").trim(), toolCalls, rounds, stopReason, usage };
}
