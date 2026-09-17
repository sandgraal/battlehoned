# Real-world GSE macro corpus (M3-06)

Attributed, publicly shared GSE3 macros, ingested as `@gse/core` models for a
structural benchmark against the AIO wizard. This is not a mirror of anyone's
catalogue: each `.lua` file holds **one** verbatim, attributed sequence,
extracted from a larger package (ADR-0012: attribution + provenance, no
bulk-mirror; ADR-0013 posture). Blizzard assets are never committed.

## Contents

- `*.lua` — one verbatim `Sequences["…"] = { … }` RegisterAddon table each,
  prefixed with a provenance header comment. The macro text is unchanged.
- `provenance.json` — machine-readable provenance rows (author, source URL,
  source file, SpecID, spec, game version, pull date, whether the spec is
  templated in `@gse/rotations`). Read by the graders.
- `BENCHMARK.md` — the structural comparison and the improvements it drives.

## How it is ingested

`packages/rotations/src/corpus/lua-sequence.ts` parses the restricted Lua
subset these tables use (tables, strings, long strings, numbers, booleans,
`nil`, `--`/`--[[…]]` comments) and maps `MacroVersions` into a `@gse/core`
`Sequence`:

- The body (`Main` or the array-part lines) becomes a `Loop` block with the
  authored `StepFunction`; GSE ignores a version-level `StepFunction`
  (`W_VERSION_STEPFUNCTION_IGNORED`), so it goes on the Loop, as the wizard
  does and as GSE's own import does.
- `PreMacro`/`PostMacro` become macro-type Action blocks around the Loop; a
  raw-Lua `PreMacro` lands in one block verbatim.
- `KeyPress`/`KeyRelease` become the version's inert `KeyPress`/`KeyRelease`
  (GSE2 carry-over, modelled for a lossless round trip, never compiled).

Every entry then decodes, validates and round-trips through `@gse/core`, the
same gate the editor and wizard use. The parser never evaluates Lua, so a
`/run` line or an aura-reading `PreMacro` blob is carried as text, not run, and
nothing here claims a sequence reacts to combat state.

The ability **names** in a corpus macro (e.g. the Havoc entry's
`Void Metamorphosis`, `Dark Matter`, `Eradicate`) are the **author's** content,
preserved verbatim and `[known:]`-gated by them. They are **not** validated or
resolved against `@gse/wow-data` — the benchmark measures structure, not
whether a named spell exists; correctness of the names is the author's, not
ours.

## Why Lua tables and not `!GSE3!` strings

Raw shared `!GSE3!` exports are overwhelmingly `!GSE3!+` ChaCha20-DRM, which
`@gse/core` refuses and which we never produce or strip. The shareable,
attributable form is the RegisterAddon Lua table. See `BENCHMARK.md` and
`docs/DATA_SOURCES.md`.

## Adding an entry

Drop the verbatim single-sequence `.lua` (with a provenance header) here, add
its row to `provenance.json`, and the graders in
`packages/rotations/tests/corpus.test.ts` ingest and validate it. Never add
`!GSE3!+` or `noExport` content.
