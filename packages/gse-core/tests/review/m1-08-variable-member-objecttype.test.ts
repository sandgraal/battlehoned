// Probe from review of m1/08-collection-codec (PR #66); reproduces the encoder
// stamping `objectType = "VARIABLE"` on a Collection Variable member that was
// decoded WITHOUT one. GSE's own export sets only `name` on a Variable member
// (`GSE_GUI/Export.lua:418`; `Utils.lua:543` nils objectType before storage),
// so a real capture's Variable members carry no `objectType`; decode → encode
// must re-emit them without it (AGENTS.md "Unknown fields are preserved" /
// byte-level round-trip). The index-driven M0-04 grader compares
// `withoutExportManaged(second) == withoutExportManaged(first)`, which does
// not strip `objectType`, so the first real collection capture will fail it.
// Positive controls: a member that decoded WITH objectType keeps it, and a
// Macro member carries the objectType GSE itself stamps (Export.lua:577).
import { describe, expect, it } from "vitest";

import { decode, encode, type Collection } from "../../src";
import { asMap, cborOfExport, keyText, mapGet, writeCbor } from "../helpers/cbor-walk";
import { cborOf, exportOfCbor } from "../helpers/gse3-inputs";

const collectionExport = (payload: unknown): string =>
  exportOfCbor(writeCbor(cborOf({ type: "COLLECTION", payload })));

const memberKeys = (encoded: string, group: string, name: string): string[] => {
  const payload = mapGet(cborOfExport(encoded), "payload");
  const member = mapGet(mapGet(payload, group), name, `payload.${group}.${name}`);
  return asMap(member, `${group}.${name}`).map(([k]) => keyText(k) ?? "");
};

/** The M0-04 grader's comparison: encoder-owned fields outside equality. */
function withoutExportManaged(value: unknown): unknown {
  const copy = structuredClone(value);
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (node && typeof node === "object") {
      const record = node as Record<string, unknown>;
      const meta = record["MetaData"];
      if (meta && typeof meta === "object") {
        for (const key of ["Checksum", "Dependencies", "GSEVersion"]) {
          delete (meta as Record<string, unknown>)[key];
        }
      }
      if (typeof record["funct"] === "string") delete record["Dependencies"];
      Object.values(record).forEach(visit);
    }
  };
  visit(copy);
  return copy;
}

describe("review probe — Variable member without objectType survives decode → encode", () => {
  // Synthetic, hand-built as GSE's export window shapes it: name = key, no objectType.
  const asExported = collectionExport({
    Variables: { Burst: { funct: "function() return true end", comments: "", name: "Burst" } },
    ElementCount: 1,
  });

  it("re-encodes a Variable member that decoded without objectType without objectType", () => {
    const first = decode(asExported);
    expect(first.kind).toBe("collection");
    expect((first.value as Collection).Variables?.["Burst"]).not.toHaveProperty("objectType");

    const reencoded = encode("collection", first.value);
    expect(memberKeys(reencoded, "Variables", "Burst")).not.toContain("objectType");
  });

  it("decode → encode → decode is structurally equal, as the M0-04 grader will assert", () => {
    const first = decode(asExported);
    const second = decode(encode("collection", first.value));
    expect(withoutExportManaged(second.value)).toEqual(withoutExportManaged(first.value));
  });

  it("control: a Variable member that decoded with objectType keeps it", () => {
    const first = decode(
      collectionExport({
        Variables: {
          Burst: {
            funct: "function() return true end",
            comments: "",
            name: "Burst",
            objectType: "VARIABLE",
          },
        },
        ElementCount: 1,
      }),
    );
    const reencoded = encode("collection", first.value);
    expect(memberKeys(reencoded, "Variables", "Burst")).toContain("objectType");
    const second = decode(reencoded);
    expect(withoutExportManaged(second.value)).toEqual(withoutExportManaged(first.value));
  });

  it("control: a Macro member as GSE exports it (objectType = MACRO, name = key) round-trips equal", () => {
    const first = decode(
      collectionExport({
        Macros: {
          Opener: { text: "/cast 133", icon: 134400, name: "Opener", objectType: "MACRO" },
        },
        ElementCount: 1,
      }),
    );
    const second = decode(encode("collection", first.value));
    expect(withoutExportManaged(second.value)).toEqual(withoutExportManaged(first.value));
  });
});
