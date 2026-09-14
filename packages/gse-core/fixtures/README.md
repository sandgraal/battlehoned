# GSE fixture corpus

Every wire-format claim this package makes is proven against a string that
came out of the game. This directory is that corpus, and this file is its
index.

The corpus holds only synthetic strings until the owner's real captures land
(M0-04). A synthetic row is structure evidence, never sole proof of a
wire-format claim.

## Index

| file | kind | spec | gse_version | wow_version | captured_by | consent | edge_cases |
| ---- | ---- | ---- | ----------- | ----------- | ----------- | ------- | ---------- |
| `sequence_62_3307_12.1.0_synthetic.gse3` | sequence | 62 | 3307 | 12.1.0 | docs/GSE_FORMAT.md §1.4 (Python reference pipeline, off-client) | synthetic | loop, if, pause-clicks, priority, variable-ref, dependencies |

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
