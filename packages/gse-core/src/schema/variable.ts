import { z } from "zod";

/**
 * Variable object — `docs/GSE_FORMAT.md` §4.1. No MetaData wrapper.
 *
 * `funct` is a Lua **expression** evaluating to a function; GSE runs
 * `loadstring("return " .. funct)()` and stores the result on `GSE.V[name]`.
 * Variables are evaluated out of combat only, on the events in `Events.lua`.
 */
export const VariableSchema = z.looseObject({
  funct: z.string().optional(),
  comments: z.string().optional(),
  Author: z.string().optional(),
  /** Set on export from the collection key. */
  name: z.string().optional(),
  objectType: z.literal("VARIABLE").optional(),
  LastUpdated: z.string().optional(),
  Dependencies: z
    .looseObject({
      Variables: z.array(z.string()).optional(),
      Sequences: z.array(z.string()).optional(),
      Macros: z.array(z.string()).optional(),
    })
    .optional(),
  eventEnabled: z.boolean().optional(),
  eventNames: z.array(z.string()).optional(),
  PlatformID: z.string().optional(),
  noExport: z.boolean().optional(),
});
export type Variable = z.infer<typeof VariableSchema>;
