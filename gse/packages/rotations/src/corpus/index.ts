/**
 * The real-world GSE macro corpus (M3-06) and its structural benchmark.
 *
 * Corpus entries are attributed, publicly shared GSE3 RegisterAddon Lua
 * sequence tables (ADR-0012). The Lua parser and the model adapter live in
 * `lua-sequence.ts`; the structural benchmark lives in `benchmark.ts`. The
 * committed fixture `.lua` files and `provenance.json` are under
 * `packages/rotations/corpus/`; tests read them from disk (nothing here
 * touches the filesystem or the network, so the module stays isomorphic).
 */
export * from "./lua-sequence";
export * from "./benchmark";

/** A provenance row for one corpus entry (`corpus/provenance.json`). */
export interface CorpusProvenance {
  file: string;
  sequenceName: string;
  specId: number;
  spec: string;
  author: string;
  sourceUrl: string;
  sourceFile: string;
  gameVersion: string;
  pullDate: string;
  templated: boolean;
}

/** The shape of `corpus/provenance.json`. */
export interface CorpusManifest {
  note: string;
  pullDate: string;
  entries: CorpusProvenance[];
}
