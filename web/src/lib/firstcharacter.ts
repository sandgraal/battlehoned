import "server-only";

import { cookies } from "next/headers";

import { ACCESS_COOKIE } from "./authRoutes";
import { demoRoster } from "./characters";
import { dataSource, supabaseConfig } from "./data";
import { readShellState } from "./shellstate";

/**
 * The character the header's Keybinds & macros and Matches entries go to: the
 * first one the menu knows, which is the one played last (`currentCharacter` in nav.ts), or null for a
 * visitor with none.
 */
export async function menuCharacter(): Promise<string | null> {
  if (dataSource().mode === "demo") return demoRoster()[0]?.id ?? null;
  const config = supabaseConfig(process.env);
  if (!config) return null;
  const state = await readShellState(config, (await cookies()).get(ACCESS_COOKIE)?.value);
  return state.characters[0]?.id ?? null;
}
