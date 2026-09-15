---
paths:
  - "packages/gse-core/**"
---

# gse-core — the load-bearing package

You are editing the code everything else depends on. It is pure TypeScript: no React, no DOM, no Node-only APIs outside `codec/` adapters, no network. Extra rules apply.

- **Format authority is the GSE source**, not memory and not a forum post. `docs/GSE_FORMAT.md` cites `GSE/API/Serialisation.lua`, `Storage.lua`, `Statics.lua`, `Export.lua`, `Utils.lua` by line. If the code and the doc disagree with the source, the source wins and the doc gets a dated correction.
- **Integer keys stay integers.** `Versions[1]`, Loop/If children `[1]`, `[2]` are CBOR unsigned-integer map keys. `Actions` is a CBOR array. A Loop block is a map mixing integer children with string config. A test that round-trips a real fixture byte-for-byte (decode → encode → decode, structural equality) guards this; do not weaken it.
- **Lossless.** `decode()` preserves every unrecognised key verbatim and re-emits it; `MetaData` fields we do not model are carried, not dropped. Unknown `!GSE…` prefixes throw a typed error naming the prefix; they never guess.
- **Emit only `!GSE3!`.** No `!GSE3!+` (DRM envelope), no legacy encoder, no `Checksum`, `GSEVersion` numeric and `> 3200`, `Dependencies` populated and sorted.
- **`Type` vs `type`.** Block type is `Type`; secure-button type is `type`. The schema keeps both spellings distinct and never normalises case.
- **Compiler simulator mirrors `Storage.lua` `processAction`.** Priority step count `n(n+1)/2`, ReversePriority likewise, Pause → `ceil(MS / clickRate)` blank clicks (emit `Clicks`, see the upstream `MS` bug in `docs/GSE_FORMAT.md`), Repeat injection every `Interval + 1` compiled steps into children not parents, implicit outer `Loop{Repeat=1}`. Limits: 255 characters per block, 255 compiled steps.
- **Validator rules carry ids** from `docs/MACRO_CONVENTIONS.md` (`E_…` errors, `W_…` warnings). A rule without a doc entry is not merged.
- **Real fixtures only.** Every codec test runs against files under `packages/gse-core/fixtures/` with a provenance row (`/fixture`). The reference strings produced off-client (Python pipeline, GSE `spec/` fixtures) are labelled `synthetic` in the index and may not be the only evidence for a codec claim.
- **Gate.** `make test-core` green before you push. Graders for this package are written by `test-writer`, not by the session implementing it; never edit a grader, report it if it looks wrong.
