# Character page fixtures (M26-12)

The character page (`/c/[id]`) reads report rows in M26-11's shape:
`{kind, schema_version, synced_at, body}`, where `kind` is the command as typed
after `battlehoned` (`char gear`, `talents char`, …) and `body` is that command's
`--json` report. M26-11's own fixtures, in `../reports/`, are the canonical
rows; this folder holds only what the page needs beyond them, under names that
cannot collide with them. `demo-characters.json` (**constructed**) lists the
demo characters and which rows each has "synced".

| id | rows |
| --- | --- |
| `sandgraal-rizzen` | `level-30/*`: every kind the page draws |
| `sandgraal-rizzen-13` | M26-11's rows as they are |
| `sandgraal-rizzen-first-sync` | `level-30/char-gear` only: the other panels say "Not synced yet" |
| `constructed-hostile-text` | `hostile/*` |
| `constructed-damaged` | `damaged/char-gear` (unreadable) and `level-30/char-simc` |
| `constructed-sourced` | `level-30/char-gear` and `sourced/char-twink` |

## `level-30/`: real CLI output (2026-12-14)

1. A sandbox install in a scratch folder, built as
   `lab/core/tests/test_l1_sweep_live.py::_copy_install` builds one:
   `macos-70888/.build.info`, `macos-70888/forever` as `_forever_`, the
   combat logs of `macos/forever/Logs`, and the Spy files of
   `macos-71037/forever/WTF/Account`. The user data and config folders were
   redirected into the scratch folder.
2. The 70888 save of `Sandgraal-Rizzen`'s `WowLab.lua` was given the time
   2026-11-12 21:00 (-0600) and kept in a snapshot (`battlehoned snap create`).
3. The later real save of the same character, `macos-71139`'s
   `Sandgraal-Rizzen/SavedVariables/WowLab.lua` (and the account's
   `WowLab.lua`), was copied over it with the time 2026-11-30 20:00 (-0600),
   so `char history` reads two real saves.
4. `battlehoned char note set` saved the note shown in Today (**constructed**
   text, written for the demo).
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
   the later save have no icon: their slots show the empty frame.
6. Commands, each with `--character Sandgraal-Rizzen --json`: `char gear`,
   `char twink`, `talents char --fetch`, `char spells`, `char simc` and
   `char history`. Each body was wrapped in a row as M26-11's fixtures are,
   with the `schema_version` of `src/generated/reports.ts` for its kind.
7. Scrubbed as the sync would send them: the account folder as `<ACCOUNT>`,
   and the one machine path, `char twink`'s `config_file`, as `<HOME>/…`.
8. **Constructed:** `char gear`'s `today.bags` (36 slots, 3 free; 20 general,
   1 free; nearly full), so the Bags line has something to draw. No capture
   holds Syndicator bags for this character.

`char-twink.json` was written again on 2026-12-23 (M31-01) by
`uv run python scripts/gen_report_fixtures.py --level-30`, which builds the
sandbox of steps 1 and 3 itself, with these differences from the list above:
the game tables are the whole recorded ones of 1.60.1.71542, so the sandbox's
`.build.info` is given that version (**constructed**; the icon and race tables
are the older recordings), and the report is wrapped and scrubbed by
`syncpacket.make_report_item`. `sourced/char-twink.json` was not rewritten: it
is still the earlier row over the 70888 subsets. Its reason for an unscored item
was reworded by hand (M31-12) to the words the app writes now.

## `hostile/` and `damaged/`: constructed

- `hostile/`: copies of `level-30` rows with
  `"a\u202eb\u0007\r\nc d"` (a right-to-left override, a bell, a carriage
  return, a line feed) put into an item name, a profile link's label, the
  note and the end of the SimulationCraft text, and a U+202E into the
  loadout. The page must show each as a visible code and refuse to copy.
- `damaged/char-gear.json`: the `level-30` gear body without `item_icons`,
  `item_links`, `saved_links` and `links`. The page must say the report
  could not be read, and still render.

## Not here

- `char pvp`: its figures come from the crew book, which is never synced
  (ADR-0036; ADR-0050 decision 6). The codex says PvP records stay local.

## `edge/`: constructed (PR review, 2026-12-14)

- `edge/char-gear.json`: the `level-30` gear body without its `today` block,
  as an older report sends it. The page must render, with Today empty.
- `edge/char-history.json`: the `level-30` history with a third save, three
  days after the second, whose only change is the Feet slot's same item
  (Spidersilk Boots) at item level 30 instead of 25, `differs: ["item level"]`,
  as `charhistory.instance_differs` words it. The Timeline and the codex must
  show it.

## `sourced/`: constructed (M26-10)

- `sourced/char-twink.json`: the `level-30` twink row as if the QuestieDB
  addon had been read (`sources_read` true, `sources_absent` null). Every
  worn and listed item says the addon does not list it, except three best
  items, given made-up places in `TwinkSource`'s shape with `source` words
  as `twink.source_words` writes them: Legs (Shadow Leggings) a drop, Feet
  (Gilded Slippers) a quest reward at level 30 and a vendor, and Off Hand
  (A Lesson in Destruction, the slot is empty) a quest hand-over with no level. Every NPC,
  quest and zone name is invented ("Constructed …"). The readiness page must
  show the quest gates and where each comes from.
- In the same row, Wrist's worn item (Tabitha's Cuffs) is made to need
  level 40, above the 39 bracket: `above_cap` true, `required_level` 40, a
  score of 30, and the slot's `verdict`, `gap` (the best's 6.6) and
  `gap_words` as `twink.build_panel` writes them for such an item. It counts
  as nothing, so the readiness page shows that slot at 0%.

## Regenerated

- 2026-12-24 (M31-09/10/14): `level-30/char-twink.json`, by
  `scripts/gen_report_fixtures.py --level-30`. `sourced/` and `edge/` were not
  rewritten.
