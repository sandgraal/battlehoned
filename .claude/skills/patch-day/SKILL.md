---
name: patch-day
description: Runbook for a World of Warcraft patch or a GSE addon release — the recurring maintenance tax. Versions game data, re-verifies the wire format against the GSE source, refreshes fixtures, re-gates the codec and compiler, and logs breakage per data source.
argument-hint: wow 12.2.0 | gse 3.3.10
---

Run the patch-day checklist for `$ARGUMENTS`. Open one ticket per failing
step rather than fixing everything in one PR.

## For a WoW patch (`wow <version>`)

1. **Version boundary.** A new `packages/wow-data/data/<version>/`
   directory is generated from the new wago.tools build; nothing under an
   older version changes (ADR-0007). The generator's commit message names
   the wago.tools build id.
2. **Spec table.** Diff `ChrSpecialization` against `specs.ts`. A new or
   renamed spec is a hand edit citing the GSE commit that adds it to
   `Statics.lua SpecIDClassList`; until GSE ships it, mark it `verify`.
3. **Rotation templates.** For every template, list spells whose unlock
   level, name or existence changed; mark affected lines `verify` and open
   a ticket per spec. Do not silently keep a removed spell.
4. **Macro syntax.** Read the patch notes and `warcraft.wiki.gg` macro
   pages for conditional or command changes (10.0 removed `[talent:]`;
   11.0 restricted `/click`). Update `docs/MACRO_CONVENTIONS.md` with a
   dated note and a validator rule if needed.
5. **Fixtures.** Ask the owner for fresh exports at the new patch (one
   sequence with every block type, one collection). Add with `/fixture`.
6. **Gate.** `make test-core`. Then a dated row in the
   `docs/DATA_SOURCES.md` breakage log.

## For a GSE release (`gse <version>`)

1. **Format authority.** Re-read `GSE/API/Serialisation.lua`,
   `Codec.lua`, `Storage.lua` (`processAction`, `CompileTemplate`,
   `contextVersionPriority`), `Statics.lua`, `Export.lua`, `Utils.lua`
   (`ImportSerialisedSequence`) at the release tag. Any change to the
   prefix, the encoding pipeline, `GSEVersion` gating, block types, step
   functions, Pause semantics or MetaData keys is a **stop-and-ask** with
   the diff attached; do not adapt silently.
2. **Version ceiling.** `MetaData.GSEVersion` emitted by the encoder stays
   the lowest version that accepts our output (documented in
   `docs/GSE_FORMAT.md`); raise it only when we use a feature the older
   version lacks, and record why.
3. **Fixtures.** Capture at least one export from the new release with
   `/fixture`; decode → encode → decode must be lossless.
4. **Compiler parity.** Re-derive the expected step lists for the wiki
   examples if `processAction` changed; the simulator tests are hand-written
   expectations, so a change there is a deliberate, cited edit.
5. **Log.** Dated row in `docs/DATA_SOURCES.md`; `/adr amend 0004` if the
   emitted format changes.
