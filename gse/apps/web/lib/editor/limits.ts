/**
 * The game-client limits the editor surfaces, re-exported from `@gse/core` so
 * the numbers come from the package that owns the compiler and validator, never
 * from a constant typed into the UI (`.claude/rules/web.md`). WoW fails a macro
 * over 255 characters and GSE's Lua reports "function or expression too complex"
 * past 255 compiled steps (`docs/MACRO_CONVENTIONS.md`, `docs/GSE_FORMAT.md`
 * §2.4).
 */
import { GSE_STEP_LIMIT } from "@gse/core";
import { LIMITS } from "@gse/core/schema";

export { GSE_STEP_LIMIT };
export const GSE_BLOCK_CHAR_LIMIT = LIMITS.blockCharacters;
