---
paths:
  - "packages/gse-core/fixtures/**"
  - "packages/wow-data/fixtures/**"
---

# Fixtures

- **Real captures first.** A GSE fixture is an export string copied from the in-game GSE export window (`/gse` → Export) or a public forum post, by a named person, at a named GSE version and WoW build. Add them with `/fixture`, which validates the prefix, decodes it, scans for secrets and appends the provenance row.
- **Synthetic fixtures are labelled.** Strings produced off-client (the Python reference pipeline, GSE's own `spec/*_fixtures.lua`) are allowed for structure tests but carry `consent: synthetic` and may never be the only evidence for a wire-format claim.
- Consent is recorded per fixture (`owner` / `explicit` / `public-post` with the URL / `synthetic`). Author names inside `MetaData.Author` may be rewritten to `Fixture@Realm` before commit; nothing else may change — not one byte of the encoded body.
- Never edit a committed fixture. A new GSE release or patch means a new file with the new version in its name.
- Anything carrying `MetaData.noExport = true` or a `!GSE3!+` prefix is protected content: it is not added to the corpus.
- Tests replay fixtures. Nothing under `packages/*/tests/` reaches the network.
