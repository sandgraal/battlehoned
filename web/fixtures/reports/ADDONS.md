# The addons reports (M26-14)

`addons-*.json` are the `--json` reports the local commands printed on
2026-12-14, for the `/addons` page in demo mode and its tests, until M26-11's
report sync sends real ones. Each is the command's output unchanged, except
that the sandbox's folders are written `<HOME>` as the sync's scrub writes a
home folder (ADR-0019).

| Files | Commands | Install read |
|---|---|---|
| `addons-<kind>.json` | `addons list`, `check`, `scan`, `crashes`, `updates --all`, `errors`, `usage`; `sv list --orphans`, `sv list --unreadable`; all `--flavor _forever_ --json` | A sandbox in a temporary folder: the captured install `lab/core/tests/fixtures/macos-70888/`, with the captured `DBM-Brawlers` and `DBM-Challenges` folders of `fixtures/macos/` and the two crash reports of `fixtures/macos-71309/forever/Errors/`, as `test_l1_sweep_live.py` assembles one |
| `addons-beta-<kind>.json` | the same, `--flavor _classic_beta_` | A second sandbox: the captured install `fixtures/macos/` (build 69913) |

What is **constructed** in them, and labelled so:

- a `Questie` folder in the first sandbox, whose TOC names its GitHub
  repository, as `lab/core/tests/test_cli_addons_updates.py` adds one;
- GitHub's answers, replayed from the recorded `lab/core/tests/fixtures/github/`
  releases (every socket refused; any other repository answers 404, which is
  why Auctionator's `X-Category` "repository" reads as not found);
- in the first sandbox, `WowLab.lua` of `fixtures/macos-71139/` with M25-23's
  constructed `errors` and `resources` sections spliced in, exactly as
  `test_labaddon_errors_resources.py` (PR #866) splices them: the WeakAuras
  and Details errors and samples are that test's, not a game's;
- file times: the sandbox's files were copied that day, so every "Last
  changed" date is 2026-12-14.

The user data directory, `HOME` and the XDG folders pointed into the
sandbox, so no addon app's records of the machine were read (the Source
column says "Not recorded"). `addons errors` and `addons usage` ran from PR
#866's branch (`m25/23-addon-errors`), not yet on `main`.
