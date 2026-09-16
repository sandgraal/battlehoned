/**
 * Test-only helpers for the addon-pack suite (M7-03). Not imported by any page
 * or route — only by `*.test.ts` under `lib/addon-pack/`.
 *
 * Bodies come from the real `@gse/core` corpus fixture (a sequence) and small
 * variable/macro models built the same way `lib/io/gse-strings.ts` does, so the
 * pack operates on the shape the codec produces (AGENTS.md: real fixtures).
 */
import type { GseObject } from "@gse/core";

import { fixtureBody } from "@/lib/store/test-support";

import type { PackCreation } from "./pack";

const utf8Decoder = new TextDecoder();

/** The decoded corpus sequence body. */
export function sequenceBody(): GseObject {
  return fixtureBody();
}

/** A standalone variable body. */
export function variableBody(name = "InRange"): GseObject {
  return { name, funct: "return true" } as unknown as GseObject;
}

/** A standalone macro body. */
export function macroBody(name = "Startattack"): GseObject {
  return { name, text: "/startattack" } as unknown as GseObject;
}

/**
 * A protected sequence body: a Lua-truthy `noExport` on its MetaData marks it
 * as protected content the encoder must refuse (AGENTS.md stop-and-ask).
 */
export function protectedSequenceBody(): GseObject {
  const body = structuredClone(fixtureBody()) as Record<string, unknown>;
  const meta = (body["MetaData"] as Record<string, unknown> | undefined) ?? {};
  body["MetaData"] = { ...meta, noExport: true };
  return body as GseObject;
}

/** A default set of non-protected creations of all three simple kinds. */
export function sampleCreations(): PackCreation[] {
  return [
    { kind: "sequence", name: "Ret Rotation", body: sequenceBody() },
    { kind: "variable", name: "InRange", body: variableBody() },
    { kind: "macro", name: "Startattack", body: macroBody() },
  ];
}

/**
 * Expand a **store-method** (uncompressed) ZIP into `{ path: text }`. Reads the
 * local file headers in order; enough to prove the packaged structure without a
 * zip dependency. Not a general ZIP reader — it assumes method 0.
 */
export function readStoredZip(zip: Uint8Array): Record<string, string> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const out: Record<string, string> = {};
  let at = 0;
  while (at + 4 <= zip.length && view.getUint32(at, true) === 0x04034b50) {
    const method = view.getUint16(at + 8, true);
    if (method !== 0) throw new Error(`readStoredZip: entry uses method ${method}, not store`);
    const compSize = view.getUint32(at + 18, true);
    const nameLen = view.getUint16(at + 26, true);
    const extraLen = view.getUint16(at + 28, true);
    const nameStart = at + 30;
    const dataStart = nameStart + nameLen + extraLen;
    const name = utf8Decoder.decode(zip.subarray(nameStart, nameStart + nameLen));
    const data = zip.subarray(dataStart, dataStart + compSize);
    out[name] = utf8Decoder.decode(data);
    at = dataStart + compSize;
  }
  return out;
}
