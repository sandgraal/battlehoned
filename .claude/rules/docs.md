---
paths:
  - "docs/**"
---

# Documentation

- `docs/DECISIONS.md` is append-only. A new decision is a new ADR (`/adr new`); changing an old one is a superseding ADR or a dated amendment under the original. **Status stays `Proposed` until the repository owner flips it to `Accepted`** — no agent or conductor does that.
- `docs/BACKLOG.md` ticket headings carry their status: `## [ ] M1-02 — Title` / `## [x] …`. Implementers never edit this file; the conductor ticks boxes in a batched `docs(backlog)` PR.
- `docs/GSE_FORMAT.md` and `docs/MACRO_CONVENTIONS.md` tag every claim **source** (GSE file:line or a real fixture) or **verify**. Promoting a claim from verify to source names the evidence and the date.
- `docs/GLOSSARY.md` is for domain terms only. If you had to learn a GSE or WoW concept to do a ticket, add it.
- `docs/DATA_SOURCES.md` has a breakage log per source; every real-world surprise (a GSE release that changes the format, a wago.tools schema change, a Blizzard API change) gets a dated entry.
- Amendments are dated (`2026-09-13`), not relative ("last week").
