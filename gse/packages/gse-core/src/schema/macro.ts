import { z } from "zod";

/**
 * Macro object — `docs/GSE_FORMAT.md` §4.2.
 *
 * `category="p"` means per-character (`GSEMacros["Char-Realm"][name]`); absent
 * means account-wide. A `Managed` macro is recompiled through
 * `GSE.CompileMacroText` (names ↔ ids, `=GSE.V.X()` substitution).
 */
export const MacroSchema = z.looseObject({
  name: z.string().optional(),
  icon: z.union([z.string(), z.number()]).optional(),
  text: z.string().optional(),
  value: z.number().optional(),
  managedMacro: z.string().optional(),
  Managed: z.boolean().optional(),
  Author: z.string().optional(),
  comments: z.string().optional(),
  LastUpdated: z.string().optional(),
  /** `"p"` = per-character; absent = account-wide. */
  category: z.string().optional(),
  objectType: z.literal("MACRO").optional(),
  noExport: z.boolean().optional(),
});
export type Macro = z.infer<typeof MacroSchema>;
