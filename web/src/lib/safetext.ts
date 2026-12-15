/**
 * Text from a synced report is the player's data, and may hold characters
 * that change what a reader sees or what a paste does: U+202E reverses the
 * text after it, U+2028 breaks a line, a bell or an escape reaches a
 * terminal. As the local UI does (its `visible` in page.js), such a
 * character is shown as a visible code and never applied, and a text that
 * holds one is never put on the clipboard.
 */

/** Control, format and separator characters: page.js's `UNSAFE`. */
const UNSAFE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

/** A surrogate half with no partner: JSON can carry one, and Python's plan checks refuse it. */
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

/** "a\u202eb" → "a⟨U+202E⟩b". Non-strings are "". */
export function visible(text: unknown): string {
  if (typeof text !== "string") return "";
  return text.replace(UNSAFE, (ch) => {
    const code = (ch.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0");
    return `⟨U+${code}⟩`;
  });
}

/**
 * Whether `text` may be copied as it is: it holds no unsafe character, except
 * a line feed (U+000A) when `allowNewlines` is set (a SimulationCraft profile
 * is lines). A carriage return, a tab or anything else is refused.
 */
export function copySafe(text: string, { allowNewlines = false }: { allowNewlines?: boolean } = {}): boolean {
  if (LONE_SURROGATE.test(text)) return false;
  for (const m of text.matchAll(UNSAFE)) {
    if (allowNewlines && m[0] === "\n") continue;
    return false;
  }
  return true;
}

/** Each unsafe character in `text`, as "U+XXXX", once, for the refusal's words. */
export function unsafeCodes(text: string, { allowNewlines = false }: { allowNewlines?: boolean } = {}): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(UNSAFE)) {
    if (allowNewlines && m[0] === "\n") continue;
    out.add(`U+${(m[0].codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}`);
  }
  return [...out];
}

/** Line-by-line `visible`, keeping the line feeds of a multi-line text. */
export function visibleLines(text: unknown): string {
  if (typeof text !== "string") return "";
  return text.split("\n").map(visible).join("\n");
}
