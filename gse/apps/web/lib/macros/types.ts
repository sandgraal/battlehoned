/**
 * The plain (non-GSE) WoW macro creation type (M12-01, ADR-0016).
 *
 * A plain macro is a distinct creation type: ordinary character or account
 * macro text, **not** a GSE object and never routed through the `!GSE3!`
 * codec. It reuses `@gse/core`'s macro-line validation (the slash-command and
 * conditional whitelists) for its syntax check, but it has no `Versions`, no
 * blocks and no step compilation — it is exactly the text a player types into
 * WoW's macro window.
 *
 * Unlike a GSE creation, a plain macro is **mutable**: WoW macros are edited
 * in place, so `edit` updates the row and bumps `updatedAt`. The immutable-
 * revision invariant governs the GSE Revision model (`lib/store`), which this
 * type deliberately does not use.
 *
 * Honesty (ADR-0016, hard invariant): a macro's `[conditions]` are evaluated
 * by the game the instant the player presses the key — compile-time / press-
 * time text selection. They cannot read cooldowns, buffs, health, resources or
 * enemy count, and nothing here says or implies they can.
 */

/** Where the macro lives in game: a character-specific slot or an account-wide slot. */
export type MacroScope = "character" | "account";

/** WoW's hard limit on a single macro's text, in characters. */
export const MACRO_CHARACTER_LIMIT = 255;

export interface PlainMacro {
  id: string;
  name: string;
  scope: MacroScope;
  /** The raw macro text, exactly as it would be typed into WoW's macro window. */
  body: string;
  /** ISO-8601 UTC timestamp of first save. */
  createdAt: string;
  /** ISO-8601 UTC timestamp of the last edit; equal to `createdAt` on a fresh macro. */
  updatedAt: string;
}
