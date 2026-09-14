---
name: fixture
description: Add a real GSE export string (sequence, collection, variable, macro, or a legacy pre-3.2.28 string) to the gse-core fixture corpus with provenance, consent, a secrets scan, and an index row — labels off-client strings as synthetic and rejects protected content. Use for every fixture under packages/gse-core/fixtures/.
argument-hint: <path-to-export.txt> --kind sequence|collection|variable|macro|legacy --gse 3.3.07 --wow 12.1.0 --by "owner" --consent owner|explicit|public-post|synthetic [--spec 70] [--rewrite-author]
---

Add the export at the path in `$ARGUMENTS` to `packages/gse-core/fixtures/`.

1. **Validate it is an export.** For `--kind` other than `legacy`, the
   string starts with exactly `!GSE3!` followed by standard Base64 (`=`
   padding allowed). A `!GSE3!+` prefix is protected content: **refuse**;
   it is never added. For `legacy`, the string is a bare blob of the 6-bit
   alphabet `a-zA-Z0-9()` with no prefix. Anything else is not a fixture.
2. **Decode it** with the package decoder (`pnpm --filter gse-core exec tsx
   scripts/inspect.ts <file>`) or, before M1-03 lands, with the Python
   reference in `docs/GSE_FORMAT.md` §2.3. Confirm the decoded kind matches
   `--kind` (array `[name, table]` = sequence; `.type == "COLLECTION"`;
   `.objectType == "VARIABLE" | "MACRO"`). Record `MetaData.GSEVersion`,
   `SpecID`, the block types present, and the step functions used.
   Anything carrying `MetaData.noExport = true`: refuse.
3. **Consent.** Require `--consent` to be `owner`, `explicit`, `public-post`
   (then `--by` must include the public link), or `synthetic` (strings you
   produced off-client — allowed for structure tests, never the sole
   evidence for a wire-format claim).
4. **Author rewrite (optional).** With `--rewrite-author`, decode, replace
   `MetaData.Author` / `Author` with `Fixture@Realm`, re-encode with the
   package encoder, and store **both** the original (gitignored, local
   only) and the rewritten string. Note `author-rewritten` in `edge_cases`.
   Without the flag, the bytes are stored unchanged.
5. **Secrets.** `gitleaks dir <file> --config .gitleaks.toml --no-banner`.
   Any finding is a hard stop.
6. **Name and place.** `<kind>_<specid-or-global>_<gse-version>_<wow-version>[_<edge>].gse3` (or
   `.legacy`), one string per file, no trailing newline (`.gitattributes`
   disables line-ending conversion for `*.gse3` and `*.legacy`).
7. **Edge cases.** Record which apply: `loop`, `if`, `embed`, `pause-ms`,
   `pause-clicks`, `pause-gcd`, `repeat`, `priority`, `reverse-priority`,
   `random`, `sparse-versions`, `context-routing`, `dependencies`,
   `spell-type-block`, `item-type-block`, `macro-name-ref`, `variable-ref`,
   `unknown-metadata-key`, `checksum-v1`, `checksum-v2`, `notes-markdown`,
   `classic`, `over-2000-chars`, `author-rewritten`.
8. **Index row.** Append to the table in `packages/gse-core/fixtures/README.md`:
   `| file | kind | spec | gse_version | wow_version | captured_by | consent | edge_cases |`.
9. **What it teaches.** If the fixture confirms or refutes a **verify** item
   in `docs/GSE_FORMAT.md`, update that line with the fixture name and date.
10. `make test-core` must pass (the index test enforces steps 6–8).
