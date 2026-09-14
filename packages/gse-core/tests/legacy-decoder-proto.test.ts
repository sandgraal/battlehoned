/**
 * Graders for prototype-pollution keys on the legacy path — M1-04T, review
 * round 2, security finding H1 — and for the single error class (L3).
 *
 * Source of every expectation: ADR-0011 with its three amendments and
 * `docs/GSE_FORMAT.md` §9 "Legacy decode rules" and "Finding paths" (decided
 * 2026-09-14). The Ace layer returns `Map`s, so `__proto__`, `constructor` and
 * `prototype` are ordinary entries there; ADR-0011 applies when a legacy value
 * becomes the GSE model (`legacy-gse3`): `__proto__` is dropped and reported
 * as `W_PROTO_KEY_DROPPED` at its §9 path, `constructor` is kept as own data,
 * and a record named `__proto__` is `E_RESERVED_NAME` for GSE2 and GSE3 alike.
 *
 * Every H1 row runs between two full `Object.prototype` property-name snapshots
 * that must match (the M1-01T2 standard); `afterEach` removes anything a broken
 * implementation leaks, so one failure cannot mask another.
 *
 * Every input is **synthetic**: AceSerializer text typed from the grammar, as a
 * `\001` store payload in 6-bit text. AceSerializer-3.0 `88e0a173` under Lua
 * 5.4 reads the polluter text as the three plain keys graded here. The
 * `legacy-gse3` rows use a record that already carries `Versions`, so no
 * `Macros` → `Versions` rename is assumed (open question in the PR).
 *
 * Every `it.fails` names M1-04.
 */
import { afterEach, describe, expect, it } from "vitest";

import { LegacyDecodeError as LegacyDecodeErrorFromErrors } from "../src/codec/legacy/errors";
import {
  type AceTable,
  AceSerializerError,
  decodeLegacy,
  deserializeAce,
  LegacyDecodeError,
  LegacyInputSizeError,
  LegacyOutputCapError,
  UnknownCompressionMethodError,
} from "../src/codec/legacy/index";
import { LegacyDecodeError as LegacyDecodeErrorFromCore } from "../src/index";
import { ReservedNameError } from "../src/schema/findings";
import {
  aceRecord,
  gse2Pairs,
  gse3Pairs,
  hasParens,
  POLLUTER_TABLE,
  prototypeSnapshot,
  storeText,
  thrown,
} from "./helpers/legacy-inputs";

afterEach(() => {
  Reflect.deleteProperty(Object.prototype, "polluted");
});

/** Run `fn` between two `Object.prototype` snapshots, which must match; rethrow what it throws. */
function withoutPollution<T>(fn: () => T): T {
  const before = prototypeSnapshot();
  let result: T | undefined;
  let error: unknown;
  let threw = false;
  try {
    result = fn();
  } catch (caughtError) {
    error = caughtError;
    threw = true;
  }
  expect(prototypeSnapshot()).toEqual(before);
  expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
  if (threw) throw error;
  return result as T;
}

/** The polluter table as the Ace layer must return it: an ordinary `Map` with three plain entries. */
function expectPolluterMap(value: unknown): void {
  expect(value).toBeInstanceOf(Map);
  expect(Object.getPrototypeOf(value)).toBe(Map.prototype);
  const table = value as AceTable;
  expect([...table.keys()].sort()).toEqual(["__proto__", "constructor", "prototype"]);
  expect(table.get("__proto__")).toEqual(new Map([["polluted", true]]));
  expect(table.get("constructor")).toEqual(new Map([["prototype", new Map([["polluted", true]])]]));
  expect(table.get("prototype")).toBe(1);
}

const REVIEW_POLLUTER_TEXT =
  "^1^T^S__proto__^T^Spolluted^B^t^Sconstructor^T^Sprototype^T^Spolluted^B^t^t^Sprototype^N1^t^^";

const GSE2_POLLUTED = aceRecord("SAM_FIXTURE", gse2Pairs(POLLUTER_TABLE));

/** MetaData carries `__proto__` and `constructor`; the first action carries `__proto__`. */
const GSE3_POLLUTED = aceRecord(
  "SAM_FIXTURE",
  gse3Pairs(
    "^S__proto__^T^Spolluted^B^t^Sconstructor^T^Sprototype^T^Spolluted^B^t^t",
    "^S__proto__^T^Spolluted^B^t",
  ),
);

function keyPressOf(record: unknown): unknown {
  const sequence = (record as AceTable).get(2) as AceTable;
  const version = (sequence.get("MacroVersions") as AceTable).get(1) as AceTable;
  return version.get("KeyPress");
}

describe("control (already satisfied): H1 inputs", () => {
  it("the polluter table is the review's input and every store text avoids ( and )", () => {
    expect(`^1${POLLUTER_TABLE}^^`).toBe(REVIEW_POLLUTER_TEXT);
    for (const ace of [
      GSE2_POLLUTED,
      GSE3_POLLUTED,
      aceRecord("__proto__", gse2Pairs()),
      aceRecord("__proto__", gse3Pairs()),
      aceRecord("SAM_FIXTURE", gse3Pairs("^N1^Sx^S1^Sy")),
      aceRecord("SAM_FIXTURE", gse3Pairs("^B^N1")),
    ]) {
      expect(hasParens(storeText(ace))).toBe(false);
    }
  });
});

