# Report fixtures (M26-12)

The `--json` reports the character page (`/c/[id]`) draws, one file per report
kind, named as M26-11 names them (the command's words joined by `-`). Until
M26-11 lands its own fixtures and generated types, these are the page's demo
data and the Vitest and Playwright suites' input.

They are **real CLI output**, not hand-written: `wowlab` run on a copy of the
repository's captured install, never on a real one. Nothing here came from the
owner's machine beyond what the captures under `lab/core/tests/fixtures/`
already hold (their provenance rows are in that folder's README).

## How they were made (2026-12-14)

1. A sandbox install in a scratch folder, built as
   `lab/core/tests/test_l1_sweep_live.py::_copy_install` builds one:
   `macos-70888/.build.info`, `macos-70888/forever` as `_forever_`, the
   combat logs of `macos/forever/Logs`, and the Spy files of
   `macos-71037/forever/WTF/Account`. The user data and config folders were
   redirected into the scratch folder.
2. The 70888 save of `Sandgraal-Rizzen`'s `WowLab.lua` was given the time
   2026-11-12 21:00 (-0600) and kept in a snapshot (`wowlab snap create`).
3. The later real save of the same character, `macos-71139`'s
   `Sandgraal-Rizzen/SavedVariables/WowLab.lua` (and the account's
   `WowLab.lua`), was copied over it with the time 2026-11-30 20:00 (-0600),
   so `char history` reads two real saves.
4. `wowlab char note set` saved the note shown in Today (**constructed** text,
   written for the demo).
5. The game tables were served from the recorded wago.tools tables under
   `lab/core/tests/fixtures/wago/` through a stand-in source, as
   `lab/core/tests/test_cli_char_twink.py` serves them; nothing went online.
   Where no recording of build 1.60.1.70888 exists, an earlier one was
   served under 70888's key (**constructed**, as the L1 sweep plants them):
   `ChrRaces`, `ChrClasses`, `ChrSpecialization`, `SkillLine`, `SpellName`,
   and the talent tables `TraitTree`, `TraitEdge`, `TraitCond`,
   `TraitCurrency`, `TraitDefinition`, `TraitNodeXTraitNodeEntry` and
   `TraitTreeXTraitCurrency` from 1.60.1.70058, and `SpellMisc` from
   1.60.1.71037. The recorded item tables are subsets, so most items worn in
   the later save have no icon: their slots show the empty frame, as the page
   does for any item without one.
6. Commands, each with `--character Sandgraal-Rizzen --json`: `char gear`,
   `char twink`, `talents char --fetch` (saved as `talents-char.json`),
   `char spells`, `char simc` and `char history`.
7. The one machine path in the output, `char twink`'s `config_file`, had the
   scratch home folder replaced by `<HOME>`, as the sync redaction would.

`demo-characters.json` is **constructed**: the demo character ids and when
each report was "synced". `sandgraal-rizzen` has every kind;
`sandgraal-rizzen-first-sync` has only `char-gear`, so its other panels show
"Not synced yet".

## Not here

- `char pvp`: its figures come from the crew book, which is never synced
  (ADR-0036; ADR-0050 decision 6). The codex says PvP records stay local.
- `char twink` is not in M26-11's allowlist as the ticket lists it; the twink
  gaps panel needs it added there.
