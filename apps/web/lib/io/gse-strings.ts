/**
 * Test-only export strings for the import/export suites (M2-04).
 *
 * Every `!GSE3!` string here is produced by the real `@gse/core` encoder from
 * the corpus fixture (a sequence) or a model built around it, so the round-trip
 * they exercise is the encoder's own, not a hand-written byte string. The
 * legacy string is the synthetic pre-3.2.28 capture the M1-04 grader decodes.
 *
 * Not imported by any page or route — only by `*.test.ts(x)` under `lib/io/`
 * and `components/workspace/`.
 */
import { encode, type GseObject } from "@gse/core";

import { fixtureBody } from "@/lib/store/test-support";

/** A real (synthetic-corpus) sequence body, decoded from the fixture. */
export function sequenceBody(): GseObject {
  return fixtureBody();
}

/** The fixture sequence encoded as a standalone `!GSE3!` sequence string. */
export function sequenceString(): string {
  return encode("sequence", sequenceBody());
}

/** A collection carrying the fixture sequence as a member, encoded to `!GSE3!`. */
export function collectionString(): string {
  const body = { Sequences: { Ret: fixtureBody() }, ElementCount: 1 } as unknown as GseObject;
  return encode("collection", body);
}

/** A standalone variable encoded to `!GSE3!`. */
export function variableString(): string {
  const body = { name: "InRange", funct: "return true" } as unknown as GseObject;
  return encode("variable", body);
}

/** A standalone macro encoded to `!GSE3!`. */
export function macroString(): string {
  const body = { name: "Startattack", text: "/startattack" } as unknown as GseObject;
  return encode("macro", body);
}

/**
 * A legacy pre-3.2.28 GSE3 export (no prefix), the synthetic `SAM_FIXTURE`
 * capture the M1-04 legacy grader decodes. Current GSE cannot read it; our
 * decoder can. `MetaData.Name` is `SAM_FIXTURE`.
 */
export const LEGACY_GSE3_STRING =
  "b4vmErLxofJxtnvqn9LrjHfvvjvrE5KmErLxt1uyJj3BZ5fvE5umErLxtf0y0L2BUnNxu5LtX4fvEnfv5bxzEnvqJrxAV5Mxt1wyJj3BEn1lZrxyYrxy0rxyJTMxtrxEWvMxt1wyJj3BErNx051uj5My1LgB0zvyYLwyIXwzZ5fvEn1qV1MyHrNxI5fDErNx051unvgDHruy0fMxu51uevMzHvhB05LtX41utbxzJLerE5KnY41uofwBL51utfutFzusyrvvsvKxtD0ufzvzYnxAV5MxonJmYCJxtfuD0H2BY51ugLgE0vNCLbKuLfgBT5fDEn1vLf2AbvNCHnNxu5fDErNx05Lx";
