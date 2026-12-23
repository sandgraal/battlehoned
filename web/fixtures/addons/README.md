# The addons page's own fixtures (M26-14)

The `/addons` page renders in demo mode from M26-11's
`web/fixtures/reports/`. That folder holds one `ReportItem` per kind, all
for `_forever_`, and M26-11 owns it. This folder adds a second game folder,
`_classic_beta_`, so that "one table per game folder" has two.

`addons-beta-<kind>.json` holds one `ReportItem` for each kind the page
reads: `addons list`, `check`, `scan`, `crashes`, `errors`, `usage` and
`updates`, and `sv list`, `sv list --orphans` and `sv list --unreadable`.

## How they were made

They were made on 2026-12-14, in two steps.

1. **Each command ran in process**, as `<command> --flavor _classic_beta_
   --json`, against a sandbox in a temporary folder. It held the captured
   install `lab/core/tests/fixtures/macos/` (build 69913) and its
   `DBM-Brawlers` and `DBM-Challenges` folders. Inside the sandbox:
   - `HOME`, the XDG folders and the user data directory pointed into it,
     so no addon app's records on the machine were read. That is why the
     Source column says "Not recorded".
   - Every socket refused.
   - `addons errors` and `addons usage` came from PR #866's branch
     (`m25/23-addon-errors`), whose models M26-11's kinds now follow.
2. **Each body was wrapped by M26-11's own `syncpacket.make_report_item`**
   (branch `m26/11-reports`, 81fe53ad), as `battlehoned sync` wraps one:
   - ADR-0032's redactor ran on the sandbox install, so the account folder
     reads `<ACCOUNT>`.
   - Its `PathSanitizer` rewrote every path.
   - Its `schema_version` was set per kind, and its checks ran.

## What is constructed

- **A `Questie` folder**, whose TOC names its GitHub repository, as
  `lab/core/tests/test_cli_addons_updates.py` adds one.
- **GitHub's answers**, replayed from the recorded
  `lab/core/tests/fixtures/github/` releases.
- **The two crash reports**, copied in from
  `fixtures/macos-71309/forever/Errors/`.
- **The character**: the `character` of each item is the capture's
  pseudonymous `Labcharb` of `Labrealmf`.
- **The dates**: the sandbox's files were copied on the day the reports
  were made, so every "Last changed" date is 2026-12-14.

No `WowLab.lua` holds errors or samples here, so the page's "nothing kept
yet" lines are drawn from this folder.
