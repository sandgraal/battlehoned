import { describe, expect, it } from "vitest";

import type { AnthropicClient, MessagesRequest, MessagesResponse } from "./anthropic";
import { runToolUseLoop } from "./conversation";

function turn(
  content: MessagesResponse["content"],
  stop: string,
  usage = { input_tokens: 10, output_tokens: 5 },
): MessagesResponse {
  return { id: "msg", role: "assistant", content, stop_reason: stop, usage };
}

function scriptedClient(turns: MessagesResponse[]): {
  client: AnthropicClient;
  requests: MessagesRequest[];
} {
  const requests: MessagesRequest[] = [];
  let next = 0;
  return {
    requests,
    client: {
      async messages(request) {
        requests.push(request);
        const response = turns[next];
        next += 1;
        if (response === undefined) throw new Error("script exhausted");
        return response;
      },
    },
  };
}

const base = { model: "claude-opus-5", max_tokens: 100, system: [] };

describe("runToolUseLoop", () => {
  it("returns text and stops on end_turn without running tools", async () => {
    const { client, requests } = scriptedClient([turn([{ type: "text", text: "hi" }], "end_turn")]);
    const result = await runToolUseLoop({
      client,
      base,
      initialMessages: [{ role: "user", content: [{ type: "text", text: "q" }] }],
      runTool: () => {
        throw new Error("must not run");
      },
      maxRounds: 3,
      maxToolCallsPerRound: 2,
    });
    expect(result).toMatchObject({ text: "hi", toolCalls: [], rounds: 1, stopReason: "end_turn" });
    expect(requests).toHaveLength(1);
  });

  it("answers every tool_use with a tool_result in order, then continues", async () => {
    const { client, requests } = scriptedClient([
      turn(
        [
          { type: "text", text: "checking" },
          { type: "tool_use", id: "t1", name: "a", input: { x: 1 } },
          { type: "tool_use", id: "t2", name: "b", input: { y: 2 } },
        ],
        "tool_use",
      ),
      turn([{ type: "text", text: "done" }], "end_turn", { input_tokens: 20, output_tokens: 7 }),
    ]);
    const seen: [string, unknown][] = [];
    const result = await runToolUseLoop({
      client,
      base,
      initialMessages: [{ role: "user", content: [{ type: "text", text: "q" }] }],
      runTool: (name, input) => {
        seen.push([name, input]);
        return { content: `${name}-ok`, isError: name === "b" };
      },
      maxRounds: 3,
      maxToolCallsPerRound: 2,
    });
    expect(seen).toEqual([
      ["a", { x: 1 }],
      ["b", { y: 2 }],
    ]);
    expect(result.text).toBe("checking\n\ndone");
    expect(result.toolCalls).toEqual([
      { name: "a", isError: false },
      { name: "b", isError: true },
    ]);
    expect(result.usage).toMatchObject({ input_tokens: 30, output_tokens: 12 });
    const second = requests[1]!.messages;
    expect(second).toHaveLength(3);
    expect(second[1]?.role).toBe("assistant");
    expect(second[2]).toEqual({
      role: "user",
      content: [
        { type: "tool_result", tool_use_id: "t1", content: "a-ok" },
        { type: "tool_result", tool_use_id: "t2", content: "b-ok", is_error: true },
      ],
    });
  });

  it("refuses calls past the per-round cap but still answers them", async () => {
    const { client } = scriptedClient([
      turn(
        [
          { type: "tool_use", id: "t1", name: "a", input: {} },
          { type: "tool_use", id: "t2", name: "a", input: {} },
          { type: "tool_use", id: "t3", name: "a", input: {} },
        ],
        "tool_use",
      ),
      turn([{ type: "text", text: "done" }], "end_turn"),
    ]);
    let ran = 0;
    const result = await runToolUseLoop({
      client,
      base,
      initialMessages: [],
      runTool: () => {
        ran += 1;
        return { content: "ok", isError: false };
      },
      maxRounds: 3,
      maxToolCallsPerRound: 2,
    });
    expect(ran).toBe(2);
    expect(result.toolCalls).toEqual([
      { name: "a", isError: false },
      { name: "a", isError: false },
      { name: "a", isError: true },
    ]);
  });

  it("stops at the round cap with stopReason round_cap", async () => {
    const forever = Array.from({ length: 10 }, () =>
      turn([{ type: "tool_use", id: "t", name: "a", input: {} }], "tool_use"),
    );
    const { client, requests } = scriptedClient(forever);
    const result = await runToolUseLoop({
      client,
      base,
      initialMessages: [],
      runTool: () => ({ content: "ok", isError: false }),
      maxRounds: 4,
      maxToolCallsPerRound: 8,
    });
    expect(requests).toHaveLength(4);
    expect(result).toMatchObject({ rounds: 4, stopReason: "round_cap" });
    expect(result.toolCalls).toHaveLength(4);
  });
});