describe("H1: the Ace layer keeps __proto__, constructor and prototype as ordinary Map entries", () => {
  it.fails("deserializeAce returns one Map with the three keys and no pollution (M1-04)", () => {
    const values = withoutPollution(() => deserializeAce(REVIEW_POLLUTER_TEXT));
    expect(values).toHaveLength(1);
    expectPolluterMap(values[0]);
  });

  it.fails(
    "deserializeAce keeps the same Map inside a GSE2 record's MacroVersions.1.KeyPress (M1-04)",
    () => {
      const [record] = withoutPollution(() => deserializeAce(GSE2_POLLUTED));
      expectPolluterMap(keyPressOf(record));
    },
  );

  it.fails(
    "decodeLegacy leaves a legacy-gse2 value unpromoted, KeyPress still that Map (M1-04)",
    () => {
      const result = withoutPollution(() => decodeLegacy(storeText(GSE2_POLLUTED)));
      expect(result.format).toBe("legacy-gse2");
      expectPolluterMap(keyPressOf(result.value));
    },
  );
});

describe("H1: legacy-gse3 becomes the plain-object model with ADR-0011 applied", () => {
  it.fails(
    "MetaData.__proto__ and Versions.1.Actions.0.__proto__ are dropped with W_PROTO_KEY_DROPPED; constructor is kept as own data (M1-04)",
    () => {
      const result = withoutPollution(() => decodeLegacy(storeText(GSE3_POLLUTED)));
      expect(result.format).toBe("legacy-gse3");

      const model = result.value as Record<string, unknown>;
      expect(model).not.toBeInstanceOf(Map);
      expect(Object.getPrototypeOf(model)).toBe(Object.prototype);

      const metaData = model["MetaData"] as Record<string, unknown>;
      expect(Object.getPrototypeOf(metaData)).toBe(Object.prototype);
      expect(Object.hasOwn(metaData, "__proto__")).toBe(false);
      expect(metaData["Name"]).toBe("SAM_FIXTURE");
      const constructorValue: unknown = Object.getOwnPropertyDescriptor(
        metaData,
        "constructor",
      )?.value;
      expect(constructorValue).toEqual({ prototype: { polluted: true } });
      expect(Object.getPrototypeOf(constructorValue)).toBe(Object.prototype);
      expect(Object.hasOwn(constructorValue as object, "prototype")).toBe(true);

      const version = (model["Versions"] as Record<string, unknown>)["1"] as Record<
        string,
        unknown
      >;
      const actions = version["Actions"];
      expect(Array.isArray(actions)).toBe(true);
      const action = (actions as Record<string, unknown>[])[0] as Record<string, unknown>;
      expect(Object.getPrototypeOf(action)).toBe(Object.prototype);
      expect(Object.hasOwn(action, "__proto__")).toBe(false);
      expect(action["macro"]).toBe("/startattack");

      const dropped = result.findings.filter((finding) => finding.ruleId === "W_PROTO_KEY_DROPPED");
      expect(dropped.map((finding) => finding.path).sort()).toEqual([
        "MetaData.__proto__",
        "Versions.1.Actions.0.__proto__",
      ]);
      for (const finding of dropped) {
        expect(finding.severity).toBe("warning");
        expect(finding).not.toHaveProperty("blockPath");
      }
    },
  );

  it.fails.each<[string, string]>([
    ["legacy-gse3", gse3Pairs()],
    ["legacy-gse2", gse2Pairs()],
  ])(
    "a %s record named __proto__ is refused by decodeLegacy with ReservedNameError (E_RESERVED_NAME) (M1-04)",
    (_format, pairs) => {
      const error = withoutPollution(() =>
        thrown(() => decodeLegacy(storeText(aceRecord("__proto__", pairs)))),
      );
      expect(error).toBeInstanceOf(ReservedNameError);
      expect(error).toMatchObject({ ruleId: "E_RESERVED_NAME" });
    },
  );

  it.fails.each<[string, string]>([
    ["both ^N1 and ^S1 as keys", "^N1^Sx^S1^Sy"],
    ["a boolean key", "^B^N1"],
  ])(
    "a legacy-gse3 MetaData holding %s is a typed LegacyDecodeError when converted (M1-04)",
    (_label, metaDataPairs) => {
      const ace = aceRecord("SAM_FIXTURE", gse3Pairs(metaDataPairs));
      // The Ace layer accepts the text: distinct Lua keys, no duplicate.
      expect(withoutPollution(() => deserializeAce(ace))).toHaveLength(1);
      const error = withoutPollution(() => thrown(() => decodeLegacy(storeText(ace))));
      expect(error).toBeInstanceOf(LegacyDecodeError);
      expect((error as Error).message.length).toBeLessThan(200);
    },
  );
});

describe("L3: exactly one LegacyDecodeError", () => {
  it("control (already satisfied): src/index, codec/legacy/index and codec/legacy/errors export the same class, and every legacy error extends it", () => {
    expect(LegacyDecodeErrorFromCore).toBe(LegacyDecodeError);
    expect(LegacyDecodeErrorFromErrors).toBe(LegacyDecodeError);
    for (const subclass of [
      AceSerializerError,
      LegacyInputSizeError,
      LegacyOutputCapError,
      UnknownCompressionMethodError,
    ]) {
      expect(Object.getPrototypeOf(subclass)).toBe(LegacyDecodeError);
    }
    const error = new LegacyDecodeError("x");
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("LegacyDecodeError");
  });
});
