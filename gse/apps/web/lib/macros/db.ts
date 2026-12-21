/**
 * Local-first store for plain macros (M12-01, ADR-0016).
 *
 * Plain macros are a distinct creation type, so they get their own Dexie
 * database rather than a table on the GSE `WorkspaceDatabase`. Two reasons:
 * their record shape is different (mutable text, no immutable-revision chain,
 * no GSE `body`), and keeping them separate avoids a `WorkspaceDatabase`
 * schema-version bump that would collide with other in-flight editor work.
 *
 * IndexedDB in the browser; tests point it at `fake-indexeddb`. No `@supabase/*`
 * import lives here — the app builds, validates and stores fully offline
 * (`.claude/rules/web.md`); cloud sync is M6.
 */
import Dexie, { type Table } from "dexie";

import type { PlainMacro } from "./types";

export class MacroDatabase extends Dexie {
  macros!: Table<PlainMacro, string>;

  constructor(name = "gse-architect-macros") {
    super(name);
    this.version(1).stores({
      // `updatedAt` is indexed so the list can render newest-edited first.
      macros: "id, name, scope, createdAt, updatedAt",
    });
  }
}

/**
 * Open a fresh, named database. The browser app uses the default name; each
 * test passes a unique name so suites never share IndexedDB state.
 */
export function createMacroDatabase(name?: string): MacroDatabase {
  return new MacroDatabase(name);
}
