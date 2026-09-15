import { describe, expect, it } from "vitest";

import {
  ANTHROPIC_MESSAGES_URL,
  ANTHROPIC_VERSION,
  AnthropicApiError,
  AnthropicShapeError,
  createAnthropicClient,
} from "./anthropic";

const request = {
  model: "claude-opus-5",
  max_tokens: 16,
  system: [{ type: "text" as const, text: "s" }],
  messages: [{ role: "user" as const, content: [{ type: "text" as const, text: "hi" }] }],
};

describe("createAnthropicClient", () => {
  it("posts JSON to the Messages endpoint with the key in a header only", async () => {
    let seen: { url: string; init: { headers: Record<string, string>; body: string } } | undefined;
    const client = createAnthropicClient({
      apiKey: "sk-ant-abcdefgh",
      fetch: async (url, init) => {
        seen = { url, init };
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: "msg_1",
            type: "message",
            role: "assistant",
            content: [
              { type: "thinking", thinking: "…" },
              { type: "text", text: "hello" },
              { type: "tool_use", id: "t1", name: "lookup_spell", input: { spellId: 1 } },
            ],
            stop_reason: "tool_use",
            usage: { input_tokens: 3, output_tokens: 4, cache_read_input_tokens: 2 },
          }),
        };
      },
    });
    const response = await client.messages(request);
    expect(seen?.url).toBe(ANTHROPIC_MESSAGES_URL);
    expect(seen?.init.headers).toEqual({
      "x-api-key": "sk-ant-abcdefgh",
      "anthropic-version": ANTHROPIC_VERSION,
      "content-type": "application/json",
    });
    expect(seen?.init.body).not.toContain("sk-ant-abcdefgh");
    expect(JSON.parse(seen?.init.body ?? "")).toEqual(request);
    // Unknown block types are dropped; text and tool_use are kept in order.
    expect(response.content).toEqual([
      { type: "text", text: "hello" },
      { type: "tool_use", id: "t1", name: "lookup_spell", input: { spellId: 1 } },
    ]);
    expect(response.stop_reason).toBe("tool_use");
    expect(response.usage.cache_read_input_tokens).toBe(2);
  });

  it("maps an upstream failure to AnthropicApiError carrying only the status", async () => {
    const client = createAnthropicClient({
      apiKey: "sk-ant-abcdefgh",
      fetch: async () => ({
        ok: false,
        status: 401,
        json: async () => ({ error: { message: "secret-echo sk-ant-abcdefgh" } }),
      }),
    });
    const error = await client.messages(request).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AnthropicApiError);
    expect((error as AnthropicApiError).status).toBe(401);
    expect(String(error)).not.toContain("secret-echo");
  });

  it("rejects a response that is not a message, including a text block with a non-string text", async () => {
    for (const body of [
      { hello: "world" },
      {
        id: "m",
        role: "user",
        content: [],
        stop_reason: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      },
      {
        id: "m",
        role: "assistant",
        content: [{ type: "text", text: { $ne: "" } }],
        stop_reason: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      },
      {
        id: "m",
        role: "assistant",
        content: [{ type: "tool_use", id: "", name: "x", input: {} }],
        stop_reason: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      },
    ]) {
      const client = createAnthropicClient({
        apiKey: "sk-ant-abcdefgh",
        fetch: async () => ({ ok: true, status: 200, json: async () => body }),
      });
      await expect(client.messages(request)).rejects.toBeInstanceOf(AnthropicShapeError);
    }
  });
});
