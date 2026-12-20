import "fake-indexeddb/auto";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createMacroDatabase, type MacroDatabase } from "./db";
import { createMacro, deleteMacro, editMacro, getMacro, listMacros } from "./store";

let dbCount = 0;

describe("plain macro store — create / edit / delete", () => {
  let db: MacroDatabase;

  beforeEach(() => {
    db = createMacroDatabase(`macros-test-${dbCount++}`);
  });

  afterEach(async () => {
    await db.delete();
  });

  it("creates a macro with timestamps", async () => {
    const macro = await createMacro(db, {
      name: "Interrupt",
      scope: "character",
      body: "#showtooltip\n/cast Kick",
    });
    expect(macro.id).toBeTruthy();
    expect(macro.createdAt).toBe(macro.updatedAt);

    const stored = await getMacro(db, macro.id);
    expect(stored?.body).toBe("#showtooltip\n/cast Kick");
    expect(stored?.scope).toBe("character");
  });

  it("edits a macro in place and bumps updatedAt", async () => {
    const macro = await createMacro(db, {
      name: "Interrupt",
      scope: "character",
      body: "/cast Kick",
    });
    // Force a later timestamp than createdAt.
    await new Promise((resolve) => setTimeout(resolve, 5));
    const updated = await editMacro(db, macro.id, { body: "/cast Counterspell", scope: "account" });
    expect(updated).toBeDefined();
    expect(updated?.body).toBe("/cast Counterspell");
    expect(updated?.scope).toBe("account");
    expect(updated?.createdAt).toBe(macro.createdAt);
    expect((updated?.updatedAt ?? "") >= macro.updatedAt).toBe(true);

    const stored = await getMacro(db, macro.id);
    expect(stored?.body).toBe("/cast Counterspell");
  });

  it("returns undefined when editing a macro that does not exist", async () => {
    expect(await editMacro(db, "missing", { body: "x" })).toBeUndefined();
  });

  it("deletes a macro", async () => {
    const macro = await createMacro(db, { name: "Temp", scope: "character", body: "/cast X" });
    await deleteMacro(db, macro.id);
    expect(await getMacro(db, macro.id)).toBeUndefined();
  });

  it("lists macros newest edit first", async () => {
    const a = await createMacro(db, { name: "A", scope: "character", body: "/cast A" });
    await new Promise((resolve) => setTimeout(resolve, 5));
    await createMacro(db, { name: "B", scope: "character", body: "/cast B" });
    await new Promise((resolve) => setTimeout(resolve, 5));
    await editMacro(db, a.id, { body: "/cast A2" });

    const list = await listMacros(db);
    expect(list.map((m) => m.name)).toEqual(["A", "B"]);
  });
});
