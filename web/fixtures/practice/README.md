# Practice, economy, desired-state and backups fixtures (M26-15)

Report rows in M26-11's shape (`{type, kind, character, schema_version,
synced_at, body}`) for `/c/[id]/practice`, `/c/[id]/state`, `/economy` and
`/backups`. M26-11's own rows in `../reports/` are the canonical ones (their
practice, market and state bodies are empty); this folder holds what the pages
need beyond them. `src/lib/practice-reports.ts` lists which demo character has
which rows.

## `sandbox/`: real CLI output (2026-12-14)

1. A sandbox install in a scratch folder: `macos-70888/.build.info`,
   `macos-70888/forever` as `_forever_`, and the combat logs of
   `macos/forever/Logs`, `macos-71139/forever/Logs` and
   `macos-71037/forever/Logs` under its `Logs/`. `HOME` and the user data and
   config folders were redirected into the scratch folder, and every proxy
   variable named a dead proxy, so nothing went online.
2. `log-practice-trends`: `battlehoned log practice-save` kept four segments of the
   captured logs (labels `dummy warm-up`, `open world`, `opener only` with
   `--gap 3`, `duel finish` with `--gap 3`), and `battlehoned log practice-goal set`
   set three goals (`gcd-busy 60`, `dps 12`, `longest-pause 5`); then
   `battlehoned log practice-trends --json`.
3. `snap-list` and `state-plan`: `battlehoned snap create -m "before the keybind
   layout"`, then `battlehoned state import --character Sandgraal-Rizzen`. Five
   settings of the sandbox copy were then edited by hand (**constructed
   drift**: the CVar `giQuality` 3 → 1, the character keys `Q` and `E`, the
   addon `Offhand` turned on, and one line of a character macro), then two
   more snapshots (one labelled `after the arena layout`), then
   `battlehoned state plan --json` and `battlehoned snap list --json`.
4. `market-history`: `battlehoned market sync` and `battlehoned market history --json`
   on a **constructed** account `Auctionator.lua`, built with
   `lab/core/tests/_auctionator_build.py` (owner decision 2026-12-08: no real
   Auctionator bytes enter the repository). Five keys over 15 days, invented
   prices; three move suddenly on the newest day (two up, one down).
5. Each body was wrapped in a row as M26-11's fixtures are, with the
   `schema_version` of `src/generated/reports.ts` for its kind, and scrubbed
   as the sync would send it: the install folder as `<install>`, battlehoned's
   data paths as `<path>`, the account folder as `<ACCOUNT>`.

## `deaths/`: real CLI output (2026-12-16, M28-14)

`log-practice.json`: `battlehoned log practice --character 1/Sandgraal-Rizzen
--json` on a scratch install of `macos-71139/.build.info`,
`macos-71139/forever` as `_forever_` (its `Sandgraal-Rizzen` lab-addon record,
whose game id the log names) and the one captured log
`macos-71139/forever/Logs/WoWCombatLog-080227_122158.txt` (open-world fighting
in which a hostile rogue kills the owner twice), with `HOME` and the user data
folders in the scratch folder. The body was wrapped by
`syncpacket.make_report_item` as `battlehoned sync` sends it (GUIDs as `<GUID>`,
the install as `<install>`). `lab/core/tests/test_deaths.py` rebuilds it and
checks it is unchanged.

The `doctor` row the backups page reads is M26-11's `../reports/doctor.json`.

## `hostile/` and `damaged/`: constructed

- `hostile/`: copies of the `sandbox/` rows with `"a\u202eb\u0007\r\nc d"` (a
  right-to-left override, a bell, a carriage return, a line feed) put into a
  session's label, character and start, a goal's words and spell, a metric
  label, a market book's realm and account, an item key, a day's date and a
  move, a desired-state file's character and drift values, a second file that
  could not be compared, a snapshot's label and id, and a damaged manifest.
  Two snapshot ids read like options (`--yes`, `… --root /tmp/x`): the restore
  command puts `--` before them and quotes the second.
- `damaged/`: `log-practice-trends` with `rows` a string, and `state-plan`
  without `files`: both shown as "could not be read".
