import { describe, expect, it } from "vitest";

import { buildCachedSystemPrompt } from "./prompt-cache";

describe("buildCachedSystemPrompt", () => {
  it("marks the static prefix cacheable and nothing else", () => {
    const blocks = buildCachedSystemPrompt("STATIC RULES", "player habits");
    expect(blocks).toEqual([
      { type: "text", text: "STATIC RULES", cache_control: { type: "ephemeral" } },
      { type: "text", text: "player habits" },
    ]);
  });

  it("omits the dynamic block when the suffix is empty so the cache breakpoint stays at the prefix", () => {
    const blocks = buildCachedSystemPrompt("STATIC RULES");
    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.cache_control).toEqual({ type: "ephemeral" });
  });
});
