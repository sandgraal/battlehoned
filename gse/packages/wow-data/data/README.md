# `data/` — generated, versioned game data

Empty until M3-01. This file describes the layout the generator writes and the
rules that govern it, so nothing lands here by accident first.

## Layout

```
data/
  <game_version>/          e.g. 12.1.0 — one directory per WoW patch
    classes.json           class id → { name, slug }
    specs.json             spec id → { classId, name, role }
    spells.json            spell id → { name }
    spell-levels.json      spell id → { level, classId?, specId? }
    icons.json             spell id → { iconFileId }
    BUILD.json             { gameVersion, wagoBuild, generatedAt, tables[] }
```

`<game_version>` is the patch string as WoW reports it — `12.1.0`, `12.2.0` —
not a build number. `BUILD.json` records the exact wago.tools build the data
came from, which is also named in the commit message.

## Rules

- **Generated, never hand-edited.** Everything here is written by
  `scripts/build-from-wago.ts`. A wrong value is a bug in the generator: fix
  the generator and regenerate. A hand-edit is a review failure.
- **Versioned, never overwritten.** A new patch is a new directory. Old
  directories stay forever, because a revision a player built three patches ago
  still has to resolve its spell names, icons and unlock levels
  (`AGENTS.md`: "Game data is versioned, never overwritten").
- **No network at build or test time.** The only step that reaches wago.tools
  is the explicit `pnpm --filter wow-data fetch`, which downloads CSVs into the
  gitignored `.cache/`. CI and every test read committed data only.
- **No Blizzard image assets.** Icons are stored as file ids and resolved to a
  CDN URL at render time. Committing the images is a licensing stop-and-ask.
- **Identity is not generated.** `src/specs.ts` — the GSE spec → class table —
  is hand-maintained against GSE `Statics.lua` and lives outside this
  directory.
- Tests assert known facts per version (a named spell is learned at a named
  level for a named spec; every spec has a non-empty spell list; no spell id
  carries two different names within one version). Facts marked `verify` in
  `docs/DATA_SOURCES.md` are not asserted until they are verified.

## Adding a patch

`/patch-day wow <version>` is the runbook. In short: fetch, generate into the
new directory, run the per-version fact tests, commit with the wago.tools build
in the message, and leave every earlier directory untouched.
