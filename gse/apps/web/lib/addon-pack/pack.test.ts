import { decode, validate } from "@gse/core";
import { describe, expect, it } from "vitest";

import {
  AddonPackError,
  generateAddonPack,
  interfaceNumber,
  luaQuote,
  partitionPackable,
  sanitiseFolderName,
} from "./pack";
import {
  macroBody,
  protectedSequenceBody,
  readStoredZip,
  sampleCreations,
  sequenceBody,
  variableBody,
} from "./test-support";

describe("generateAddonPack", () => {
  it("generates a .toc, a registration Lua and a zip from non-protected creations", () => {
    const pack = generateAddonPack(sampleCreations(), { packName: "My Ret Pack" });

    // Folder + file layout: <Folder>/<Folder>.toc and .lua inside the zip.
    expect(pack.folderName).toBe("My_Ret_Pack");
    expect(pack.tocPath).toBe("My_Ret_Pack/My_Ret_Pack.toc");
    expect(pack.luaPath).toBe("My_Ret_Pack/My_Ret_Pack.lua");
    expect(pack.files.map((f) => f.path)).toEqual([pack.tocPath, pack.luaPath]);

    // .toc registers GSE as a dependency (the load-bearing bit) and targets the
    // game version's interface.
    expect(pack.tocText).toContain("## Dependencies: GSE");
    expect(pack.tocText).toContain(`## Interface: ${interfaceNumber("12.1.0")}`);
    expect(pack.tocText).toContain("My_Ret_Pack.lua");
    expect(pack.tocText).toContain("## Title: My Ret Pack");

    // Registration Lua uses GSE's public RegisterAddon contract surface
    // (GSE/API/Plugins.lua:25-59, 188-219) with a name list and a string list.
    expect(pack.luaText).toContain("GSE.RegisterAddon(");
    expect(pack.luaText).toContain("local sequenceNames = {");
    expect(pack.luaText).toContain("local sequences = {");
    expect(pack.luaText).toContain("if not GSE or not GSE.RegisterAddon then");

    // Three entries embedded, all !GSE3! (never !GSE3!+).
    expect(pack.entries).toHaveLength(3);
    for (const entry of pack.entries) {
      expect(entry.encoded.startsWith("!GSE3!")).toBe(true);
      expect(entry.encoded.startsWith("!GSE3!+")).toBe(false);
      expect(pack.luaText).toContain(entry.encoded);
    }
  });

  it("packages a zip whose expanded structure holds exactly the .toc and .lua", () => {
    const pack = generateAddonPack(sampleCreations(), { packName: "Pack" });
    const contents = readStoredZip(pack.zip);
    expect(Object.keys(contents).sort()).toEqual(["Pack/Pack.lua", "Pack/Pack.toc"]);
    expect(contents["Pack/Pack.toc"]).toBe(pack.tocText);
    expect(contents["Pack/Pack.lua"]).toBe(pack.luaText);
  });

  it("embeds strings that each decode and validate with @gse/core", () => {
    const pack = generateAddonPack(sampleCreations(), { packName: "Pack" });
    const kinds = new Set<string>();
    for (const entry of pack.entries) {
      const decoded = decode(entry.encoded);
      kinds.add(decoded.kind);
      const report = validate(decoded.value, { gameVersion: "12.1.0", source: "editor" });
      expect(report.errors).toEqual([]);
    }
    expect(kinds).toEqual(new Set(["sequence", "variable", "macro"]));
  });

  it("refuses a protected (noExport) creation from the pack", () => {
    const creations = [
      { kind: "sequence" as const, name: "Public", body: sequenceBody() },
      { kind: "sequence" as const, name: "Sealed Rotation", body: protectedSequenceBody() },
    ];
    expect(() => generateAddonPack(creations, { packName: "Pack" })).toThrow(AddonPackError);

    try {
      generateAddonPack(creations, { packName: "Pack" });
    } catch (error) {
      expect(error).toBeInstanceOf(AddonPackError);
      const refusals = (error as AddonPackError).refusals;
      expect(refusals).toHaveLength(1);
      expect(refusals[0]?.name).toBe("Sealed Rotation");
      expect(refusals[0]?.reason).toBe("protected");
    }
  });

  it("throws when there is nothing to pack", () => {
    expect(() => generateAddonPack([], { packName: "Empty" })).toThrow(/No creations/);
  });

  it("escapes a hostile creation name so the Lua stays a valid string literal", () => {
    const nasty = 'Evil"]]\n--x\\';
    const pack = generateAddonPack([{ kind: "macro", name: nasty, body: macroBody() }], {
      packName: "Pack",
    });
    // The raw name never appears unescaped; the escaped literal does.
    expect(pack.luaText).toContain(luaQuote(nasty));
    expect(pack.luaText).not.toContain(`"${nasty}"`);
  });
});

describe("partitionPackable", () => {
  it("separates protected creations from packable ones without throwing", () => {
    const { packable, refused } = partitionPackable([
      { kind: "sequence", name: "Good", body: sequenceBody() },
      { kind: "sequence", name: "Sealed", body: protectedSequenceBody() },
      { kind: "variable", name: "Var", body: variableBody() },
    ]);
    expect(packable.map((p) => p.name)).toEqual(["Good", "Var"]);
    expect(refused).toHaveLength(1);
    expect(refused[0]?.reason).toBe("protected");
  });
});

describe("sanitiseFolderName", () => {
  it("keeps ASCII word characters and folds the rest", () => {
    expect(sanitiseFolderName("My Ret Pack!")).toBe("My_Ret_Pack");
    expect(sanitiseFolderName("  ***  ")).toBe("GSE_Pack");
  });
});

describe("interfaceNumber", () => {
  it("maps a game version to the WoW .toc interface number", () => {
    expect(interfaceNumber("12.1.0")).toBe(120100);
    expect(interfaceNumber("11.1.5")).toBe(110105);
  });
});
