/**
 * Prompt-cache helpers for the AI server routes (plan §8: "the static prefix
 * cached").
 *
 * Anthropic caches a prompt prefix when the last block of the prefix carries
 * `cache_control: { type: "ephemeral" }`. Our system prompt is a large static
 * prefix (the macro conventions and the rule catalogue, identical on every
 * request) followed by a small dynamic suffix (the player's stated habits).
 * Marking only the prefix keeps the cache key stable across players while the
 * per-player text still varies.
 *
 * This module only shapes the blocks; the prefix and suffix text arrive with
 * the routes that build real prompts (M5-02).
 */

/** A system-prompt content block in the shape the Messages API accepts. */
export interface SystemTextBlock {
  readonly type: "text";
  readonly text: string;
  readonly cache_control?: { readonly type: "ephemeral" };
}

/**
 * Build the system prompt as blocks with the static prefix marked cacheable.
 *
 * The prefix is always emitted and always carries `cache_control`. A non-empty
 * dynamic suffix is appended as a second, uncached block; an empty suffix is
 * omitted so the cache breakpoint stays at the end of the prefix.
 */
export function buildCachedSystemPrompt(
  staticPrefix: string,
  dynamicSuffix = "",
): SystemTextBlock[] {
  const blocks: SystemTextBlock[] = [
    { type: "text", text: staticPrefix, cache_control: { type: "ephemeral" } },
  ];
  if (dynamicSuffix.length > 0) {
    blocks.push({ type: "text", text: dynamicSuffix });
  }
  return blocks;
}
