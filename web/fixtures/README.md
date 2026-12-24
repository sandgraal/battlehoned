# Demo fixtures (constructed)

`matches.json` is **constructed demo data**, written by hand for M26-04. It is
not a capture: no line of it came from a combat log, a scoreboard or a real
player. Every character name and the realm "Demo Realm" are invented.

The site renders from it when `NEXT_PUBLIC_SUPABASE_URL` and
`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` are unset, and every page says so in a
banner. The Vitest and Playwright suites use it too.

Its shape is the interim match summary in `src/lib/types.ts`, which M26-05
replaces with the types generated from the Pydantic packet
(`src/generated/sync.ts`). `tests/unit/fixtures.test.ts` checks every entry
against the shape, so a drift fails there first.

What the entries cover:

- one **provisional** recap (`demo-wsg-0007`), the newest, which `/me` lists
  but leaves out of win rates and records;
- two brackets (`10-19` on one character, `20-29` on another) and two maps;
- wins and losses, deaths with a killer, and opponents met more than once,
  so the opponent record on `/me` has running totals.

## `plans/` (M26-16)

The plans **Apply on my PC** queues, as `src/lib/plans.ts` builds them from
the constructed keybinds fixtures and the demo addons reports (and one
made-up profile name). They are output, not captures:
`tests/unit/plans.test.tsx` holds each file to the builders
(`WEB_WRITE_PLANS=1` rewrites them), `lab/core/tests/test_syncplan.py`
proves `battlehoned sync apply` takes each one, and
`tests/web/test_plans_migration.py` that the database's `_valid_plan` does.

# Report fixtures (derived)

`reports/*.json` are not constructed: `scripts/gen_report_fixtures.py` writes
them by running battlehoned's own read commands against the captured install
`lab/core/tests/fixtures/macos-70888/`. Their provenance row is below rather
than in `lab/core/tests/fixtures/README.md`, whose index lists only files
under that directory (`test_lab_fixture_index.py`).

| file | kind | flavor | client_version | platform | captured_by | consent | scrub | edge_cases |
|---|---|---|---|---|---|---|---|---|
| `reports/*.json` (41 files, one per kind of `syncpacket.REPORT_KINDS`; `sv list --orphans` is `sv-list--orphans.json`) | report-item (battlehoned's own `--json` output, wrapped as a `syncpacket.ReportItem`) | _forever_ | 1.60.1.70888 | macos | implementer M26-11 | owner | by `syncpacket.make_report_item`: ADR-0032's redactor (`advice.redactor`: the account folder as `<ACCOUNT>`, the home as `<HOME>`), then `syncpacket.PathSanitizer` (ADR-0050 decision 6: install-relative inside the install, `<install>` for its root, `<path>` for the user data and config directories, the home, this checkout and any other absolute path) | Derived, not a capture: `uv run python scripts/gen_report_fixtures.py` on 2026-12-14 ran each allowlisted command with `--json --root` against a copy of `macos-70888/` (with `macos/forever/Logs/` as its combat log) in a temporary home, with the user data directory and a dead proxy there, after one `snap create`, with the recorded wago.tools tables of 1.60.1.70888 (`wago/*.1.60.1.70888*.csv`, the eight of `twink.TABLES` and the item icon tables) planted in its cache so `char twink` downloads nothing, for `--character Sandgraal-Rizzen`, then wrapped each report with `syncpacket.make_report_item` (`synced_at` 2026-12-14T12:00:00Z). Constructed additions: `addons errors` and `addons usage` ran on a second install, `macos-71139`'s `.build.info` and `Sandgraal-Rizzen`'s schema-5 `WowLab.lua` with M25-23's constructed `errors` and `resources` sections spliced in by `test_labaddon_errors_resources.py`'s own `spliced` (no capture holds them yet); and an `Interface/AddOns/Questie` folder whose TOC (version 12.15.0) names `https://github.com/Questie/Questie`, as `test_cli_addons_updates.py` adds one, so it is also in the `addons list`, `check` and `scan` reports; `addons updates --all` ran in a child whose https handler replayed `github/Questie--Questie.2026-12-01.json` (404 for any other address) and whose sockets refused. Checked for the account pseudonym, the temporary and checkout paths, absolute paths, email, BattleTag and GUID shapes (none left). For the web parity pages (M26-12 to M26-15); `tests/web/test_report_fixtures.py`, `tests/scripts/test_gen_sync_schema.py` and `lab/core/tests/test_syncpacket_reports.py` read them. **M27-03 added twelve files** (`--only`, 2026-12-14; the others are unchanged). More constructed additions for them: a copy of the captured character's folder as `1/Constructedkept-Rizzen`, in the snapshot and then removed, for `char kept` (and named as opted in, since only opted-in characters are sent); one saved talent plan and one saved look written by their stores; two `battlehoned mcp` call-log lines; and one `profile save constructed --preset ui`. `log practice` (`--character`) and `live recap` (`--character-only`) ran on the second install, with `macos/forever/Logs/` copied into it: that record holds the game id the log gives its player. File times and snapshot ids differ on each run; regenerate when a report model changes. `char-twink.json` was written again on 2026-12-23 (`--only "char twink"`, M31-01: its random-suffix items are now scored) |

## `crew/` (M27-28)

**Constructed** `crew_reports` rows (ADR-0036's exception to the real-fixture
rule: the crew book is graded on labelled constructed records). Not a
capture: every name, realm, guild, note and price is invented, and each row
says so in `_constructed`. The demo `/crew` pages read them when no Supabase
variables are set. They hold 60 players over two `crew list` pages, two
`crew show` rows (one with hostile text: a right-to-left override written as
an escape, and markup in a note), `crew matches`, `crew prices` and `spy
list`. Written by a script in the M27-28 PR; the unit tests build the
500-player book themselves.
