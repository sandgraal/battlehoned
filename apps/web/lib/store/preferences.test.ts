import "fake-indexeddb/auto";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { WorkspaceDatabase } from "./db";
import {
  getPreferences,
  listCharacters,
  PREFERENCES_ID,
  removeCharacter,
  saveCharacter,
  saveClickRate,
  savePreferences,
  saveWizardDefaults,
} from "./preferences";
import { freshDb } from "./test-support";
import type { SaveCharacterInput, WizardDefaults } from "./types";

const RET: WizardDefaults = {
  classId: 2,
  specId: 70,
  level: 70,
  habits: { cooldowns: true, aoe: false, pet: false, autoTarget: false },
};

const FURY: WizardDefaults = {
  classId: 1,
  specId: 72,
  level: 80,
  habits: { cooldowns: false, aoe: true, pet: false, autoTarget: true },
};

function character(over: Partial<SaveCharacterInput> = {}): SaveCharacterInput {
  return {
    region: "us",
    realm: "Area 52",
    name: "Bootybay",
    classId: 2,
    specId: 70,
    level: 70,
    className: "Paladin",
    specName: "Retribution",
    talentSpellIds: [12345, 67890],
    ...over,
  };
}

describe("preferences store (M9-05)", () => {
  let db: WorkspaceDatabase;

  beforeEach(() => {
    db = freshDb();
  });

  afterEach(async () => {
    await db.delete();
  });

  describe("wizard defaults and click rate", () => {
    it("returns undefined before anything is saved — a clean empty state, not an error", async () => {
      expect(await getPreferences(db)).toBeUndefined();
    });

    it("stores and restores the last wizard spec/level/habits", async () => {
      await saveWizardDefaults(db, RET);
      const prefs = await getPreferences(db);
      expect(prefs?.id).toBe(PREFERENCES_ID);
      expect(prefs?.wizard).toEqual(RET);
    });

    it("overwrites the wizard defaults on the next run", async () => {
      await saveWizardDefaults(db, RET);
      await saveWizardDefaults(db, FURY);
      const prefs = await getPreferences(db);
      expect(prefs?.wizard).toEqual(FURY);
    });

    it("merges click rate without dropping the stored wizard defaults, and vice versa", async () => {
      await saveWizardDefaults(db, RET);
      await saveClickRate(db, 100);
      let prefs = await getPreferences(db);
      expect(prefs?.wizard).toEqual(RET);
      expect(prefs?.clickRateMs).toBe(100);

      await saveWizardDefaults(db, FURY);
      prefs = await getPreferences(db);
      expect(prefs?.clickRateMs).toBe(100);
      expect(prefs?.wizard).toEqual(FURY);
    });

    it("keeps a single preferences row across many writes", async () => {
      await savePreferences(db, { wizard: RET });
      await savePreferences(db, { clickRateMs: 250 });
      await savePreferences(db, { wizard: FURY });
      expect(await db.preferences.count()).toBe(1);
    });
  });

  describe("character roster", () => {
    it("starts empty", async () => {
      expect(await listCharacters(db)).toEqual([]);
    });

    it("saves a character and lists it", async () => {
      const saved = await saveCharacter(db, character());
      const roster = await listCharacters(db);
      expect(roster).toHaveLength(1);
      expect(roster[0]?.id).toBe(saved.id);
      expect(roster[0]?.name).toBe("Bootybay");
      expect(roster[0]?.talentSpellIds).toEqual([12345, 67890]);
    });

    it("refreshes the matching character in place rather than duplicating it", async () => {
      const first = await saveCharacter(db, character({ level: 70 }));
      const second = await saveCharacter(db, character({ level: 80, specId: 65 }));
      const roster = await listCharacters(db);
      expect(roster).toHaveLength(1);
      expect(second.id).toBe(first.id);
      expect(roster[0]?.level).toBe(80);
      expect(roster[0]?.specId).toBe(65);
    });

    it("treats region/realm/name as case- and space-insensitive identity", async () => {
      await saveCharacter(db, character({ realm: "Area 52", name: "Bootybay" }));
      await saveCharacter(db, character({ realm: "  area 52 ", name: "BOOTYBAY" }));
      expect(await listCharacters(db)).toHaveLength(1);
    });

    it("keeps distinct characters apart", async () => {
      await saveCharacter(db, character({ name: "Bootybay" }));
      await saveCharacter(db, character({ name: "Ashbringer" }));
      expect(await listCharacters(db)).toHaveLength(2);
    });

    it("removes a character; unknown ids are a no-op", async () => {
      const saved = await saveCharacter(db, character());
      await removeCharacter(db, "not-a-real-id");
      expect(await listCharacters(db)).toHaveLength(1);
      await removeCharacter(db, saved.id);
      expect(await listCharacters(db)).toEqual([]);
    });
  });

  describe("clearing storage resets cleanly", () => {
    it("a freshly opened database has no preferences and an empty roster", async () => {
      await saveWizardDefaults(db, RET);
      await saveClickRate(db, 100);
      await saveCharacter(db, character());
      // A brand-new database (as if the player cleared site data) starts blank.
      const fresh = freshDb();
      try {
        expect(await getPreferences(fresh)).toBeUndefined();
        expect(await listCharacters(fresh)).toEqual([]);
      } finally {
        await fresh.delete();
      }
    });
  });
});
