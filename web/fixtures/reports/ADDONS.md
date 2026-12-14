# The addons page's reports (M26-14)

The `/addons` page renders from these reports in demo mode, and its tests
read them. Where M26-11 (branch `m26/11-reports`) has a report, the page
uses M26-11's file, byte for byte. M26-14 printed the others.

| Files | What they are | Made by |
|---|---|---|
| `addons-list.json`, `addons-check.json`, `addons-scan.json`, `addons-crashes.json`, `addons-updates.json`, `sv-list.json`, `sv-list--orphans.json`, `sv-list--unreadable.json` | M26-11's `ReportItem`s for `_forever_`, as `wowlab sync` sends them (`{type, kind, character, schema_version, synced_at, body}`), redacted (`<ACCOUNT>`) | M26-11's `scripts/gen_report_fixtures.py`; its provenance row is in `lab/core/tests/fixtures/README.md` |
| `addons-errors.json`, `addons-usage.json` | The bare `--json` bodies of `addons errors` and `addons usage` for `_forever_` | M26-14, on 2026-12-14 (below) |
| `addons-beta-*.json` | Every kind above for a second game folder, `_classic_beta_`, so that "one table per game folder" has two. They are `ReportItem`s, built by M26-11's own `syncpacket.make_report_item`, as `wowlab sync` builds one: paths rewritten by its `PathSanitizer`, then ADR-0032's redactor (`advice.redactor`) on the sandbox install, so the account folder reads `<ACCOUNT>`. Its `schema_version` per kind and its path and identifier checks applied. The exceptions are `addons-beta-errors.json` and `addons-beta-usage.json`, which are bare bodies | M26-14, on 2026-12-14 (below) |

The page reads a report by M26-11's kind name (`addons check`,
`sv list --orphans`, …). The only bare bodies are the four `addons errors`
and `addons usage` files: they have no schema version until #866 lands, so
the loader (`src/lib/addons-data.ts`) names their kind. The demo's "synced"
time is the newest `synced_at` among the items. `DEMO_SYNCED_AT` is used
only when no item carries one.

## What M26-14 ran

**`addons errors` and `addons usage` need PR #866 (M25-23).** Neither
command is on `main` yet. Both were run from that PR's branch
(`m25/23-addon-errors`), and their bodies follow its models. If #866 changes
the report shape before it merges, regenerate these files. M26-11 adds
these two kinds once #866 lands.

Each command ran in process, with `--flavor <folder> --json`, against a
sandbox in a temporary folder:

- `HOME`, the XDG folders and the user data directory pointed into it, so
  no addon app's records on the machine were read. This is why the Source
  column says "Not recorded".
- Every socket refused.
- Paths under the sandbox were written as `<HOME>`.

The two sandboxes:

- **`_forever_`** (errors and usage only): the captured install
  `lab/core/tests/fixtures/macos-70888/`.
- **`_classic_beta_`**: the captured install `fixtures/macos/` (build
  69913), with its `DBM-Brawlers` and `DBM-Challenges` folders, plus the two
  crash reports of `fixtures/macos-71309/forever/Errors/`.

What is **constructed**:

- **A `Questie` folder** in both sandboxes. Its TOC names its GitHub
  repository, as `lab/core/tests/test_cli_addons_updates.py` adds one.
- **GitHub's answers**, replayed from the recorded
  `lab/core/tests/fixtures/github/` releases.
- **The errors and resource use in `_forever_`.** Its `WowLab.lua` is the
  one from `fixtures/macos-71139/`, with M25-23's constructed `errors` and
  `resources` sections spliced in, exactly as `test_labaddon_errors_resources.py`
  (PR #866) splices them. The WeakAuras and Details errors and samples
  come from that test, not from a game.
- **File times.** The sandboxes' files were copied on the day the reports
  were made, so every "Last changed" date in `_classic_beta_` is 2026-12-14.
