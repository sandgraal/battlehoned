/**
 * Local-first store — record types (M2-01).
 *
 * These mirror the domain model in `docs/IMPLEMENTATION_PLAN.md` §5 and the
 * Dexie tables in §9. Three hard invariants shape them:
 *
 * - **Revisions are immutable.** A save is a new `RevisionRecord` row; there is
 *   no update path. History, diffing and the AI feedback loop depend on it.
 * - **Game data is versioned.** Every revision records the `gameVersion` it was
 *   built against so a revision authored three patches ago still renders.
 * - **Unknown fields are preserved.** `RevisionRecord.body` is the decoded
 *   `@gse/core` model with every unrecognised key intact; the store never
 *   reshapes it.
 *
 * A `RevisionRecord` is content-addressed by `contentHash` — the SHA-256 of the
 * canonical CBOR of `body`, computed by `@gse/core`'s `contentHash`, never
 * recomputed here. Two saves with the same meaning share a hash and dedupe on
 * the unique `[creationId+contentHash]` index (§9).
 */
import type { GseObject, GseObjectKind } from "@gse/core";

/**
 * The decoded GSE model stored as a revision's `body`: a sequence, collection,
 * variable or macro, with every unknown key preserved. A store-local alias for
 * `@gse/core`'s `GseObject` so call sites read as store code.
 */
export type GseBody = GseObject;

/** A creation is one of the four things a `!GSE3!` string can carry. */
export type CreationKind = GseObjectKind;

/** Where a revision came from (§5). Never combat state — GSE cannot read it. */
export type RevisionSource = "editor" | "wizard" | "ai" | "import";

/** A local workspace, or one later claimed by an account (cloud sync is M6). */
export type WorkspaceKind = "local" | "claimed";

export interface WorkspaceRecord {
  id: string;
  kind: WorkspaceKind;
  /** ISO-8601 UTC timestamp. */
  createdAt: string;
}

export interface CreationRecord {
  id: string;
  workspaceId: string;
  kind: CreationKind;
  name: string;
  /** The id of the newest revision, or `null` before the first save. */
  latestRevisionId: string | null;
  /**
   * Soft delete: an ISO-8601 timestamp once the creation is trashed, else
   * `null`. The row and its revisions are kept so the delete can be undone and
   * history survives.
   */
  deletedAt: string | null;
}

/**
 * The wizard play-habit toggles, persisted as a preference (M9-05). Structurally
 * the wizard's `WizardHabits` (`@gse/rotations` `GenerationHabits`); kept as a
 * plain local shape so the store never depends on the rotations package. Every
 * habit is a compile-time switch, never combat state — GSE cannot read the fight.
 */
export interface HabitsPref {
  cooldowns: boolean;
  aoe: boolean;
  pet: boolean;
  autoTarget: boolean;
}

/**
 * The last spec/level/habits the wizard was run with (M9-05), restored when the
 * wizard reopens so it no longer resets to Paladin/Ret/70 each time.
 */
export interface WizardDefaults {
  classId: number;
  specId: number;
  level: number;
  habits: HabitsPref;
}

/**
 * The single local preferences row (M9-05). Local-first (ADR-0006): it lives in
 * IndexedDB on this device, needs no account, and is safe to clear — a missing
 * row means "no preference yet", never an error.
 */
export interface PreferencesRecord {
  /** Fixed singleton key — there is one preferences row per local workspace. */
  id: string;
  /** Last wizard class/spec/level/habits, or `null` before the first run. */
  wizard: WizardDefaults | null;
  /** Last simulator click rate (ms per click), or `null` for the GSE default. */
  clickRateMs: number | null;
  /** ISO-8601 UTC timestamp of the last write. */
  updatedAt: string;
}

/**
 * A character saved to the local roster (M9-05). Offered by the wizard on reopen
 * to pre-fill class / spec / level and the active talent loadout, exactly as an
 * import would. Purely local (ADR-0006); nothing here talks to an account, and
 * the region/realm/name are the player's own note, never sent anywhere on load.
 */
export interface CharacterRecord {
  id: string;
  region: string;
  realm: string;
  name: string;
  classId: number;
  specId: number;
  level: number;
  /** Class display name, as imported — for the roster label. */
  className: string;
  /** Spec display name, as imported — for the roster label. */
  specName: string;
  /**
   * The active talent-loadout spell ids at save time (M7-04). A convenience
   * (ADR-0007): names still resolve from `@gse/wow-data`. Never combat state.
   */
  talentSpellIds?: readonly number[];
  /** ISO-8601 UTC timestamp of when the character was saved or last refreshed. */
  savedAt: string;
}

/** The fields needed to save a character to the roster — the record without its stored keys. */
export type SaveCharacterInput = Omit<CharacterRecord, "id" | "savedAt">;

export interface RevisionRecord {
  id: string;
  creationId: string;
  /** The revision this one was saved from, or `null` for the first. */
  parentRevisionId: string | null;
  /** SHA-256 of the canonical CBOR of `body` (`@gse/core` `contentHash`). */
  contentHash: string;
  /** The decoded GSE model, unknown keys included. Never mutated in place. */
  body: GseBody;
  /** The `@gse/wow-data` game version this revision was built against. */
  gameVersion: string;
  /** The `GSEVersion` the codec would emit for this body (e.g. 3300). */
  gseVersionEmitted: number;
  /** A free-text note the author attached to this save. */
  note: string;
  source: RevisionSource;
  /** ISO-8601 UTC timestamp. */
  createdAt: string;
}
