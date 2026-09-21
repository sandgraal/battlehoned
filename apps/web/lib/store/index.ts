/**
 * Local-first store (M2-01): the Dexie database, the immutable Revision model,
 * and workspace export/import. Public surface for the editor and wizard.
 *
 * Nothing here imports `@supabase/*` — the app is fully local until cloud sync
 * (M6), enforced by the lint rule in `@gse/eslint-config/next`.
 */
export { createWorkspaceDatabase, WorkspaceDatabase } from "./db";
export {
  createCreation,
  createWorkspace,
  ensureDefaultWorkspace,
  listCreations,
  renameCreation,
  restoreCreation,
  softDeleteCreation,
} from "./creations";
export { getRevision, listRevisions, restoreRevision, saveRevision } from "./save-revision";
export type { RestoreRevisionInput, SaveRevisionInput, SaveRevisionResult } from "./save-revision";
export {
  exportWorkspace,
  exportWorkspaceJson,
  importWorkspace,
  WORKSPACE_EXPORT_FORMAT,
  workspaceExportSchema,
} from "./workspace-io";
export type { ImportResult, WorkspaceExport } from "./workspace-io";
export {
  getPreferences,
  listCharacters,
  PREFERENCES_ID,
  removeCharacter,
  saveCharacter,
  saveClickRate,
  savePreferences,
  saveWizardDefaults,
} from "./preferences";
export type {
  CharacterRecord,
  CreationKind,
  CreationRecord,
  GseBody,
  HabitsPref,
  PreferencesRecord,
  RevisionRecord,
  RevisionSource,
  SaveCharacterInput,
  WizardDefaults,
  WorkspaceKind,
  WorkspaceRecord,
} from "./types";
