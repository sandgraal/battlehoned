/**
 * Plain-macro CRUD (M12-01, ADR-0016).
 *
 * Create, edit, delete and list plain macros. Unlike GSE creations, a plain
 * macro is edited in place — WoW macros are mutable text — so `editMacro`
 * updates the row and bumps `updatedAt`. There is no revision chain here; the
 * immutable-revision invariant governs the GSE Revision model in `lib/store`.
 */
import { newId, nowIso } from "@/lib/store/ids";

import type { MacroDatabase } from "./db";
import type { MacroScope, PlainMacro } from "./types";

export interface CreateMacroInput {
  name: string;
  scope: MacroScope;
  body: string;
  /** Test seam for a deterministic id. */
  id?: string;
}

export async function createMacro(db: MacroDatabase, input: CreateMacroInput): Promise<PlainMacro> {
  const now = nowIso();
  const macro: PlainMacro = {
    id: input.id ?? newId(),
    name: input.name,
    scope: input.scope,
    body: input.body,
    createdAt: now,
    updatedAt: now,
  };
  await db.macros.add(macro);
  return macro;
}

export interface EditMacroInput {
  name?: string;
  scope?: MacroScope;
  body?: string;
}

/**
 * Edit an existing macro in place, bumping `updatedAt`. Returns the updated
 * record, or `undefined` if no macro has that id.
 */
export async function editMacro(
  db: MacroDatabase,
  id: string,
  changes: EditMacroInput,
): Promise<PlainMacro | undefined> {
  const existing = await db.macros.get(id);
  if (!existing) return undefined;
  const updated: PlainMacro = {
    ...existing,
    ...(changes.name !== undefined ? { name: changes.name } : {}),
    ...(changes.scope !== undefined ? { scope: changes.scope } : {}),
    ...(changes.body !== undefined ? { body: changes.body } : {}),
    updatedAt: nowIso(),
  };
  await db.macros.put(updated);
  return updated;
}

/** Delete a macro. Plain macros are ordinary editable text, so this is a hard delete. */
export async function deleteMacro(db: MacroDatabase, id: string): Promise<void> {
  await db.macros.delete(id);
}

export async function getMacro(db: MacroDatabase, id: string): Promise<PlainMacro | undefined> {
  return db.macros.get(id);
}

/** Every macro, newest edit first. */
export async function listMacros(db: MacroDatabase): Promise<PlainMacro[]> {
  const macros = await db.macros.toArray();
  return macros.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
