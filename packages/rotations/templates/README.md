# `templates/` — one JSON per spec

`templates/<specId>.json`, validated by `src/schema.ts`. The shape is specified
in `docs/IMPLEMENTATION_PLAN.md` §7.

Today the directory holds one file, `70.json`, and it is a **placeholder**
(`"status": "placeholder"`, every line `"provenance": "verify"`). It exists so
the schema, the loader and their tests have something real to parse. M3-03
replaces it.

## Rules

- **Spell ids, never spell names.** Names break across locales and talent
  renames; the GSE editor itself stores ids.
- **No `/castsequence`.** It stalls forever on an unlearned spell, which is the
  case a levelling bundle exists to survive. Plain `/cast` is skipped instead.
  The schema refuses the line.
- **Provenance on every line.** `author` (hand-written, reasoned),
  `gse-sample` (from a GSE sample macro), `simc-apl` (from a SimulationCraft
  action priority list, with the file and sha in `sources`), or `verify`
  (drafted, not yet checked). A `verify` line is shown to the player as
  unverified.
- **No combat-state claims.** A `gate` is a modifier key the player holds. A
  cooldown `toggle` is a wizard choice. Nothing in a template fires "when
  ready": GSE cannot read cooldowns, resources, buffs, health or enemy count.
- **`minLevel` is optional.** When absent the generator resolves it from
  `@gse/wow-data` at the chosen game version, and records every dropped line in
  the bundle's report so the UI can say "unlocks at 34".
- **Interrupts and hard cooldowns belong in `excluded`,** with a `why` the
  player can read.

## Adding a spec

Author the JSON, set `status` to `draft`, name every source, then run
`pnpm --filter @gse/rotations test`. The suite parses every file in this
directory, so a malformed template fails the build rather than the wizard.
