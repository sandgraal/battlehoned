# GSE fixture corpus

Every wire-format claim this package makes is proven against a string that
came out of the game. This directory is that corpus, and this file is its
index.

The corpus holds **real-derived** captures: the block sub-trees, macros and
Checksums come byte-for-byte from the owner's real GSE 3.3.33 exports
(2026-09-16, addon build `g942d137`, WoW build `12.1.0.69814`), re-wrapped
standalone **off-client**, so each is labelled `consent: synthetic` and
corroborated against the real capture it was cut from (see `captured_by`). A
synthetic row is structure evidence, never sole proof of a wire-format claim.

The **committed** `allblocks` bytes are that off-client re-wrap, not the raw
client export string: when §8 says `FixtureAllBlocks` "round-tripped through the
client", that refers to the owner's uncommitted raw capture (the evidence),
landing in the corpus verbatim via M1-12 once the codec can decode a real
collection envelope. What is committed here is the re-wrap of its bytes.

The **raw** owner collection strings (a GSE-Companion export and an
all-selected bundle) and the third-party Elfyau collection are **not** committed
yet: `@gse/core` cannot decode a real GSE 3.3.33 collection envelope, because the
client emits empty member groups (`Variables`, `Macros`) as empty CBOR arrays
(major 4), not maps — `normaliseCollection` rejects them (M0-04 finding, see
`docs/GSE_FORMAT.md` §8 and `docs/DATA_SOURCES.md`). Committing a string the
codec cannot decode would break the round-trip grader, so those raw captures
wait on the codec fix; the sequence/macro sub-objects they carry are landed
here re-wrapped instead.

## Index

| file | kind | spec | gse_version | wow_version | captured_by | consent | edge_cases |
| ---- | ---- | ---- | ----------- | ----------- | ----------- | ------- | ---------- |
| `sequence_62_3307_12.1.0_synthetic.gse3` | sequence | 62 | 3307 | 12.1.0 | docs/GSE_FORMAT.md §1.4 (Python reference pipeline, off-client) | synthetic | loop, if, pause-clicks, priority, variable-ref, dependencies |
| `sequence_1467_3333_12.1.0_allblocks_synthetic.gse3` | sequence | 1467 | 3333 | 12.1.0 | owner GSE 3.3.33 (g942d137) all-selected bundle, WoW build 12.1.0.69814, 2026-09-16; FixtureAllBlocks sub-object re-wrapped standalone off-client (the committed bytes are the off-client re-wrap, not the raw client string — that lands via M1-12); author "GSE-Architect fixtures" (no PII); carries real game Checksum v1:197a1f40 | synthetic | action, repeat, pause-ms, pause-clicks, loop-sequential, loop-priority, loop-reverse-priority, loop-random, if, embed, inert-keypress, checksum-preserved, versions-array |
| `sequence_1467_3333_12.1.0_companion_synthetic.gse3` | sequence | 1467 | 3333 | 12.1.0 | owner GSE 3.3.33 (g942d137) GSE-Companion export, WoW build 12.1.0.69814, 2026-09-16; re-wrapped standalone off-client; MetaData.Author scrubbed to Fixture@Realm and the now-stale game Checksum dropped (Author edit changes the signed bytes) | synthetic | action, single-version-array |
| `macro_global_3333_12.1.0_interrupt_synthetic.gse3` | macro | global | 3333 | 12.1.0 | owner GSE 3.3.33 (g942d137) bundle, WoW build 12.1.0.69814, 2026-09-16; Interrupt macro member re-wrapped standalone off-client (no PII: generic @mouseover/@focus targets, no Author field) | synthetic | objecttype-macro |
| `variable_global_3333_12.1.0_fixtureflag_synthetic.gse3` | variable | global | 3333 | 12.1.0 | funct authored off-client; corroborated by the real FixtureAllBlocks If ref =GSE.V.FixtureFlag() and its Dependencies.Variables (owner 3.3.33 bundle, WoW build 12.1.0.69814, 2026-09-16) | synthetic | objecttype-variable, funct |
| `collection_global_3333_12.1.0_empty-group-array.gse3` | collection | global | 3333 | 12.1.0 | owner capture (author now `Fixture@Realm`), GSE 3.3.33 build g942d137, WoW 12.1.0.69814, 2026-09-16; author anonymised off-client, which re-encoded the string and dropped the game Checksum | owner | empty-group-array, author-rewritten |

## How a fixture gets here

Only through `/fixture <file> --kind …`. It validates the prefix, decodes the
string, scans it for secrets, and appends the row above. A fixture added by
hand is a review failure.

## Provenance rules

Taken from `.claude/rules/fixtures.md`; that file wins if these drift.

- **Real captures first.** A fixture is an export string copied from the
  in-game GSE export window (`/gse` → Export) or from a public forum post, by
  a named person, at a named GSE version and WoW build.
- **Synthetic fixtures are labelled.** Strings produced off-client — the Python
  reference pipeline, GSE's own `spec/*_fixtures.lua` — are allowed for
  structure tests but carry `consent: synthetic` and **may never be the only
  evidence for a wire-format claim**.
- **Consent is recorded per fixture**, in the `consent` column:
  - `owner` — captured by this repository's owner from their own character.
  - `explicit` — a named third party gave permission; the grant is in the PR.
  - `public-post` — from a public post; the `captured_by` cell carries the URL.
  - `synthetic` — generated off-client. Never sole evidence.
- **Author names may be rewritten.** `MetaData.Author` may become
  `Fixture@Realm` before commit (the original is kept locally under the
  gitignored `fixtures/.originals/`). Nothing else may change — not one byte of
  the encoded body.
- **Never edit a committed fixture.** A new GSE release or WoW patch means a
  new file with the new version in its name, not an edit to an old one.
- **Protected content is refused.** Anything carrying `MetaData.noExport = true`
  or a `!GSE3!+` prefix does not enter the corpus, is not decoded, and is not
  re-exported.
- **Tests replay fixtures.** Nothing under `packages/*/tests/` reaches the
  network.

## File naming

```
<kind>_<specid-or-global>_<gse>_<wow>[_<edge>].gse3
<kind>_<specid-or-global>_<gse>_<wow>[_<edge>].legacy
```

`kind` is `sequence`, `collection`, `variable` or `macro`. `.legacy` marks a
pre-3.2.28 string, which we decode but never emit. One string per file, no
trailing newline beyond the one the capture carried.

`edge_cases` in the index is a comma-separated list of what makes this fixture
worth keeping — `sparse-versions`, `nested-loop`, `if-both-branches`,
`unknown-metadata-key`, `pause-gcd`, `embed`, `utf8-name`, and so on.
