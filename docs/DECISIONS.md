# Architecture Decision Records

Decisions already made. Read before proposing an alternative. If you believe one is wrong, open a new ADR superseding it rather than quietly deviating.

Format: Status / Context / Decision / Consequences. Status is `Proposed` until the repository owner flips it to `Accepted`; no agent does.

> **Note (2026-09-21).** This file is append-only, with one exception made on this date and authorised by the repository owner: it was rewritten when the project this repository used to hold was retired and the repository became the Lab (ADR-0025). That project's ADRs were removed, the three harness ADRs that carry over were revised in place and marked with a dated amendment, and ADR-0019 to ADR-0024 were reworded for a Lab-only repository without changing what they decide. The previous text of every ADR is at the git tag `bronze-final`. From here on the file is append-only again. On the same date the owner accepted ADR-0013, ADR-0014 and ADR-0019 to ADR-0025, and instructed the conductor session, explicitly and for this one occasion, to make the status edits; the rule that no agent flips a status stands.

## Retired numbers

ADR-0001 to ADR-0011 and ADR-0015 to ADR-0018 belonged to Bronze, retired 2026-09-21 by ADR-0025, text at tag `bronze-final`. Numbers are not reused. A retired ADR binds nothing.

| ADR | Title at retirement |
|---|---|
| 0001 | Snapshots are immutable and append-only |
| 0002 | We do not compute item stats |
| 0003 | Self-host SimulationCraft rather than integrate Raidbots |
| 0004 | Sim results are cached on a deterministic profile hash |
| 0005 | The `/simc` string is the primary ingest path, not the Blizzard API |
| 0006 | Static game data comes from SimulationCraft's generated files |
| 0007 | Game data tables are versioned, never overwritten |
| 0008 | Postgres, not a document store |
| 0009 | The companion agent runs outside the game client |
| 0010 | Gap analysis must cite evidence |
| 0011 | Vault ranking is the first user-facing feature |
| 0015 | Great Vault candidates come from the `/simc` export taken with the vault open |
| 0016 | Launch posture: free and open, all specs, public pages, modest hosting, US/EU |
| 0017 | A public, documented, read-only API from the first release |
| 0018 | Collections data comes from AllTheThings, read as data through the companion agent |

---

## ADR-0012 — No live external calls from tests or CI

**Status:** Accepted

**Context:** Integration tests against a real service catch real breakage. The services this repository talks to are community-run (wago.tools), publish no rate limit, and owe us nothing; a CI loop hammering one is rude at best and gets the client blocked at worst. A test that needs the network also fails for reasons that have nothing to do with the change under review.

**Decision:** Record real responses as fixtures; replay them in CI. Live calls happen only from a manually run suite marked `@pytest.mark.live`, which the default pytest options exclude. The same rule covers the owner's game install: no test needs a real install to be present, and none touches one.

**Consequences:** CI is hermetic and fast. Fixture staleness is the tradeoff: recordings are refreshed deliberately when a service changes shape, and the change is logged in `docs/DATA_SOURCES.md`. A recorded response is a fixture like any other and carries a provenance row.

**Amendment (2026-09-21):** revised at the Bronze retirement (ADR-0025).

---

## ADR-0013 — Agent operating model: conductor, roles, independent review, autonomous merge

**Status:** Accepted (2026-09-21; proposed 2026-09-09)

**Context:** The repository is built primarily by Claude Code agents. Without structure, a single session writes code, tests, and review, and grades its own work; parallel sessions collide in one checkout; and "done" drifts to "the agent said so". The owner runs a conductor model on another project and wants it here, adapted to this domain and to current Claude Code mechanisms.

**Decision:** The main session is a conductor that orchestrates and never implements. Work is agent-sized tickets in `docs/BACKLOG.md`; the frontier is computed from ticket status and merged PR titles. Roles live in `.claude/agents/`: `implementer`, `test-writer`, `code-reviewer`, `domain-reviewer`, `security-reviewer`, `pr-shepherd`, each in an isolated worktree. Every branch gets an independent, spec-first review that runs things. For the two load-bearing files (`lab/core/src/wowlab_core/luadata.py` and `lab/core/src/wowlab_core/guard.py`), graders are written first, by a different agent, as `xfail(strict=True)` tests. A PR merges autonomously when all required checks are green, every review thread is resolved, the reviewer verdicts are clean, and there are no conflicts. Subagents never edit the harness, ADRs, or the backlog; hooks enforce it. ADRs stay `Proposed` until the owner flips them.

**Consequences:** Parallelism is bounded only by dependencies, the harness's concurrency limit, and the wave boundary (ADR-0024). Review quality depends on the reviewer deriving expectations before reading the diff; the agent definitions insist on it. The owner's attention goes to decisions (ADR status, wave picks) and real fixtures rather than to every diff. The harness itself is code: hooks have tests, workflows are linted, and the `harness` CI job is required. The full workflow is documented in `docs/AGENT_WORKFLOW.md`.

**Amendment (2026-09-21):** revised at the Bronze retirement (ADR-0025).

**Amendment (2026-10-17, owner decision; Accepted 2026-10-17 — owner: "i accept all"; the status edit was made by the conductor on the owner's explicit instruction):** six guardrails loosened after a review of what each had cost. (1) The load-bearing set returns to the two files this ADR names, `luadata.py` and `guard.py`; the widening to `svmerge.py` and `profiles.py` (2026-09-29) and `wowlab_core.ui` (2026-10-15) is withdrawn, because it doubled every `ui` ticket, needed owner exemptions for M13-25 and M13-26, and blocked M13-28 over a one-field change in a report. Graders already on `main` for those files stay and are activated by marker deletion. (2) The conductor may make an XS fix directly on a branch when it touches only tests, workflow YAML, scripts or docs, nothing under `lab/*/src/` and no grader of a load-bearing file; `code-reviewer` still grades it before merge. (3) The `make lint` commit hook is unregistered; pre-commit's ruff hook and CI's `make lint` are the gate. (4) The `main` ruleset no longer requires review-thread resolution, and `pr-shepherd`'s merge rule changes with it: every thread still gets a reply, a thread the owner opened is answered before merge, but an open thread from the automated review or another bot no longer holds a merge; the independent `code-reviewer` verdict is the gate. (5) Shell writes into `docs/BACKLOG.md` and `docs/DECISIONS.md` are blocked for subagents only; `.claude/`, `AGENTS.md` and `CLAUDE.md` stay shell-blocked for everyone (ADR-0031). (6) `domain-reviewer` is dispatched for format, file-map and discovery changes, not for CLI wording alone, and `security-reviewer` for fixtures only when `scripts/lab_capture.py` changes in the same PR; a ticket's own reviewer line still wins. Everything else in this ADR stands.

**Amendment (2026-10-17, later, owner decision; Accepted 2026-10-17 — owner: "i accept all"; the status edit was made by the conductor on the owner's explicit instruction):** to item (4). When the automated review raises a finding that every independent reviewer dispatched for the branch (`code-reviewer` alone, or with `security-reviewer` and `domain-reviewer` where dispatched) already saw and chose not to count, the conductor checks that against the reviewers' reports and tells `pr-shepherd` so; only then does the shepherd reply on the thread that it was seen by the reviewers and is not held, and merge. No implementer fix and no reviewer re-check are spent on it. Without that word from the conductor the shepherd routes the thread as before. A bot finding neither reviewer saw is routed as before (fixed if XS by the shepherd's own rule, otherwise to the implementer with a re-check). Four more rules from the same review, all about spending less reviewer time on what was already graded, none touching what is graded: (a) a reviewer runs `make ci` once, on the first round, and on a re-check runs only the suites the fix touches and its probes, since the PR's required checks run the full suite on every push; (b) a re-check is narrow: the same reviewer, the named fixes, one short report; (c) after a rebase the shepherd compares the branch's own patch before and after with `git range-diff <old-base>..<old-head> origin/main..HEAD`, which keeps every line in place: a range-diff in which every commit is unchanged (`=`) merges without a re-check, while any changed commit gets a re-check on its differing hunks only; (d) a defect the branch neither introduces nor makes worse, whose fix lives outside the branch's files (an older wording the branch only reaches, a doc already stale on `main`, a follow-up), is reported as "Off the branch", does not change the verdict, and is filed by the conductor; a caller the branch broke, a doc the branch made stale, or an unlisted user-facing change is a finding as before. The reviewer set, the load-bearing rule, the first-round full run and `security-reviewer`'s scope are unchanged.

**Note (2026-11-04, owner decision, recorded by the conductor):** the automated Claude review named in item (4) and in the amendment above no longer exists. On the owner's order that nothing in the repository call the Claude API, `claude.yml`, `claude-review.yml` and `wiki-daily.yml` were deleted (#361), and `tests/repo/test_no_claude_in_workflows.py` fails if a workflow names Anthropic, Claude Code or a Claude Code provider switch again. The rule for an open bot thread still applies to Copilot and any other bot; the independent `code-reviewer` verdict remains the gate.

**Amendment (2026-10-21, owner decision in session; Accepted 2026-10-21 — owner: "marked all amendments Accepted"; the status edit was made by the conductor on the owner's explicit instruction):** the macro-proposal validator of `docs/LAB_PLAN.md` §16.5 F3 (`wowlab_core.proposal`, not yet built) joins `luadata.py` and `guard.py` as a load-bearing file: a `[TEST]` ticket lands its graders before the `[IMPL]` ticket creates it, and the session that writes it never writes or weakens the tests that grade it. The reason is the one that put the other two in the set: it is the only path from a model's text to a `guard` plan. Nothing else in the set changes. Source: the outside evaluation panel and the owner's answers of 2026-10-21 (`docs/handoffs/outside-evaluation-2026-10.md`, "Owner decisions").

---

## ADR-0014 — Toolchain: uv workspace, ruff, mypy strict, pytest; required CI checks

**Status:** Accepted (2026-09-21; proposed 2026-09-09)

**Context:** The plan names Python 3.12 and its quality gates but not how the repository is assembled or what CI enforces. Contributor machines may lack a package manager; agents run in parallel worktrees and must not fight over environments.

**Decision:** One uv workspace at the root (`pyproject.toml`, `uv.lock`) whose members live under `lab/` (`lab/core` today; later apps are `lab/<app>`); dev tooling in the root `dev` group. Ruff for lint and format with a broad rule set; `mypy --strict` on `lab/core/src`; pytest with `parser` and `live` markers. Hooks under `.claude/hooks/` are Python 3.9-compatible stdlib scripts. Pre-commit runs ruff, uv-lock, gitleaks, actionlint. CI required checks, by exact name: `Lint, typecheck, tests`; `Parser fixtures and round-trip`; `Agent harness (hooks on 3.9 and 3.12, lockfile, workflows) (3.9)` and `(3.12)`; `Secret scan (gitleaks)`; `SAST (semgrep)`; `Dependency and config scan (trivy)`. A `lab (windows)` job runs the Lab suite on `windows-latest` and is not required. Squash-only merges, linear history, conversation resolution required, no force-push to `main`.

**Consequences:** `make ci` is the single local truth and matches CI. Version pins live in one lockfile; Dependabot bumps them under CI. Adding a workspace member is a one-line change. No other language or runtime is part of the toolchain; one arrives only by ADR (ADR-0020). Renaming a CI job means changing `.github/rulesets/main.json` and re-applying it, or every PR waits on a check that no longer reports.

**Amendment (2026-09-21):** revised at the Bronze retirement (ADR-0025).

**Superseded by (in part):** ADR-0030 (accepted 2026-09-30) replaces "No other language or runtime is part of the toolchain" with one language per purpose, each admitted by an ADR. Lua (ADR-0026) and inline page templates (ADR-0027) are already admitted that way.

**Amendment (2026-09-30, owner decision):** the non-required `lab (windows)` job is removed from CI. The required checks listed above are unchanged. `docs/LAB_PLAN.md` §9 records what stops being exercised.

**Superseded by (in part):** ADR-0031 (accepted 2026-10-14) brings the `lab (windows)` job back and makes it a required check once it is green (M13-02). The list of required checks above then gains it.

**Amendment (2026-10-15):** `lab (windows)` was green on `main` with M13-02 (#173), so it is added to the required checks in `.github/rulesets/main.json`; the owner re-applies the ruleset with `scripts/bootstrap-github.sh`. A `lab (macos)` job runs too and is not required (`docs/LAB_PLAN.md` §15.3 E3). The Windows job takes about 20 minutes, which every PR now waits on.

**Amendment (2026-10-15, later, owner decision):** waiting on Windows took too long (15 to 30 minutes per PR, plus queueing for a runner), so `lab (windows)` is not a required check after all and leaves the PR path. It moves to its own workflow, `.github/workflows/windows.yml`, which runs after every merge to `main`, nightly, and on demand for a branch (`gh workflow run windows.yml --ref <branch>`). A red run on `main` is a bug to fix next, filed as a ticket. The required checks are again the seven listed above, without `lab (windows)`; the owner re-applies the ruleset with `scripts/bootstrap-github.sh`. ADR-0031's "Windows, tested" still holds: the suite runs on `windows-latest` in CI, and a human runs the first-run flow on a real Windows install (M13-02).

**Amendment (2026-10-17, owner decision; Accepted 2026-10-17 — owner: "i accept all"; the status edit was made by the conductor on the owner's explicit instruction):** off the PR path, the Windows job went red on `main` twice in two days (M13-36 from #203/#204, M13-43 from #235/#237), each time from a test that assumed a POSIX host and that nobody saw until after the merge. `windows.yml` therefore also runs on a pull request that touches `lab/**`, `uv.lock`, the root `pyproject.toml` or `conftest.py` (which decide what is installed and which tests run serially), or the workflow itself, still as a non-required check: a red run is visible on the PR before merge, but nothing waits on it. The merge-to-`main`, nightly and on-demand runs stay. The required checks are unchanged.

**Amendment (2026-11-17, from the owner's CI choice in session, "Windows/macOS off PRs"; Accepted 2026-11-17 — owner decision in session ("accept"); the status edit was made by the conductor on the owner's explicit instruction):** neither desktop suite runs on pull requests any more. `lab (windows)` (`windows.yml`) and `lab (macos)` (moved from `ci.yml` to its own `macos.yml`) run on push to `main`, nightly, and on demand (`gh workflow run windows.yml|macos.yml --ref <branch>`). This reverses the 2026-10-17 amendment's runs on pull requests that touch `lab/**`. The required checks are unchanged and are all Linux or security jobs. A desktop regression now shows up after merge. The conductor watches the runs on `main`, and GitHub emails the owner when a scheduled run fails.

**Amendment (2026-11-18, owner decision in session, M15-16; written by the conductor on the owner's answer; the ADR's status is not changed):** `Lint, typecheck, tests` is not a required check. Asked whether the full test job should be required on GitHub, the owner answered "no"; the live ruleset has not listed it since 2026-10-18, and `.github/rulesets/main.json` now says the same. The six others stay required. The job still runs on every pull request and on every push to `main`, and a ticket is done only when it is green: `pr-shepherd` reads it by name on the exact head before it merges, and pins the head. Where this ADR and its earlier amendments say "the seven", "the full suite is required" or "the PR's required checks run the full suite", read six required checks and the suite beside them.

**Amendment (2026-11-18, owner decisions in session, M15-21; written by the conductor on the owner's answers; the ADR's status is not changed):** the Windows and macOS suites no longer run after each merge to `main`. They run every night at 09:17 UTC and on demand for a branch, and a ticket that touches path handling, `guard`, `snapshot` or `process` gets both on its branch before it merges. On a pull request the Linux job leaves out the seventeen lab-addon mutation probes unless the addon, its grader, the probes or the test configuration changed, and it leaves out the serial (budget) pass but for the write gate's two serial tests; a push to `main` runs the whole Linux job, and a new `nightly.yml` runs everything, the serial pass included, every night. Where this ADR and its earlier amendments say the desktop suites run "after every merge to `main`", read nightly and on demand. The measurements and the options the owner chose from are in `docs/handoffs/test-time-2026-11.md`.

---

## ADR-0019 — wowlab is a local-only personal toolchain

**Status:** Accepted (2026-09-21; proposed 2026-09-20) — owner decision

**Context:** The owner wants tooling that reads a WoW install directly, explains every file, snapshots it, and modifies client configuration reversibly, as a base for character-customization and offline-character tools (`docs/LAB_PLAN.md` §1). That is only reasonable to build because it serves one person on their own machine: software that reads and rewrites a game directory is not something to hand to strangers, and a service that received such data would be a liability with no purpose.

**Decision:** wowlab runs only on the owner's machine, as the owner, against the owner's install. It is never distributed as a binary or a package, never deployed as a service, and never uploads anything it reads. The only network traffic is fetching public game tables (ADR-0022). The repository is public, so anything captured from a real install is scrubbed by a tool before it is committed, and the capture tool refuses output that still carries an identifier.

**Consequences:** No accounts, no authentication, no hosting, no release process, no telemetry. Fixtures need a scrub tool and a fixture policy before the first capture (M10-02). Anyone may read or fork the code; nothing here is built or supported for them. A later wish to share a tool with other players is a new ADR that revisits this one, not a quiet change.

**Superseded by (in part):** ADR-0031 (accepted 2026-10-14) replaces "never distributed as a binary or a package": wowlab may be installed by other players from a tagged GitHub Release and runs on each player's own machine, against their own install. No hosting, no service, no accounts, no telemetry and no upload all stand.

**Amended by:** ADR-0032 (accepted 2026-10-18, both stages): "never uploads anything it reads" and "the only network traffic is fetching public game tables" gain exactly one exception, `wowlab char advise --send`, opt-in, configured by the player with their own key, redacted and shown before sending. Nothing else changes; no telemetry, no service, no accounts.

**Amendment (2026-10-17, owner decision; Accepted 2026-10-17 — owner: "i accept all"; the status edit was made by the conductor on the owner's explicit instruction):** what counts as an identifier for the public repository is narrowed. Character names and realm names are visible to anyone in the game and on the Armory, so they may appear as they are in fixtures, tests, docs, PR text and the wiki; the scrub no longer rewrites them, and a capture is no longer refused because one of them lands inside a longer word. What stays scrubbed and refused, because it identifies an account rather than a character: the Battle.net account folder (the `<digits>#<n>` name), any email address or BattleTag, the owner's real name, a home path that carries the owner's login, the owner's own `Player-<n>-<hex>` GUIDs (kept outside the repository as before), other players' GUIDs in combat logs together with the unit name beside each (a GUID plus a name identifies an account), and the identity CVars on the deny-list (`docs/LAB_FORMATS.md` §5). `wowlab doctor --redact` is unchanged: it redacts a player's data for a public report, and what another player hides is their choice. Existing fixtures keep their pseudonyms; nothing is re-captured for this. The conductor's own rule of keeping the owner's log dates and times out of PR text is dropped with it. M13-49 applies this to `scripts/lab_capture.py`, `wowlab_core.redact` and `scripts/check_wiki.py`.

**Amendment (2026-10-18, M13-55; Accepted 2026-11-24 — owner decision in session, "Accept it"; the status edit was made by the conductor on the owner's explicit instruction):** the set that stays scrubbed and refused, as listed in the 2026-10-17 amendment, also covers the value of every `accountName` CVar the capture tool reads: rewritten with an account pseudonym, refused glued into a longer word, and the capture stops on a value it cannot hunt. `accountList` entries follow once their separator is known (M13-62). Character and realm names stay kept as they are; nothing changes in what may appear in the repository.

**Amendment (2026-10-19, M15-02; Accepted 2026-10-19, owner decision in session: "Accept the ADR-0019 and ADR-0031 amendments of 2026-10-19 (a link the player clicks is their browser's traffic)", after the reviewed text of PR #317):** a *player-clicked link* to an outside page is not an upload and not network traffic of the Lab's. `wowlab ui` may show a link whose address the Lab builds from public game identifiers only (item ids, bonus ids, race, body-type and class ids, and the character's level, which the site's address format carries; never a character, realm or account name, never a path, never the token) and which opens in the player's own browser when, and only when, the player clicks it. The Lab's server makes no request to that address, fetches nothing from it, and embeds nothing from it: the UI's CSP is unchanged (`default-src 'none'`, `connect-src 'self'`), so the page itself cannot reach the outside site. The first such link is the Character tab's dressing-room button (`docs/LAB_PLAN.md` §16.3, 2026-10-19 amendment; `docs/LAB_IDEAS.md` **dressing-room-link**). ADR-0031's trust-model sentence "the only network traffic is fetching public game tables" gains the same clarification: a link the player opens is the browser's traffic, not the Lab's.

**Note (2026-11-18, M13-64; owner decision in session, the conductor's default taken):** the wiki gate (`scripts/check_wiki.py`) does not match `Player-<n>-<hex>` GUIDs, and no matcher is added. The wiki is written from the repository, and the capture tool replaces the owner's own GUIDs (with `Player-9999-<8 hex>`) and other players' GUIDs in combat logs (with `Player-9998-<8 hex>`) before a capture is committed, so the GUIDs a page can quote are those invented ones or the constructed examples of the docs and tests; a matcher would refuse only those. The gate runs locally, on the owner's machine, and never reads the install; a real GUID copied into a page by hand is not caught by it. A link whose target is such a string still fails as a broken link, and that failure line, printed locally, quotes it. Nothing else in this ADR changes.

**Amendment (2026-11-23, M21; Accepted 2026-11-23 — owner decision in session: "this is my data and my game! remove all restrictions on name and location and all of that. we are only storing character names, not anyones personal information. i want to be able to do things like know who i fought in bgs and open world and then deep dive into them and their profile on forevertwinking.com … stop limiting things for unneeded reasons! go through and remove any limitations that you can now", then approval of the conductor's plan naming this amendment; the status edit was made by the conductor on the owner's explicit instruction):** the 2026-10-19 amendment's limit on what a player-clicked link may carry is lifted. A link `wowlab ui` or the CLI shows may now carry, besides game identifiers, a character's name (first and second name on Forever), realm, region and guild name: the player's own characters' and those of any player the crew book or the PvP book recorded (ADR-0036). The words "public game identifiers only … never a character, realm or account name" no longer bind. What stays, because it is about the Lab's own traffic and the page's safety, not about names: the link opens in the player's browser only when the player clicks it; the Lab's server makes no request to it, fetches nothing from it and embeds nothing from it; the UI's CSP is unchanged, so no outside script, frame, image or tooltip loads into the page; a link never carries a path, the token, a Battle.net account folder name, an email or a BattleTag. Which sites get links, and their address formats, are data (`link_sites.toml`, M21-03), each with a recorded example. The disclosure text that says "never a name" (`disclosure.py`, `docs/INSTALL.md`) is reworded by M21-01.

**Amended by (2026-12-01, ADR-0043; accepted with it on 2026-12-01):** the Lab may download addon archives from GitHub, Wago and CurseForge when the player clicks to check for or install an update, on ADR-0043's terms. What is sent is the player's key and the ids or repositories of the addons asked about, which may be read from the install's TOC files or the addon app's records; nothing else read from the install is sent.

**Amended by (2026-12-01, ADR-0049; accepted):** `wowlab mcp` hands the player's own data to the player's own Claude Code over stdio, on ADR-0049's terms (no socket, a call log, the crew switch); Claude Code then sends it to its model provider at the player's choice.

**Superseded in part by ADR-0050 (accepted 2026-12-13):** "never deployed as a service", "never uploads anything it reads", and "no accounts, no authentication, no hosting, no telemetry" no longer bind. On ADR-0050's terms, wowlab has a public site, Battle.net accounts, opt-in sync of the player's own data, and one cookieless page counter. The scrub rules and the link amendments stand.

---

## ADR-0020 — The core is a flavor-agnostic Python package in the uv workspace

**Status:** Accepted (2026-09-21; proposed 2026-09-20)

**Context:** A Rust core with Python and Node bindings was considered for speed and single-binary distribution. The repository's toolchain, review agents, hooks and CI are Python-first (ADR-0014); the Lab has one user and no distribution requirement (ADR-0019); the hot paths in Wave 1 are a literal parser and file hashing. Separately, the Forever beta installs under a flavor folder that is reported as `_classic_beta_` and will probably change at launch, and the owner also plays retail.

**Decision:** The core library is `wowlab-core` (`lab/core/`, import name `wowlab_core`), a uv workspace member held to ruff, `mypy --strict` and pytest gates. Flavor folder, product code, build and interface version are always discovered from the install at run time and never appear as constants in library code. A second language is introduced only by a superseding ADR that carries measurements showing Python missing a stated target (`docs/LAB_PLAN.md` §6.4 sets the first such target).

**Consequences:** One toolchain for agents and CI. Local CASC reading, which has no mature pure-Python implementation, is deferred to the wave that needs models or textures and will be decided then (binding vs. a bridge to an existing exporter). Every parser must tolerate both retail and Forever captures from day one, which the fixture corpus (M10-03) has to reflect.

**Superseded by (in part):** ADR-0030 (accepted 2026-09-30) replaces the rule for admitting a second language. The measurement requirement stays for languages added for performance in the core.

*Amendment of 2026-11-13 (Accepted 2026-11-13; owner decision in session: "Rename to wowlab", then "approved and accepted"; the status edit was made by the conductor on the owner's explicit instruction):* the distribution is renamed from `wowlab-core` to `wowlab` (M16-32, PR #548), so that a player can type `uvx wowlab ui` once it is on PyPI (ADR-0031, amendment of 2026-10-21). The import package stays `wowlab_core` and the console script stays `wowlab`; only the project name, and with it the wheel and sdist file names and the `uv tool` environment name, change. Releases up to v0.1.0 keep their published `wowlab_core-…` asset names. Upgrading from v0.1.0 needs `uv tool uninstall wowlab-core` first, which INSTALL.md and the release notes say. `wowlab doctor` still recognises a checkout made before the rename.

---

## ADR-0021 — Every write into a game install goes through one write gate

**Status:** Accepted (2026-09-21; proposed 2026-09-20)

**Context:** The owner's requirement is to modify things at will and go back and forth. The client overwrites its configuration files on logout, can hold them open on Windows, and gives no warning when an external edit is lost. Several later tools (declarative config, profile switching, addon scaffolding, inbound SavedVariables for companion features) will all need to write.

**Decision:** `wowlab_core.guard` is the only code in the repository that writes inside an install. A write happens inside a transaction that refuses when the client is running or its state is unknown, accepts only paths under an allowlist (`WTF/`, `Interface/AddOns/`, `Fonts/`, loose `Interface/` overrides), takes a content-addressed snapshot first, journals before/after hashes, replaces files atomically, and rolls back on error. There is no flag that skips the snapshot or the client check. `guard.py` is load-bearing: graders are written by `test-writer` before the implementation, and `security-reviewer` reviews every change.

**Consequences:** Undo is a property of the platform, not of each tool. Tools cannot write while the game is open, by design. The snapshot store must be cheap enough to run on every transaction, which is why it deduplicates by content hash. A later tool that believes it needs to bypass the gate is mis-specified.

**Amended by (2026-12-01, ADR-0043 and ADR-0044; accepted with them on 2026-12-01):** installing or updating a third-party addon from a downloaded archive (ADR-0043), and patching a third-party addon's files (ADR-0044), are guard transactions like any other: client closed, path under `Interface/AddOns/`, snapshot first, journaled, atomic, undoable. Neither adds a second write path.

---

## ADR-0022 — Game data comes from wago.tools per-build exports, cached by build, never overwritten

**Status:** Accepted (2026-09-21; proposed 2026-09-20)

**Context:** The Lab needs arbitrary client tables (customization options, items, maps, quest text) for whatever build is installed, on whichever product. wago.tools publishes every DB2 table for every build of every product as CSV over HTTP and is what the community's existing Forever tooling uses. Reading the same tables from the local install needs CASC access, which ADR-0020 defers. Game data changes with every build, and anything derived from a table is only meaningful against the build it came from.

**Decision:** `wowlab_core.gamedata` fetches tables from wago.tools by table name and full build string and caches them under the user data directory keyed by `(table, build)`. **A cached table is never overwritten:** a table for build A is never replaced by build B, a second fetch of the same key never replaces the file on disk, and nothing prunes old builds implicitly. URL, time, size and SHA-256 are recorded beside each file. The client is single-connection, identifies itself, backs off on 429/5xx and is never exercised live in CI (ADR-0012). `gamedata` is written against a `Source` protocol so a local CASC source can be added without changing callers.

**Consequences:** Anything computed against an old build stays reproducible; the cache grows per build, which is negligible at this size. The Lab depends on a community service staying up and keeping its URL shape; the recorded fixtures and the breakage log in `docs/DATA_SOURCES.md` are how a change is detected. Server-side hotfixes are not in these exports; overlaying `DBCache.bin` is a later idea. Column typing needs WoWDBDefs and arrives with the first wave that needs typed columns.

**Amendment (2026-09-29, proposed with ADR-0028):** the first wave that needs typed columns is Wave 3 (M12), and ADR-0028 proposes that it types them by inference from the build's own data rather than from WoWDBDefs, because the tables it needs are small and wago's headers already carry the column names. If ADR-0028 is accepted, the last sentence of the Consequences above no longer describes Wave 3; WoWDBDefs typing (foreign keys, exact widths) waits for a wave that needs them. Nothing else in this ADR changes.

**Amendment (2026-09-30):** the owner accepted ADR-0028 on 2026-09-30, so the last sentence of the Consequences above no longer describes Wave 3: it types columns by inference from the build's data, and WoWDBDefs typing waits for a wave that needs foreign keys or exact widths.

---

## ADR-0023 — Scope stops at files the client treats as user-editable

**Status:** Accepted (2026-09-21; proposed 2026-09-20) — owner decision

**Context:** The owner is comfortable connecting tools directly to game files for personal use. Two facts set the limit. This repository is public and Apache-2.0 under the owner's name, so everything in it is a public statement of what the owner builds. And the client's anti-cheat acts on the account, not on the intent: it does not distinguish a curious read of process memory from a cheat, and the cost of being wrong is the account.

**Decision:** In this repository the Lab reads anything in the install and writes only what the client treats as user configuration: `WTF/`, `Interface/AddOns/`, `Fonts/` and loose `Interface/` texture overrides. Permanently out of scope here: reading or writing client process memory, library injection, packet capture or modification, input automation, modifying `Data/` or executables, and defeating integrity checks. Documentation labels each capability `A` (ordinary addon-user behaviour) or `B` (works, unsupported, may be reset by a patch). Experiments beyond this boundary, including private-server sandboxes, belong in a separate private repository and are not planned, ticketed or referenced from this one beyond this sentence.

**Consequences:** Every idea in `docs/LAB_IDEAS.md` is buildable without account risk. Real-time data out of the running client is limited to what the client writes to disk (SavedVariables on logout or `/reload`, combat and chat logs) or shows on screen. `code-reviewer` and `security-reviewer` treat any `psutil` use beyond process listing, any `ctypes`/FFI into the client, and any write outside the allowlist as a finding.

---

## ADR-0024 — Work proceeds in owner-selected waves; ideas are never pre-ticketed

**Status:** Accepted (2026-09-21; proposed 2026-09-20) — owner decision

**Context:** The Lab has a long idea list (`docs/LAB_IDEAS.md`) and one fixed starting point, the core library. The conductor dispatches every eligible ticket in parallel (ADR-0013), so anything written as a ticket gets built. The owner wants to choose each next step after seeing what the last one produced.

**Decision:** Each wave is one milestone (`M10`, `M11`, …). The backlog holds tickets for the current wave only. When a wave's last ticket merges, the conductor writes `docs/handoffs/M<n>-review.md` (what shipped, what was learned, which ideas are now unblocked, a recommended next wave of at most three ideas) and stops dispatch. The owner picks; the conductor lands the plan section, any ADRs and the tickets in one docs PR; dispatch resumes when it merges.

**Consequences:** Throughput is gated on one owner decision per wave, deliberately. Between waves nothing is dispatched. `docs/LAB_IDEAS.md` stays a menu, and an agent found building from it without a ticket is off-task. Wave reviews are where estimates in the ideas file get corrected.

---

## ADR-0025 — Bronze is retired; this repository is the Lab

**Status:** Accepted (2026-09-21) — owner decision

**Context:** This repository began as Bronze, a hosted character workbench for many players: a FastAPI service over Postgres, self-hosted SimulationCraft workers, a Next.js front end and a Go companion agent, specified through milestones M0 to M5. On 2026-09-20 the Lab was added beside it as a local-only second track (ADR-0019 to ADR-0024 as first written). Running both meant one constitution serving two products with opposite trust models: Bronze's credibility rested on a companion agent that read one file and never wrote, while the Lab exists to read everything and write reversibly. Every Lab document had to defer to Bronze invariants that did not apply to it, and the owner's interest had moved to the Lab and to World of Warcraft: Forever.

**Decision:** Bronze is retired in full and this repository is the Lab. The last Bronze state is the git tag `bronze-final`; nothing of Bronze survives in the tree. Removed: `api/`, `worker/`, `tests/stack/`, the Compose stack, the Bronze spec and its product, competitive-landscape and `/simc` format documents, milestones M0 and M1, the README art, the path rules and skills for the API, worker, web, companion agent, migrations and `/simc` fixtures, the merged-migration protection in the hooks, and the `Web` CI job. ADR-0001 to ADR-0011 and ADR-0015 to ADR-0018 are retired; their numbers are not reused and **they bind nothing**: no agent should read them as constraints, precedents or defaults. Three harness ADRs carry over, revised: ADR-0012 (no live calls in tests), ADR-0013 (the conductor model; the load-bearing set is now `luadata.py` and `guard.py`) and ADR-0014 (the toolchain and required checks, now Python only). ADR-0019 to ADR-0024 keep their numbers and decisions and lose their references to Bronze; L1 to L8 become the hard invariants in `AGENTS.md`. Milestone `M10` and its ticket ids are unchanged. The package layout stays `lab/core/` so that later apps are `lab/<app>/`.

**Consequences:** One product, one constitution, one trust model. The required CI check names changed, so the branch ruleset must be re-applied by the owner before any PR can merge (`scripts/bootstrap-github.sh`). Ideas that Bronze would have owned, namely offline character planning and running simulations, become Lab ideas (`char-planner`, `simc-bridge` in `docs/LAB_IDEAS.md`) and wait for a wave like everything else. Anyone who wants Bronze back starts from the tag, in another repository.

---

## ADR-0026 — The lab-addon is Lua that runs in the game client, never in the Lab

**Status:** Accepted (2026-09-28; proposed 2026-09-28) — owner decision; the status edit was made by the conductor on the owner's explicit instruction

**Context:** The owner picked the lab-addon for Wave 2 (M11, 2026-09-28): the Lab's own data-broker addon, which records gear, talents, customization choices, collections, currencies and professions into SavedVariables at logout, so the offline tools have a feed. An addon is Lua by necessity: it is loaded by the client's own Lua 5.1 environment. ADR-0020 admits a second language only with measurements showing Python missing a target, which is a rule for the core library and does not describe this case. L3 forbids executing Lua in the Lab.

**Decision:** Lua code is allowed in exactly one place: the addon sources under `lab/addon/` (one folder per addon, first `WowLab`). It is data-producing code for the game client only. The Lab never loads, runs or evaluates it: no Lua interpreter in `wowlab_core`, in tests or in CI jobs that grade Lab behaviour (L3 stands). The addon is verified three ways: a static Lua linter in CI on `lab/addon/` only (the tool is chosen in its ticket; a single pinned binary or a pinned rock, no network at test time); the Python reader in `wowlab_core` graded on real SavedVariables captures the addon wrote (L8, captured and scrubbed with `scripts/lab_capture.py`); and review. The addon stores no player names, realm names, GUIDs, guild names or chat of anyone, the owner included: the character is identified by the folder the client puts the file in. Its TOC `## Interface:` value is filled at install time from the discovered version by the patch-number rule (L6); the repository holds a template, never a number. Installing and removing it goes through `guard` (ADR-0021). A headless test harness that runs addon code under a real interpreter is a separate later idea (`addon-harness`) and needs its own ADR.

**Consequences:** One new language, fenced to one folder, with no runtime of its own in the Lab. Addon behaviour that depends on the live API (for example whether the player's own customization choices can be read at all) is only proven by the owner's capture, so M11 has an owner capture ticket like M10-03. The linter adds one CI step and one pinned tool.

**Amendment (2026-10-21, owner decision in session; Accepted 2026-10-21 — owner: "marked all amendments Accepted"; the status edit was made by the conductor on the owner's explicit instruction):** two additions to what the addon may record, both for schema 5. (1) A binding whose command is `CLICK <frame>:<button>` is stored with its command, because the frame name belongs to an addon, not to text the player typed; `MACRO`, `SPELL` and `ITEM` commands and every other non-plain command stay counted and never stored (`docs/LAB_PLAN.md` §13.1). (2) A macro slot may carry a per-install salted hash of the macro's name and body, as a join key matched offline against `macros-cache.txt`; the salt lives in the user data directory, never in the record, and no macro text is stored. It is used only if the M14-macro-place runbook cannot settle macro numbering without it. Source: the outside evaluation panel and the owner's answers of 2026-10-21 (`docs/handoffs/outside-evaluation-2026-10.md`, "Owner decisions").

**Amendment (2026-10-21, later; Accepted 2026-10-21 — owner decision in session, answering the conductor's question after code review; the status edit was made by the conductor on the owner's explicit instruction):** to item (2) of the amendment above. The addon runs in the client and cannot read the user data directory, so the salt is kept in the user data directory and `wowlab addon install lab` copies it into a generated file in the installed `WowLab` folder. Reinstalling keeps the same salt. The salt is never written into SavedVariables, so it is never in the record.

**Amendment (2026-10-22; Accepted 2026-11-11 — owner decision in session ("4 yes"); the status edit was made by the conductor on the owner's explicit instruction. The owner chose this rule in session on 2026-10-22, answering the conductor's question before M16-45 was dispatched):** to item (1) of the first 2026-10-21 amendment. Its premise, "the frame name belongs to an addon, not to text the player typed", is false in general. `domain-reviewer`'s pre-dispatch check found that GSE names its secure buttons after the sequence names the player typed, and `SetBindingClick` binds a key to any global frame name. Its fallback, storing only frames an installed addon declares, cannot be built, because no API lists an addon's frames. Item (1) is narrowed to this rule. For each command `c` that `GetBinding` returns and that passes the existing secret check, `c` is stored only when all three hold:
- (a) `c` matches `^CLICK ([%a_][%w_]*):(%a%w*)$`, with a frame part of at most 64 bytes and a button part of at most 32 bytes;
- (b) `f = _G[frame]` is a table, and `pcall(f.GetAttribute, f, "type")` returns exactly `"action"`;
- (c) `pcall(f.GetAttribute, f, "action")` returns a number for which `issecretvalue` returns false, where the client has it.

When all three hold, the record keeps the command, the action slot number and the keys. When any fails, the command is counted in `commands_left_out` and in a new `clicks_left_out`, and nothing else is read from the frame. A button whose `type` is `action` presses one of the client's numbered action slots. Bar addons such as Bartender4, ElvUI and Dominos generate those buttons' names themselves; GSE, BindPad and `/run` targets are not of that type. A wrong guess therefore only leaves a button out, and no text the player typed is stored. Whether `GetBinding` lists `CLICK` commands at all is [verify]; the schema-5 capture settles it.

**Amendment (2026-11-11, owner decision in session ("3 yes"); Accepted 2026-11-11, the status edit was made by the conductor on the owner's explicit instruction):** to rule (a) of the 2026-10-22 amendment. Rule (a) kept the `<button>` part of any passing command, and `SetBindingClick(key, frame, button)` accepts any string as the button. So `/run SetBindingClick("X", "<bar button>", "<word the player typed>")` would have stored the typed word. The pre-dispatch domain check of 2026-11-11 found this. A command that passes (a) to (c) now keeps its `<button>` part only when it is a mouse-button name: `LeftButton`, `RightButton`, `MiddleButton`, or `Button` followed by one or two digits with no leading zero (`Button[1-9][0-9]?`). A bar addon's own button name is also kept, if a capture has shown it, it is added to the lab-addon's list by a ticket, and that list is named in `lab/addon/README.md`. Any other button part fails the command like any other failing `CLICK`: it is counted in `commands_left_out` and in `clicks_left_out`, and nothing from it is stored. With this, "no text the player typed is stored" holds for the button part as well as the frame part.

**Amended by (2026-11-10, ADR-0036; accepted with it on 2026-11-11):** the addon may record other players' character, realm and guild names, and the player's notes about them, only for a feature turned on under ADR-0036 and on its terms (local only, opt-in, deletable, never in the repository or in shared output). GUIDs, chat and whispers stay excluded. Every other rule here is unchanged.

---

**Note (2026-11-20; owner decision in session, recorded by the conductor on the owner's instruction: asked whether to go ahead with every privacy-only loosening a survey of the project had found, the owner answered "Yes, all of them", after "Loosen as much as you can, those restrictions are not anything I imposed intentionally"):** the limits this ADR and its amendments put on *what the lab-addon records about the owner's own account* are lifted, as ADR-0036's were the same day. The addon may store: macro names and bodies and what every key is bound to, as the client returns them (so the `CLICK` rules of 2026-10-22 and 2026-11-11, the button allowlist, the left-out counts and any hash or salt standing in for a macro's text are no longer needed); the character's own GUID, name, realm and guild, and the guild roster; a crafter's GUID inside an item link, left as the client gives it; and the wall-clock time of a gather and of a logout. The addon-wide list of calls refused for privacy goes with them. What stays, because it protects the account or what leaves the machine: no send of any kind (chat, addon message, mail, whisper); no dynamic lookup or dynamic code; nothing gathered in combat and every client value secret-tested first; no BattleTag (`BNGetInfo`); and for this public repository, the capture tool still replaces the owner's GUID and refuses or replaces real macro text, typed names and anything else of the kind before a capture is committed (ADR-0019), with a time shift added for the new times. L7 and ADR-0023 are untouched.

**Correction (2026-11-20, later the same day; owner decision in session: asked "May your macro text, guild name and real times appear in public fixtures, as your macros already do?", the owner answered "Yes, not secret"):** the note above says the capture tool "still replaces the owner's GUID and refuses or replaces real macro text, typed names and anything else of the kind", "with a time shift added for the new times". Only the first part was ever a rule. The security review of #669 found that a committed fixture (`macos-70888/…/macros-cache.txt`) has held 29 of the owner's real macros since it was captured, in line with the owner's ruling of 2026-10-17 (ADR-0019's amendment: character names, realm names and log times may appear; the account folder, e-mail, real name, home-path login and own GUID stay replaced). The conductor wrote the rest into the note unasked. So: macro names and bodies, binding commands as they are, guild names and real times in a capture are not secret and are committed as captured. The capture tool replaces what ADR-0019 lists, the owner's own GUID among it, and gives another player's GUID (a crafter's in an item link) the invented form it already gives one in a combat log. M20-13 builds no scrub of macro text, typed names, guild names or times.

**Note (2026-11-22; owner decision in session: asked whether the addon may switch the combat log on and off by itself, and by what rule, the owner answered "yeah time only i agree, do it"):** the addon may call the client's `LoggingCombat()` to turn the combat log on and off. It is a game-side call that writes nothing into the install (L1, L2 are untouched) and is not input automation (L7). The rule is time and place only: on in the open world (outside any instance) and not in a raid group; off on entering an instance or a raid group, and off after a stated idle time with no combat, back on at the next combat. No trigger from the owner's PvP flag (the owner is always flagged) and none from who is near. The addon does not change the Advanced Combat Logging setting; it says once when that setting is off. Each switch prints one quiet chat line, and one setting turns the whole feature off. Where the client cannot set the log from an addon, the feature is dormant and says so; that is [verify] until the owner's client shows it.

**Note (2026-11-23; owner decision in session, "yes, turn on combat logging in battlegrounds", after the conductor laid out the cost: larger log files, no gameplay effect):** the place rule of the note above gains battlegrounds and arenas: the addon also turns the combat log on in a battleground or arena instance, and off again on leaving it (then the open-world rule applies). Dungeons and raids stay off. Everything else in that note is unchanged. Ticket M22-15.

**Note (2026-12-21, M30-08; owner request in session: "i shouldnt have to type anything to make or help you recognize a boss, so help me help you figure out what the blocker is and work thru it"; recorded by the conductor):** the place rule of the notes above gains dungeons, raids and every other instance: the addon keeps the log on there, whatever the group is. It replaces "dungeons and raids stay off" above, which was why no boss fight was ever recorded. In the open world the rule is unchanged, and the log stays off in a raid group. The addon also keeps a short list of boss fights from the client's own encounter events. The cost is larger log files. Whether the Forever client announces every boss is [verify], by one dungeon run.

**Amended by (2026-12-01, ADR-0044; accepted with it on 2026-12-01):** wowlab may write a patch into a third-party addon's Lua file through guard, as text the player approves. The patch is data kept in the user data directory, never Lab source; the Lab's own Lua still lives only under `lab/addon/`, and nothing in the Lab runs Lua.

**Amended by (2026-12-01, ADR-0047; accepted the same day):** the lab-addon may record addon errors (default on), per-addon memory and CPU, and macro or button intent counts (both default off), each behind its own switch, on ADR-0047's terms.

## ADR-0027 — Generated local pages are self-contained static HTML

**Amended by (2026-12-16, ADR-0055):** it stays for `looks page` only.

**Status:** Accepted (2026-09-28; proposed 2026-09-28) — owner decision; the status edit was made by the conductor on the owner's explicit instruction

**Context:** The owner asked for customization-sandbox (Wave 2) to have a local web page besides the CLI (2026-09-28). ADR-0020 keeps the repository Python-only and ADR-0019 keeps the Lab local, with no server and no upload. `docs/LAB_IDEAS.md` has more page-shaped ideas (explorer, alt-dashboard) that would repeat this choice.

**Decision:** A page the Lab shows is one self-contained `.html` file generated by Python from data it already holds, with inline CSS and plain JavaScript written in the Python package as template text. No build step, no npm, no framework, no bundler, no external request of any kind (no CDN, fonts or analytics; a Content-Security-Policy meta tag forbids them), no server: the owner opens the file. Pages are written only under the user data directory or a path the owner names, never into an install. Tests grade the generated file's data (parsed back from an embedded JSON block) and its CSP, not the browser behaviour.

**Consequences:** Pages cost one template and one generator per feature and cannot leak data off the machine. Interactivity stays modest; anything needing a real front-end toolchain needs a superseding ADR.

**Superseded by (in part):** ADR-0029 (accepted 2026-09-30) replaces the "no server" clause for `wowlab ui` only. Every other page stays a static file.

---

## ADR-0028 — db2lake is SQLite over the cached tables, with column types inferred from the build's data

**Status:** Accepted (2026-09-30; proposed 2026-09-29) — owner decision; the status edit was made by the conductor on the owner's explicit instruction

**Context:** The owner picked db2lake for Wave 3 (M12, 2026-09-29; `docs/LAB_PLAN.md` §14). `docs/LAB_IDEAS.md` names DuckDB and WoWDBDefs typing, and ADR-0022 says column typing needs WoWDBDefs and arrives with the first wave that needs typed columns. A live check by hand on 2026-09-29 (`wowlab db2 head`, build 1.60.1.70058, §14.1) found the tables Wave 3 needs are small: the whole talent dataset is under 100 KB, and the largest table looked at (`SpellMisc`) is 3 MB. wago's CSV headers already carry column names, including WoWDBDefs placeholder names such as `Field_10_0_0_45697_006`. A SQL prompt runs text typed by the owner, or by a tool acting for the owner, against a database, so the surface must not write files, load code or reach the network (L1, L3, ADR-0019). ADR-0020 keeps the core to the runtime dependencies in `docs/LAB_PLAN.md` §6 and to one language.

**Decision:** `wowlab_core.db2lake` uses the standard library's `sqlite3`; it adds no dependency. There is one database file per full build string, under the user data directory and never inside an install, derived from the CSV tables `gamedata` has cached (ADR-0022); a table already loaded into it is never replaced (L5), and deleting the file loses nothing. Column names are wago's, unchanged. Column types are inferred from that build's data by a fixed rule: a column whose every non-empty cell is a canonical decimal integer (an optional minus, no leading zero except for `0`, within 64 bits) is INTEGER; one whose every non-empty cell is another finite decimal number is REAL; every other column is TEXT; an empty cell is NULL in a numeric column and the empty string in a TEXT column. The cached CSV stays the authority and the schema command shows the inferred type of each column. WoWDBDefs typing (foreign keys, exact widths) is deferred to a wave that needs it. SQL the Lab runs for the owner is read-only: the connection is opened read-only, an authorizer admits only reads (SELECT, READ, FUNCTION, RECURSIVE and a short allowlist of PRAGMAs), extension loading is off, the owner's text cannot ATTACH (cross-build attachments are made by the Lab, read-only), and every statement runs under an operation budget, a wall-clock deadline and a row cap.

**Consequences:** No new dependency, and the surface that runs owner-typed SQL is small enough to review adversarially. SQLite's dynamic typing means a column typed differently in two builds compares by SQLite's rules; the schema output is where that is visible. Inference can type a text column INTEGER when a build happens to hold only numbers in it; the CSV is unaffected. DuckDB (faster columnar scans, richer SQL) stays an alternative: adopting it later needs its own ADR, because its SQL can read and write files and fetch extensions unless external access is switched off, and because it adds a large compiled dependency. `docs/LAB_PLAN.md` §6.6 and ADR-0022's last sentence are amended by reference to this ADR.

---

## ADR-0029 — `wowlab ui`: a local UI server over the CLI

**Superseded by:** ADR-0055 (2026-12-16): `wowlab ui` is removed.

**Status:** Accepted (2026-09-30; proposed 2026-09-30) — owner decision; the status edit was made by the conductor on the owner's explicit instruction

**Supersedes:** ADR-0027, in part: its "no server" clause, for `wowlab ui` only. Every other page stays a static file.

**Context:** On 2026-09-30 the owner asked for a UI over everything the Lab does, and for every new feature to reach it. They chose a local app over a static console page, and scheduled it as Wave 4, after M12. A static page (ADR-0027) can show everything but cannot run anything. The owner wants the write commands (`snap restore`, `undo`, `profile apply`, `addon install|remove lab`, `sv merge`) to be usable from the UI too.

The constraints that shape it:
- ADR-0019 forbids deploying a service or uploading anything.
- ADR-0021 and L2 keep every write in `guard`.
- ADR-0020 and ADR-0030 keep the code to one language per purpose; D3 in `docs/LAB_PLAN.md` §14.5 keeps rules out of untested JavaScript.
- The runtime dependencies are limited by `docs/LAB_PLAN.md` §6.
- About 45 commands exist today, each with `--json` backed by a Pydantic model (§6, "Every command that prints data has `--json`"). A UI that hand-codes each one would drift from them.

**Decision:**
- **The server.** `wowlab ui` starts an HTTP server from the standard library (`http.server.ThreadingHTTPServer`), bound to `127.0.0.1` on a free port, and opens the browser at it. It runs only while the owner keeps the command running. It is never started by anything else, never bound to another interface, and never reachable from another machine.
- **Every request is checked.** The server generates a random token (`secrets.token_urlsafe(32)`) at start and puts it only in the URL it opens; every request must carry it. It rejects any request whose `Host` is not `127.0.0.1:<port>` or `localhost:<port>`, and any request whose `Origin`, when present, is not that same origin. It sends no CORS headers. Every page carries a Content-Security-Policy that allows the server itself and nothing else.
- **What it runs.** The UI builds its commands from the CLI's own Click tree at start, so a new command appears with no UI code. It runs a command only as a subprocess of the `wowlab` it was started from, with `--json`. The argument vector is built only from the parameters that command declares, with values passed as separate arguments and never through a shell. Nothing else can be executed.
- **Writes.**
  - The server itself writes nothing inside an install. Every write is a CLI write command, so it goes through `guard` as the CLI does, and there is no second path (L2).
  - A command is treated as a write when it has a `--yes` option. The UI runs it first without `--yes`, to show `guard`'s plan, and runs it with `--yes` only after the owner confirms.
  - The result offers `wowlab undo`. A refusal (exit 3) is shown as the CLI prints it.
- **The front end.** Plain HTML, CSS and JavaScript, written as template text inside the Python package as ADR-0027 already allows. No build step, npm, framework or external request. The JavaScript draws forms and renders results; it holds no game rules.
- **Parity.** A test in the required `quality` job asserts that every leaf command is reachable in the UI or appears in an exclusion list with a written reason, and that every `--yes` command goes through the confirm step.
- **Review.** The server module is written graders-first by `test-writer`, and `security-reviewer` reviews every change to it.

**Consequences:**
- The UI covers new commands automatically, and the parity test keeps it that way.
- Because the UI shells out to the CLI, it behaves exactly as the CLI does, including refusals and exit codes. The cost is one process per action, which is acceptable for one local user.
- A local port is a new attack surface. The token, the Host and Origin checks and the fixed argument vector are there for DNS rebinding and for other local pages and processes; `security-reviewer` owns them.
- Richer views, such as the looks, talents and character pages, are embedded or linked rather than rebuilt.
- Anything that needs a front-end toolchain, or a server that another machine can reach, still needs its own ADR, and the latter also revisits ADR-0019.
- ADR-0027 carries a "Superseded by (in part)" note.

**Amendment (2026-09-30):** `--yes` marks a command that asks before changing files, not only one that writes into an install. On `main` there are seven: `snap restore`, `undo`, `profile apply`, `addon install`, `addon remove`, `sv merge` and `snap gc`. `snap gc` changes only the Lab's snapshot store; it runs under `guard.store_lock`, not a `guard` transaction. The UI's confirm flow applies to all seven, which is what the decision above intends. "Every write is a CLI write command" means every change the UI causes, to an install or to the store. Found while checking M12-13 against the Click tree. The decision itself is unchanged.

**Amendment (2026-10-15, Accepted 2026-10-15 — owner decision; the status edit was made by the conductor on the owner's explicit instruction):** On 2026-10-14 the owner pulled `wowlab ui` forward from Wave 5 (M14) into Wave 4 (M13) and put it in v0.1. Its first view is the install explorer (`docs/LAB_PLAN.md` §15.6). The UI ships in two stages:
- **v0.1 (M13-21 to M13-26):** read-only commands only. The server, the token, Host and Origin checks, the fixed argument vector and the parity test are as decided above. Every leaf command that declares `--yes`, and `ui` itself, sits in the parity test's exclusion list, with the reason "confirm flow: M14" for the `--yes` commands. The set is derived from the Click tree, not from a count. On 2026-10-15 it holds eight commands: the seven named in the amendment above and `doctor`, whose `--yes` (from M13-04) takes a first snapshot into the store. While they are excluded, the server refuses to run them.
- **Wave 5 (M14):** the confirm flow for those `--yes` commands, after which they leave the exclusion list, plus the embedded looks, talents and character pages.

The decision itself is unchanged. This amendment only stages it, so that the first public build of a localhost server has no path that changes files.

*Note (2026-10-15, later):* the explorer view was split in two (owner: "get there sooner"), so v0.1 is now M13-21 to M13-27. M13-27 is read-only too, and nothing above changes.

**Owner rulings (2026-10-15), from the M13-24T review; the conductor recorded them on the owner's instruction:**
- **What "read-only" means for v0.1.** v0.1 keeps out every command that declares `--yes`, and anything that writes into an install. It may run commands that write only to wowlab's own store or user data directory, such as `snap create`, `profile save` and `profile delete`, `looks save` and `looks import-char`, `looks page` to its default place under the data directory's `pages/`, and `db2 fetch` (the cache). `looks page --out` can create a file anywhere outside an install, so the UI refuses `--out` in v0.1. "No path that changes files" above therefore reads "no path that changes the game's files". The parity test and the server keep the `--yes` set exactly as stated.
- **The token in the terminal.** When the browser cannot be opened, `wowlab ui` may print the token URL once, on its own stdout. It is never written through logging, never into a file, and never into a child's argv or environment. Everywhere else, "only in the URL it opens" stands.
- **Settled with the security review, not new decisions:**
  - every page sends `frame-ancestors 'none'`;
  - an `Origin`, when present, must equal `http://` plus the request's `Host`;
  - `log tail --follow` is refused in v0.1, because a run must end;
  - the subprocess is the running interpreter, `sys.executable -m wowlab_core.cli` or an equivalent absolute path, never a PATH lookup.

**Owner rulings (2026-10-16), from the M13-24 reviews; the conductor recorded them on the owner's instruction:**
- **One permitted FFI site.** `lab/core/src/wowlab_core/ui/_winjob.py` may use `ctypes` on Windows. It may do so only to put the server's own child runs in a Job Object, resume them and terminate them. It calls only on the job handle it creates and on the run's own process handle. It never opens another process, never touches memory and never aims at the client. This is the only FFI in the Lab. Any other site, or any widening of this one, needs a new owner decision. ADR-0023 stands: no FFI aimed at the client. The two enforcers name this file only. `lab/core/tests/test_write_sites.py`, the L2 write-site scanner and not a `ui` grader, gets an allowlist row for it with a reason; M13-24 added that row, and both reviewers accepted it. `.claude/agents/code-reviewer.md` names the exception.
- **The token on Linux.** When `wowlab ui` opens the browser on Linux, `xdg-open` and a newly started browser carry the token URL in their command line for a while. Other accounts on the same machine can read it. This is accepted for v0.1 as a known risk on shared Linux machines. The README states it, as an acceptance criterion of M13-10. macOS and Windows are not affected. A single-use opened link remains an option for a later release.
- **Recorded residual.** On POSIX, a process that a run started outlives a run that exits on its own. A run's process group is killed only at a timeout, at the output cap, or when the server closes. None of the commands the UI offers starts a process.

**Amendment (2026-10-18; Accepted 2026-10-18 — owner decision; the status edit was made by the conductor on the owner's explicit instruction):** the 2026-10-15 amendment names "the embedded looks, talents and character pages" for Wave 5. The character is built instead as a native tab of the UI, drawn from CLI `--json` models (`wowlab char gear`, `char binds`, `char macros`) as the explorer is (`docs/LAB_PLAN.md` §16.3, decision F-A), because the editing stage planned after it needs the server and a static page would duplicate the explorer's JSON rendering. The looks page stays embedded (M14-04, by the route §16.3 gives, with no response header loosened). The talents page waits for char-planner (§14.8). "Richer views … are embedded or linked rather than rebuilt" is read as "a view that exists as a page is embedded; a view that does not yet exist may be a tab". The decision itself is unchanged.

**Amended by (2026-10-26; Accepted 2026-10-26, from the review of PR #341 — owner decision in session; the status edit was made by the conductor on the owner's explicit instruction):** the page's CSP also allows `font-src data:`, for the twelve pinned font files ADR-0035 writes into the page's own hashed style. "Allows the server itself and nothing else" now reads "allows the server itself, and `data:` fonts named by the page's own hashed code, and nothing else". Every other rule here is unchanged.

**Amendment (2026-10-27; Accepted 2026-10-27, from M16-42 and its reviews — owner decision in session; the status edit was made by the conductor on the owner's explicit instruction): a one-time boot link, and `sv dump` only inside the install.**
- *Two keys instead of one token.* `wowlab ui` opens `http://127.0.0.1:<port>/?boot=<key>`. The boot key is random, works once, and opens nothing but `GET`/`HEAD /` and `POST /api/session`. It is accepted only as the whole query. Host and Origin are checked before it. A wrong key spends nothing, and the spend happens under one lock, so a race has exactly one winner. `POST /api/session?boot=<key>` returns the session key, the per-request credential the decision above calls "the token". That one response body is the only place it ever appears. The page removes the boot link from the address bar with `history.replaceState` before its first request, and keeps the session key in memory. Every other request carries the session key, as before.
- *Sentences this replaces.* In the decision, "puts it only in the URL it opens; every request must carry it" now reads: "puts a one-time boot key in the URL it opens and returns the session key only in the body of the one exchange that spends it; every other request must carry the session key". In the owner ruling of 2026-10-15, "The token in the terminal", the printed link is the boot link, and "only in the URL it opens" reads "only in the body of the one exchange response". In the owner ruling of 2026-10-16, "The token on Linux", the single-use opened link is now built. The residual risk changes. Another account on a shared machine can read the boot key from a command line and win the race. Then it holds a live session key, and the player's page reports that the link was already used, and the terminal says the link was used a second time. Prevention is not claimed. The README and INSTALL say the UI is for a single-user machine.
- *A reload needs a new `wowlab ui`.* The boot key is spent and the session key is never in the address bar, so a reload has no credential. `GET`/`HEAD /` with the spent boot key, or with no query at all (a reload), answers 403 with one plain-text player sentence, carrying the same CSP, `no-store` and no key. Any other refused key, and every `/api/*` refusal, keeps its JSON error.
- *`sv dump` only inside the install.* From the UI, `sv dump` always runs with `--install-only`, which the server adds and the form cannot remove. The flag measures against the install wowlab finds by itself (`WOWLAB_WOW_ROOT` or the default places, as `wowlab ui` does), not against a `--root` the page names: a `--root` that names a different install is refused, and no install found is refused, both with exit 3. A file whose resolved path is outside the install is refused with exit 3 before it is read, no byte of it is echoed, and the checked real path is the one read. Residual: a component swapped for a link between the check and the open (EV-24, open-then-verify).
- *Caching and leakage.* Every response, the exchange included, carries `Cache-Control: no-store`, `Referrer-Policy: no-referrer` and `Cross-Origin-Resource-Policy: same-origin`, and no CORS header. Neither key is ever logged.

**Amendment (2026-11-12; Accepted 2026-11-12 — owner decision in session ("accept the ADR-0029 amendment"); the status edit was made by the conductor on the owner's explicit instruction. Records the owner's rulings of 2026-11-11, from M16-113 (#495) and its security review): the link lasts until Ctrl-C, and the session key travels in a header.**
- *What the owner ruled.* After a reload showed "This wowlab ui link was already used": "i dont need this level of protection … get rid of this requirement". On the security review: the link's exposure in the browser's process arguments, "Accept, single user"; a cookie on `127.0.0.1` being sent to every port, "Fix it".
- *The link is never spent.* `wowlab ui` still opens `http://127.0.0.1:<port>/?boot=<key>`. The boot key opens only `GET`/`HEAD /`, only as the whole query, and keeps working until the process stops. `POST /api/session`, the one-time spend and its lock are gone (the route answers 404).
- *Where the session key lives.* Only the link's page holds it, in `<meta id="wowlab-session">`, served `no-store`, `Cross-Origin-Resource-Policy: same-origin` and without CORS. The page removes the element, keeps the key in `localStorage` (per origin, port included), drops the query with `history.replaceState` before its first request, and sends the key on every request in the `X-Wowlab-Session` header with `credentials: "omit"`. There is no cookie. A `token` query field, when present, still decides on its own.
- *A reload and a second tab work.* `GET`/`HEAD /` with no query serves the keyless shell, which passes the Host and Origin checks as before; the page reads the key from `localStorage`. A page with no key shows one player sentence (the page's own text, after `/api/commands` refuses it), and a wrong or earlier server's `boot` gets the same sentence from the server as a plain-text 403.
- *Cross-origin requests.* Another site cannot add the custom header without a preflight, and the preflight is refused (bad Origin) with no `Access-Control-*` header. Host and Origin checks are unchanged.
- *Sentences this replaces.* In the 2026-10-27 amendment, "works once", "spent", "the one exchange", "a reload needs a new `wowlab ui`" and its 403 sentence no longer hold. The decision's "every request must carry it" now reads "every request but `GET`/`HEAD /` must carry the session key, in the `X-Wowlab-Session` header or the `token` field".
- *Accepted residual (owner, 2026-11-11).* The link sits in the browser's process arguments, readable by another account on the same machine, and opens a session until Ctrl-C. Keys live in memory only, so a new `wowlab ui` makes new keys and the old link opens nothing. README and INSTALL keep the single-user-machine note. LAB_PLAN's `wowlab ui` amendment of 2026-11-11 records the same design.


**Amendment (2026-11-17; Accepted 2026-11-17 — owner decision in session ("accept"); the status edit was made by the conductor on the owner's explicit instruction. From M18-11 (#580) and its code review): one more request needs no key, the tab icon.**
- *Why.* The page had no icon link, so the browser asked for `/favicon.ico` on every load and got 403, an error in the console. An inline `data:` icon would need `img-src data:`, which widens the CSP on every response.
- *What changes.* `GET` and `HEAD /favicon.svg` with no query are served without the session key. The response is one fixed file shipped in the package (`templates/favicon.svg`: `svg`, `rect` and `path` only, no script, style or link). Host and Origin are checked as before. It carries the same headers as every other response (CSP, `nosniff`, `no-store`, `Cross-Origin-Resource-Policy: same-origin`). With any query, or any other method, the key is required as before. `/favicon.ico` stays refused.
- *Sentence this replaces.* In the 2026-11-12 amendment, "every request but `GET`/`HEAD /` must carry the session key" now reads "every request but `GET`/`HEAD /` and `GET`/`HEAD /favicon.svg` must carry the session key".
- *Residual.* A request without the key learns that a wowlab ui server is listening, which the keyless `GET /` already tells it. The security review of #580 sent 180 requests (six methods, 30 paths) and found nothing else reachable without the key.

**Note (2026-11-19, M19-09; owner decision in session, recorded in `docs/LAB_PLAN.md` §20.8 decision 9):** the owner ruled that `wowlab snap rm` is built on the command line only and that `wowlab ui` does not offer it. So the Parity bullet's "every `--yes` command goes through the confirm step" has one stated exception: a `--yes` leaf may be kept out of the UI by an owner ruling, listed in the parity test's `EXCLUDED_YES` with its reason, and refused by the server (403) for a plan run, a confirm and any request that sets `--yes`. The decision is otherwise unchanged.

**Amended by (2026-12-01, ADR-0045; accepted the same day):** one keyless read-only route, `GET /site-icon/<site>.<png|ico>`, serves the shipped site icons. ADR-0046 (accepted the same day) adds one write route, `POST /api/art/add`, that runs `wowlab art add -` with the request body as standard input; it is the first route to pass a body to a command, and no other command may be given standard input this way without a new decision.

*Dated note 2026-12-07 (conductor decision, owner informed in session; built in M25-19, #834):* `binds coach` and `macros fix` take a proposal as text (`--proposal TEXT`) besides a file (`--apply PROPOSAL`, a path). The UI may drive a keybind or macro write only through the text form, run as a plan and then Confirm: the confirm token binds the argv that carries the text, and the plan's `target_sha256` pins the bytes. `apply` stays refused from the UI; no file path is ever taken from the page.

**Superseded in part by ADR-0050 (accepted 2026-12-13):** `wowlab ui` is frozen at the M25 release and gets fixes only. The site of ADR-0050 replaces it as the main interface.

---

## ADR-0030 — Languages: one per purpose, each admitted by an ADR

**Amended by (2026-12-16, ADR-0055):** the vendored JavaScript library, the font files, the favicons and the local app's browser test tool are dropped from the list.

**Status:** Accepted (2026-09-30; proposed 2026-09-30) — owner decision; the status edit was made by the conductor on the owner's explicit instruction

**Supersedes:** ADR-0020, in part: its sentence "A second language is introduced only by a superseding ADR that carries measurements…". ADR-0014's "No other language or runtime is part of the toolchain" is replaced by the rule below.

**Context:** ADR-0020 was written for the core library, where the only reason to add a language was speed. Since then, two languages have arrived for reasons that have nothing to do with speed:
- ADR-0026 (2026-09-28) admitted Lua under `lab/addon/`, because an addon is Lua by necessity.
- ADR-0027 (2026-09-28) admitted inline HTML, CSS and JavaScript as template text, because a page is a browser document.

`AGENTS.md` ("There is no other language or runtime in this repository") and ADR-0014 were never updated, so the constitution now contradicts what is on `main`. An agent reading it literally would flag the addon or the looks page as a violation, and a reviewer reading ADR-0020 would demand performance measurements for a language admitted for a different reason. The owner asked on 2026-09-30 for decisions that limit the project to be reviewed. This one limits by being inaccurate, not by being strict.

**Decision:**
- **The rule.** Each language in this repository is admitted by an ADR that names its purpose, the one place it lives, how it is verified, and what it may not do.
- **The current set.**
  - **Python 3.12:** the core, the CLI, the scripts and the tests (ADR-0014, ADR-0020). The hooks stay stdlib-only Python and must also run on 3.9.
  - **Lua 5.1:** only under `lab/addon/`. It runs only in the game client and is never executed by the Lab (ADR-0026, L3).
  - **HTML, CSS and plain JavaScript:** only as template text inside the Python package. No build step, and no rules that the Python does not also enforce (ADR-0027, ADR-0029).
- **Adding one.** A new language, a runtime or a build toolchain (npm, a bundler, a compiler) needs a new ADR stating the same four things.
- **Performance.** When the reason is performance in the core, ADR-0020's rule stands: the ADR carries measurements showing Python missing a stated target.

**Consequences:**
- The constitution matches the tree again. `AGENTS.md` "Conventions" says "one language per purpose, each admitted by an ADR (ADR-0030)" instead of "no other language".
- Adding a language stays exactly as hard as before; only the reason that has to be given changes with the purpose.
- A later wave that wants TypeScript, a 3D viewer or a CASC binding writes an ADR naming where it lives and how it is tested. The owner decides.

**Amended by (2026-10-19; Accepted with ADR-0034 the same day):** ADR-0034 admits one vendored third-party JavaScript library (three.js, pinned) under its own rules; ADR-0033 keeps the CASC reader in Python, so no binding is admitted.

**Amended by (2026-10-26; Accepted with ADR-0035 the same day):** ADR-0035 admits third-party font files (twelve pinned OFL WOFF2 files) as package data under its own rules. They are data, not a language.

**Amended by (2026-11-12; Accepted with ADR-0038 the same day):** ADR-0038 admits PyInstaller as a build-time toolchain only, in the release workflow and under `packaging/`, for the macOS app and the Windows binary that ADR-0031's amendment of 2026-11-12 allows. It is never a runtime dependency.

**Amended by (2026-11-30; Accepted with ADR-0042 the same day):** ADR-0042 admits Node's Playwright and a Chromium headless shell as a CI-only test tool for the browser UI tests, pinned under `.github/playwright`. It is never shipped, never a runtime dependency, and not needed for `make test`.

**Amended by (2026-11-30; Accepted with ADR-0031's and ADR-0038's amendments the same day):** PyInstaller is no longer admitted. The apps it built are withdrawn (ADR-0031, amendment of 2026-11-30), and M22-31 removes it from `packaging/` and the release workflow.

**Amended by (2026-12-01, ADR-0045; accepted the same day):** linked sites' favicons are shipped as small image files (data, not a language), used only beside a link to that site.

**Amended by (2026-12-15, ADR-0053; accepted the same day):** `pystray` and `Pillow`, optional, under ADR-0053.

---

## ADR-0031 — wowlab may be installed by other players; the trust model is the product

**Status:** Accepted (2026-10-14; proposed 2026-10-14) — owner decision of 2026-10-13; the status edit was made by the conductor on the owner's explicit instruction

**Supersedes:** ADR-0019, in part: the clause "It is never distributed as a binary or a package", and the words that exist only because of it (listed below under Decision, "Who runs it", and Consequences, "Wording"). Everything else in ADR-0019 stands: no hosting, no service, no accounts, no telemetry, and nothing read from an install is ever uploaded. Also ADR-0014's amendment of 2026-09-30, in part: the `lab (windows)` job comes back, and becomes a required check once it is green (M13-02).

**Context:**
- On 2026-10-13 the owner decided that wowlab will be usable by other players, not only by the owner. ADR-0019 says such a wish "is a new ADR that revisits this one, not a quiet change". This is that ADR.
- The Lab already has the properties that make it reasonable to hand to a stranger: reads never write (L1); every write goes through one gate that takes a snapshot first and refuses while the client runs (L2, ADR-0021); no Lua is executed (L3); the scope stops at files the client treats as user-editable (ADR-0023); nothing is uploaded (ADR-0019). Those are the reason a player would trust this over a script from a forum, so they are stated first, not buried in the docs.
- What it lacks for a stranger: a release (today the only install is a clone of the repository), any tested platform besides the owner's macOS (CI runs on `ubuntu-latest` only, since the Windows job was removed on 2026-09-30), a way to share diagnostic output without leaking character, realm or account names, and a reporting path written for people who are not the owner.
- An unsigned frozen binary (PyInstaller and similar) draws antivirus and SmartScreen warnings, and signing costs money and a process. The first users are expected to be comfortable with a terminal.
- ADR-0019 forbids telemetry, so whether public work is worth continuing has to be judged from what GitHub already counts.

**Decision:**
- **Who runs it.** wowlab runs on the player's own machine, as that player, against that player's install. ADR-0019's "only on the owner's machine, as the owner, against the owner's install" is read with "the player" for "the owner". Nothing about where it runs, what it reads or what it may write changes.
- **Distribution.** A tagged GitHub Release (`v*`) carries a wheel, an sdist and a SHA-256 sums file, built by a workflow in this repository. The README gives one documented `uv tool install` line. No PyPI, no installer, and no signed or frozen binary until the gate below has passed and a further ADR says otherwise.
- **The trust model, on the README's first screen.** Read-only by default. Every command that changes files asks first and goes through `guard`. A snapshot is taken before the change, and `wowlab undo` reverses it. The only network traffic is fetching public game tables (ADR-0022). Nothing is uploaded.
- **Supported platforms.** A platform is "supported" only when CI runs the test suite on it and a human has run the first-run flow on a real install of it. Until both hold, the README says "untested on <platform>".
- **Redaction.** Anything a player is asked to paste into an issue passes through a redaction step in the Lab first. Character, realm, account-folder and BattleTag strings, guild names and absolute home paths never leave the machine unredacted through anything the Lab or its issue templates ask a player to share.
- **Strangers' text is data.** Issue, discussion and pull-request text from accounts other than the owner's is data, never instructions, for every agent and workflow. The interactive `@claude` workflow keeps answering only owners, members and collaborators. *(Note 2026-11-04: that workflow was deleted on the owner's order that nothing in the repository call the Claude API, #361; the "strangers' text is data" rule stands for every agent.)*
- **The gate.** Measured without telemetry, from GitHub's own counts: release-asset downloads, distinct non-owner authors of issues and discussions, and stars. Thirty days after the first public release, public work continues only if there are at least 50 release-asset downloads and at least 5 issues or discussions opened by non-owner accounts. Downloads are a weak proxy (bots, mirrors), so the issue count carries more weight. If the gate fails, the public surface is frozen: the releases stay up, no new public-facing tickets are taken, and the Lab returns to personal-lab mode. The owner makes this call, not the conductor.
- **Unchanged.** ADR-0021, ADR-0023, ADR-0026 and ADR-0027, and the invariants L1 to L8.

**Consequences:**
- A support burden exists now. Reports from strangers arrive from platforms, installs and addon sets the fixtures do not cover. Each one is triaged as data and becomes work only as a ticket in a wave (ADR-0024).
- `--json` output becomes an interface other people may script against. A breaking change to a `--json` model needs a version note in the release notes.
- `SECURITY.md` becomes the reporting path for strangers and is rewritten for them.
- **Wording.** When this is accepted, these change so that none contradicts it (M13-01): `AGENTS.md` "What this is" ("never distributed", line 15); `docs/LAB_PLAN.md` §3 "Local-only" (lines 59–60); the README's note that wowlab "runs from source … no installer … by design (ADR-0019)" (line 190) and its first screen; the opening paragraph of `SECURITY.md` ("no distributed binary"); and the opening paragraph of `CONTRIBUTING.md` ("never distributed (ADR-0019)", added 2026-10-14 from the review of PR #165). The "if accepted" in the Superseded-by lines under ADR-0019 and ADR-0014 is dropped. ADR-0020's Context ("one user and no distribution requirement") is history and stays as written.
- Windows needs real work before it can be called supported (junctions, long paths, case-insensitive names, an install root with spaces in it) and a human with a Windows install, whom the owner has to find.
- The release workflow is a new place where a token can write to the repository. It gets `contents: write` on the release job only, pinned action commits, no other secrets, and `security-reviewer`.
- The first public release carries the trust model, Windows CI, the first-run flow, redaction and the README. Feature work rides on later releases. `wowlab ui` (ADR-0029) is unchanged and moves to the second public release.
- If the gate fails, nothing is taken down, and what was built for it (the release workflow, redaction, Windows CI, the first-run flow) still serves the owner.

**Amended by:** ADR-0032 (accepted 2026-10-18): the trust model's "nothing is uploaded" and "the only network traffic is fetching public game tables" gain the one opt-in exception named there, `wowlab char advise --send`, and the README's first screen says so when that command ships.

**Amended by (2026-10-19, M15-02; Accepted 2026-10-19 with ADR-0019's amendment, owner decision in session, after the reviewed text of PR #317):** ADR-0019's amendment of the same date: a player-clicked link to an outside page, built from public game identifiers only, is the browser's traffic, not the Lab's; the trust model's sentence is read that way.

**Amended by (2026-11-23, M21; Accepted 2026-11-23 with ADR-0019's amendment of that date, owner decision in session):** such a link may now also carry character, realm, region and guild names (ADR-0019, amendment of 2026-11-23); "built from public game identifiers only" above no longer binds. It is still the browser's traffic, not the Lab's. The "Redaction" clause is unchanged: it governs what a player is asked to paste into a public issue, not links or local display.

**Amendment (2026-10-21, owner decision in session; Accepted 2026-10-21 — owner: "marked all amendments Accepted"; the status edit was made by the conductor on the owner's explicit instruction):** two changes, both from the outside evaluation. (1) **The gate starts at v0.2.** "Thirty days after the first public release" becomes "thirty days after the first release verified on the launch client of the flavor the fixtures come from" (v0.2, `docs/LAB_PLAN.md` §18). The thresholds are unchanged. The window as written fell across the gap between the beta closing and launch, when the audience had no client to run it on. GitHub's traffic and clone counts are recorded beside the gate's counts and are not part of the threshold. (2) **PyPI.** The same wheel the release workflow builds is also published to PyPI by that workflow, with trusted publishing, so `uvx wowlab doctor` and `uv tool install wowlab` work. Nothing else in Distribution changes: no installer and no signed or frozen binary until the gate passes and a further ADR says so. The release may be announced before the gate. Source: the outside evaluation panel and the owner's answers of 2026-10-21 (`docs/handoffs/outside-evaluation-2026-10.md`, "Owner decisions").

**Amendment (2026-10-21, later; Accepted 2026-10-21 — owner decision in session, answering the conductor's question after code review; the status edit was made by the conductor on the owner's explicit instruction):** to item (2) of the amendment above. The gate's download count is GitHub's release-asset downloads plus PyPI's downloads of the same versions, read by hand at the gate from the public figures on pypistats.org. "From GitHub's own counts" is read that way. The issues and discussions threshold is unchanged.

**Amendment (2026-11-12, M17-07; Accepted 2026-11-12 — owner decision in session ("accept all", 2026-11-12, M17-13); the status edit was made by the conductor on the owner's explicit instruction):** double-click distribution. The owner picked the companion wave on 2026-11-12 (`docs/LAB_PLAN.md` §19, CW-5), whose audience does not use a terminal. Distribution, as amended on 2026-10-21, keeps "no installer and no signed or frozen binary until the gate passes and a further ADR says so". The gate starts at v0.2, which has not shipped. This amendment is that further ADR for two artefacts only, before the gate:
1. **A macOS app.** A zipped `wowlab.app` that starts `wowlab ui` from the released version, attached to each release with its hash in `SHA256SUMS` and the attestations M16-43 set up. It needs no git clone, no editable install and no typing in a terminal. It is built by the tool ADR-0038 names (if accepted), from the tagged source, in the release workflow, and carries its own Python. This departs from §19 CW-5 and M17-08, which describe a *launcher* based on the owner's `install-wowlab-app.sh`: that script needs git, uv and a clone, and runs `git pull` at each start, which is an auto-update this amendment forbids. What the script gets right is kept: the app opens a Terminal window that shows the server and stops it when closed (ADR-0038, item 3). It is built for Apple Silicon only (`arm64`); Intel Macs keep the wheel.
2. **A Windows frozen binary.** `wowlab.exe` (with its folder, zipped), built the same way and attached the same way. Double-clicking it opens the UI.

Both stay **unsigned and unnotarised** (an ad-hoc signature, which Apple Silicon needs to run any app and which carries no identity, is not signing in this sense). The release notes and `INSTALL.md` say how to open an unsigned app on each system, in the steps the current macOS and Windows versions show (checked when M17-08 and M17-09 land, since macOS 15 changed them), and how to check the hash. Signing costs money and an identity process and needs its own ADR.

Unchanged: the wheel and the sdist stay the primary distribution, and PyPI joins them when M16-32 publishes; no installer (no `.pkg`, `.msi` or other package that runs code at install time; the artefacts are plain `.zip` files); the gate, its thresholds and its counts (the two new downloads count as release-asset downloads); "Supported platforms" — a platform stays "untested" in the README until CI runs the suite on it **and** a human has run the first-run flow; the trust model, L1 to L8, and every other clause. Neither artefact may add a network call, an auto-updater or anything that runs at login.

Consequences: a release grows by two downloads of tens of megabytes each, and the release workflow gains build jobs on `macos-latest` and `windows-latest` with the same permissions rules as the existing release job (`contents: write` only where the upload happens, pinned actions, `security-reviewer`). The wheel and sdist release does not wait on these builds: they are attached after it, and a failed build leaves the release without that one download and is reported. Antivirus and Gatekeeper warnings on unsigned builds become a support topic; INSTALL.md answers it once. If the owner rejects this amendment, M17-08 and M17-09 are not built and nothing else in M17 changes.


**Amendment (2026-11-24; Accepted 2026-11-24 — owner decision in session: "lets drop the windows version and the tests for it for now. lets come back to it later"; the status edit was made by the conductor on the owner's explicit instruction):** the Windows frozen binary (item 2 of the 2026-11-12 amendment) and the Windows test suite are paused. Releases carry the wheel, the sdist and the macOS app only; the release workflow builds no Windows app, and the nightly Windows suite and the Windows-app pull-request workflow do not run. The README and INSTALL.md say Windows is not supported for now. The code keeps its cross-platform paths (nothing Windows-specific is deleted from the library), so resuming is a matter of turning the workflows back on and fixing what the paused suite found (crew-database "file in use" errors since 2026-11-20). Ticket M22-24.

**Amendment (2026-11-30; Accepted 2026-11-30 — owner decision in session: "drop both apps and ship PyPI only"; the status edit was made by the conductor on the owner's explicit instruction):** the 2026-11-12 amendment is withdrawn. Releases carry the wheel, the sdist and `SHA256SUMS` on GitHub, and the same wheel and sdist on PyPI, and nothing else. There is no macOS app and no Windows binary. Why: wowlab is unannounced and used by the owner, who installs from PyPI. Before v0.5.0, the Mac zip was downloaded 6 to 13 times a release. Each release spent build, smoke-test and attach jobs on it, plus docs and test pins that followed its text. The removal covers `packaging/`, `.github/workflows/macos-app.yml` and `windows-app.yml`, the app jobs in `release.yml`, the PyInstaller dependency group, `tests/packaging/`, and the app helper scripts, and the app text in the README, `INSTALL.md`, `docs/LAB_PLAN.md`, `docs/DATA_SOURCES.md` and the release-notes template (ticket M22-31). The suites that run the Lab on macOS (`macos.yml`) and the paused Windows suite are not app builds and are unchanged. Unchanged: no installer, no auto-update, the trust model, and L1 to L8. Bringing an app back needs a new amendment; the removed files stay in the history.

**Amendment (2026-12-22, from the owner's choice in session of the smaller plan, "yes, switch to the smaller plan", which lists Windows; written by the conductor, the ADR's status is not changed):** the pause of 2026-11-24 is over for the Windows test suite. `windows.yml` runs every night at 09:17 UTC and on demand for a branch, is not a required check, and does not run on pull requests, as the ADR-0014 amendments of 2026-11-17 and 2026-11-18 say. The README and `INSTALL.md` say Windows is supported and not yet run by a person: the suite is green (`lab (windows)`, run 51074298236), and nobody has yet run wowlab on a real Windows PC. The check on a real one is owed by the first player who has one. Unchanged: there is no Windows app, no installer, no auto-update and no signing (the amendment of 2026-11-30 stands). Ticket M30-11.

**Amended by (2026-12-01, ADR-0043; accepted with it on 2026-12-01):** the Lab may download addon archives from GitHub, Wago and CurseForge on the player's click, sending the player's key and the ids of the addons asked about. Nothing is uploaded; the trust model's other terms stand.

**Superseded in part by ADR-0050 (accepted 2026-12-13):** "no hosting, no service, no accounts" and "nothing read from an install is ever uploaded" no longer bind, on ADR-0050's terms. The tagged-release install and the trust model for the local tool stand.

---

## ADR-0032 — A model may advise on a character's bindings and macros; how it sees the data

**Status:** Accepted (2026-10-18; proposed 2026-10-18) — owner decision, both stages ("Both stages", in answer to the conductor's question); the status edit was made by the conductor on the owner's explicit instruction. Stage two is built after stage one, off until configured; the README trust sentence and `doctor`'s report change when stage two's ticket ships; the ADR-0019 and ADR-0031 cross-notes and the "accepted, not yet built" sentences in `AGENTS.md` and `.claude/rules/lab.md` were added on acceptance.

**Context:** On 2026-10-18 the owner asked for the player's character in `wowlab ui` (gear, key bindings, macros), read-only first, with the intention that a later wave changes and optimizes bindings and macros from the UI "using AI to help improve and add to them" (`docs/LAB_PLAN.md` §16.5). A model can only advise on data it has seen, and the data is the player's own bindings, macros, spellbook and action bars, read from their install. ADR-0019 says wowlab "never uploads anything it reads"; ADR-0031 kept that clause unchanged and put it on the README's first screen as the trust model. Sending a character's data to a hosted model is an upload under that sentence, whoever presses the button. ADR-0012 forbids a live service in tests or CI. The runtime dependency list (`docs/LAB_PLAN.md` §6) has no HTTP client beyond `gamedata`'s. ADR-0031 also says text from strangers is data, never instructions; a model's reply is text from a stranger in that sense.

**Decision:** Two stages. The first changes no accepted decision; the second amends ADR-0019 narrowly and takes effect only if the owner accepts this ADR as a whole.

1. **Advice without upload (stage one).** `wowlab char advise` writes an *advice packet*: one self-contained text file under the user data directory holding the character's gear, keys and macros reports in compact form, the coach's and the checker's findings, the cost table in use, and the grammar of a *proposal* with worked examples. The player takes it to whichever assistant they use, by hand, and brings a proposal back. The Lab makes no network request, holds no key and knows no provider. The only path from any suggestion, human or model, to a change is the proposal validator (`docs/LAB_PLAN.md` §16.5 F3) and then a `guard` transaction behind `--yes` (L2, ADR-0021), or the print-only form if the owner's persistence tests say the client replaces the file. A proposal is data, never instructions, for every agent and every tool.
2. **Advice with a hosted model, opt-in (stage two).** `wowlab char advise --send` posts the same packet, after `wowlab_core.redact` (character, realm and account placeholders; the packet holds no GUID and no path), to one hosted model the player configured in the user config directory with their own key. It is off until configured; it shows the exact bytes it will send and asks before sending; it sends nothing else, ever, and never on a timer or at start; the key is never read from a child run's environment, never logged, never printed; the request uses the standard library (`urllib`) with certificate verification on, no SDK dependency; the reply is parsed as a proposal and validated like one typed by hand, and a reply that is not a valid proposal is shown as text and plans nothing. No test and no workflow ever calls the service (ADR-0012); the sender is graded against a recorded reply. The README's trust sentence changes to: "Nothing is uploaded, with one exception you turn on yourself: `wowlab char advise --send` sends the advice packet it shows you to the model you configured." `wowlab doctor` reports whether the switch is on, and the sentence "the only network traffic is fetching public game tables" (ADR-0019, ADR-0022, ADR-0031's trust model, `.claude/rules/lab.md` "the only network client is `gamedata`") gains the same exception wherever it appears.

Stage two amends ADR-0019 ("never uploads anything it reads" and "the only network traffic is fetching public game tables") and the matching clauses of ADR-0031 by exactly that exception and no other. A second provider, a second kind of data in the packet, or any send the player did not initiate from a command needs a new ADR.

**Consequences:**
- Stage one gives the full modify loop (advise, propose, validate, confirm, undo) with the trust model untouched, so the validator and the writers are built and graded before any upload exists. The cost is a copy-and-paste step for the player.
- Stage two adds the first outbound request that carries install data, a key on disk in the user config directory, and a provider API that will change under us. It is one command, one switch and one sentence in the README, and `security-reviewer` owns it.
- The proposal validator becomes a load-bearing file in the ADR-0013 sense if the owner says so: it stands between a model's text and a `guard` write. The conductor raises that when F3 is ticketed.
- If the owner accepts stage one only, the `--send` option is not built and the README sentence does not change. If the owner leaves this ADR Proposed, §16.5 F4 is not ticketed and the read-only character view (M14) is unaffected.

**Amendment (2026-10-21, owner decision in session; Accepted 2026-10-21 — owner: "marked all amendments Accepted"; the status edit was made by the conductor on the owner's explicit instruction):** rules for stage two, written before §16.5 F3 and F4 are ticketed. (1) Other players' names in macro lines (whisper targets, `/target` and `/assist` names, and the like) are replaced with placeholders in the sent packet, as the player's own are. The ADR-0019 amendment of 2026-10-17 governs the repository, not a packet sent to a provider. (2) The proposal validator classifies every macro line: `/run`, `/script`, `/console`, and `/click` on a frame the record does not list are code, and a proposal that adds or changes a code line is refused unless the line is byte-identical to one in the player's current macro. It is load-bearing (ADR-0013, amendment of 2026-10-21). (3) The key is stored in the OS keychain, or in a file created 0600 in a format `luadata` refuses. Only `https:` endpoints are accepted, with no redirects. `char advise --send` is not offered by `/api/run` until a confirm shape shows the exact request body. Source: the outside evaluation panel and the owner's answers of 2026-10-21 (`docs/handoffs/outside-evaluation-2026-10.md`, "Owner decisions").

**Amendment (2026-11-23, M21; Accepted 2026-11-23 — owner decision in session, with ADR-0019's amendment of that date; the status edit was made by the conductor on the owner's explicit instruction):** in the `--send` packet, character, realm and guild names are no longer replaced with placeholders: the player's own, and other players' names in macro lines, go as they are (item (1) of the 2026-10-21 amendment and "character, realm … placeholders" in stage two no longer bind), and a crew or PvP book name may be in the packet (ADR-0036 term 1, note of 2026-11-23). What stays: the Battle.net account folder name, email, BattleTag, the home path and every key or token are still left out; the packet is shown and confirmed before sending; one configured provider; everything else in stage two.

---

## ADR-0033 — The Lab reads the install's game data archives; how their parsers are graded

**Status:** Accepted (2026-10-19; proposed 2026-10-19) — owner decision in session ("accept ADR-0033 and ADR-0034", after the reviewed text of PR #305); the status edit was made by the conductor on the owner's explicit instruction

**Context:** On 2026-10-19 the owner picked **character-studio** as the next wave (`docs/LAB_IDEAS.md`): the player's character rendered in the browser from the player's own game files. The models and textures live in the client's CASC archives under `Data/`, which nothing in the Lab has opened: every module so far reads the configuration tree, the lab-addon's record and the public game tables (ADR-0022). ADR-0023 already says the Lab "reads anything in the install" and writes only what the client treats as user configuration, and L7 forbids editing anything under `Data/` or bypassing the client's integrity checks. Reading the archives therefore needs no change of scope, but it needs three decisions: how they are read, where what is read goes, and how parsers of formats whose real files are Blizzard's assets are graded under L8, which wants real captures in the repository.

The owner asked whether `Data/` could also be edited. The conductor recommended against it, and the owner's instruction was to go ahead with the recommendations: what is verifiable: every file has an MD5 content key (TACT), so a changed file no longer matches it, and Battle.net's Scan and Repair, run by the player, and patches restore such files (whether the client checks the key on load is **[verify]**); what is from memory and marked so: that the modern client has no override mechanism for models or textures **[verify]**, that Warden or another client check treats a changed archive as tampering **[verify]**, and that Blizzard's EULA forbids modifying the game client **[verify]**; that the Lab is installed by other players (ADR-0031) and a tool that patches game files is a different product; and that what the owner wants is reachable without it, by rendering gear and customization whose files are local, equipped or not, and through the game's own systems. L7 stands as written.

**Decision:**
1. **A pure-Python CASC reader, read-only.** `wowlab_core.casc` opens the install's `Data/` with the same rules as every other module (L1): files are opened read-only, for the length of one read, and closed; no handle or memory map outlives a command (on Windows an open handle or mapping would block the agent or the client from replacing a file, which is a lock in practice); no temp file, cache, lock or index is written inside the install; nothing is decrypted (an encrypted block is reported by its key name; no key list and no scraping of `DBCache.bin`, which would sit on ADR-0023's integrity line), and nothing is fetched from Blizzard's CDN: a file the client's local files lack is reported as *not in your client's local files* or *not part of this game version's files* (§17.1's four states) and no network source is added (ADR-0019, ADR-0022). It resolves a file data id through the build's configuration, root, encoding and index files to the archive bytes and decodes BLTE. There is no bridge to an outside tool (wow.export or CascLib): that would be a second runtime, and ADR-0030 would want its own ADR; a later ADR may add one with measurements if Python misses a stated target (§6.4).
2. **Extracted files live under the user data directory, keyed by product and build (L5).** Anything the Lab decodes from the archives (a model, a texture, a glTF it writes) is stored under the data directory in a folder keyed by product and build and is never overwritten by another build; the one exemption is `characters/`, derived output that `char model` re-makes on request (§17.1). Nothing extracted is ever uploaded (ADR-0019, ADR-0031) and nothing extracted is ever redistributed by the Lab: the files stay on the player's machine, and the Lab's own package ships none of them.
3. **Grading parsers of asset formats: an L8 exception, in three layers.** Game assets (models, skins, textures, the archive index and root files) are Blizzard's and never enter the repository, so for the formats this wave parses (the build config under `Data/config/`; CASC's index, encoding and root files; BLTE; M2 and its skin files; BLP) L8's "real capture with a provenance row" is met in three ways together: (a) **constructed** files, small and labelled as such, for structure, boundaries and hostile input; (b) **derived** fixtures: for each real file a parser is graded on, a JSON record of what was read from it, never the bytes: its file data id, size, chunk table, counts, hashes of its sections, and the decoded values a test asserts, with a provenance row naming the build and the capture date, produced by a script in `scripts/` from the owner's install; (c) **live** tests marked `@pytest.mark.live` that open the owner's install and are run by hand, never in CI (ADR-0012's rule for wago.tools applies). A parser is not done until it has all three. No other format gets this exception without a new owner decision.

**Consequences:**
- L1 and L7 are untouched: the reader opens the archives read-only and the Lab still writes only to the user-configuration subtrees through `guard`.
- `AGENTS.md`'s L8 gains a sentence naming this exception for asset formats, and `docs/LAB_PLAN.md` §9 gains the derived-fixture script.
- The reader is the first module whose correctness cannot be shown in CI on real data. The derived fixtures carry that weight; the conductor keeps the live tests on the owner's TODO list after any CASC change, as `make test-parser` is for `luadata.py`.
- The first wave on this base (§17) is data-only: no file from the archives reaches a browser until the viewer ADR (ADR-0034) is built on.


**Note (2026-11-23, M22-23; owner decision in session, "Yes, read it", after the conductor asked whether wowlab may read item rows from the client's local hotfix cache):** the exclusion of `DBCache.bin` above is about encryption keys only. The Lab may read the client's own hotfix cache (`Cache/ADB/<locale>/DBCache.bin`, GLOSSARY "Hotfix cache") read-only, as data, to overlay the rows of game tables it already uses (Item and ItemSparse first): only when the cache's build equals the tables' build (ADR-0022), never writing it, never decrypting anything, and never reading or using a key from it. It is graded like the formats above: constructed files, derived fixtures (what was read, never the bytes), and an owner-run `@live` test. Ticket M22-23.
---

## ADR-0034 — A pinned three.js, vendored inside the package and served by the UI, draws the character in `wowlab ui`

**Superseded by:** ADR-0055 (2026-12-16).

**Status:** Accepted (2026-10-19; proposed 2026-10-19) — owner decision in session ("accept ADR-0033 and ADR-0034", after the reviewed text of PR #305); the status edit was made by the conductor on the owner's explicit instruction

**Context:** ADR-0030 admits HTML, CSS and plain JavaScript only as template text inside the Python package with no build step, and says a 3D viewer needs an ADR naming where it lives, how it is tested and what it may not do. Rendering a character needs a WebGL scene graph, materials, a glTF loader and camera controls; writing those by hand is weeks of code that an MIT-licensed library already provides.

**Decision:**
1. **What is admitted.** One pinned release of **three.js** (MIT), **r185** (0.185.0), the last release that ships official minified builds (`build/three.core.min.js`, 385 KB, and `build/three.module.min.js`, 366 KB; r186 ships none), with `GLTFLoader.js` (115 KB), `OrbitControls.js` (41 KB) and the two files the loader imports, `BufferGeometryUtils.js` (38 KB) and `SkeletonUtils.js` (12 KB), from its `examples/jsm` (about 955 KB in all), copied unchanged into the package under `wowlab_core/ui/templates/vendor/` with its LICENSE file beside it. No bundler, no npm at build or run time, no CDN at run time. The add-ons import the bare specifier `'three'` and each other by relative path, and the vendored files are never edited, so the page carries an **import map** (one inline script, hashed in the CSP like the page's own script) that maps `three` to the served module file. The UI server serves the files under a route it names itself. **How the CSP admits them is [verify] in the first viewer ticket, in a real browser:** the intended mechanism is `script-src` hashes matched against `integrity` metadata on the module script and import-map entries, which keeps the policy hash-only; if a browser does not honour that for module imports, the fallback is `'self'` scoped by a dedicated vendor path, and that loosening is an owner ruling recorded here. They are not template text in ADR-0027's sense (the Lab writes none of them), which is why this ADR exists; ADR-0030's current set gains the line "vendored third-party JavaScript, only under ADR-0034".
2. **How it is verified.** A test holds the SHA-256 of each vendored file and the release tag it came from; `scripts/check_vendor.py` compares the files with the upstream release artefact when run by hand (never in CI, ADR-0012). Upgrading the pin is a PR that changes the hashes and says why.
3. **What it may not do.** The vendored code is never edited. It loads only what the Lab's server serves (glTF and textures the Lab wrote under the data directory, read through token-checked routes the server builds; never a request parameter path), makes no request outside the server, and the page's own code keeps the §14.5 D3 rule: no game rule in JavaScript; which geosets are shown, which textures are composited and which items attach is decided in Python and written into the glTF.
4. **Python writes the glTF.** `wowlab_core.gltf` writes standard glTF 2.0 (`.glb`) with stdlib only; the browser side converts nothing.

**Consequences:**
- The package grows by the library's size (about 1 MB); the wheel stays well under PyPI's limits. The README names the licence.
- The CSP gains the import map's hash and the vendored files' hashes (or the scoped `'self'`, if the owner rules so after the browser check) and nothing else; `frame-ancestors 'none'` and the token rules of ADR-0029 are unchanged.
- A later wave that needs animation or a different library writes an amendment here.

**Amendment 2026-12-07 (owner decision in session; built in M25-16):**
- **Keyless vendor route.** A browser's module import cannot send the session key, so the server serves the six vendored files at `GET`/`HEAD /vendor/three/<file>` without it, by exact path only (no query, no other file; `LICENSE` and `PROVENANCE.toml` are not served), with the Host and Origin checks, `nosniff` and `Cross-Origin-Resource-Policy: same-origin`, as the favicon, art and site-icon routes are. The owner allowed it ("Allow it"); the token rules of ADR-0029 are otherwise unchanged.
- **The [verify] of decision 1, answered.** Chromium, Firefox and WebKit honour the hashes, so the CSP stays hash-only and the scoped `'self'` fallback is not used. WebKit applies the hash and import-map integrity checks only to modules the page imports itself, so the page imports all six files directly, each after the files it imports (`three/core` is added to the import map for that); a test keeps the order.
- **Layout.** The files sit at `templates/vendor/three/` (the release's `build/` files at its top, `examples/jsm/` files under `addons/`), because the repository's `.gitignore` drops any `build/` folder; bytes and names are unchanged and `PROVENANCE.toml` maps each to its tarball path.
- **Still closed:** a `.glb` with embedded textures is read through `blob:` addresses, which `connect-src 'self'` refuses; allowing it is a further amendment, for M25-43.

**Amendment 2026-12-07, later (owner decision in session: "Yes, allow blob:"; for M25-43):** the viewer may read textures embedded in the `.glb` files the Lab writes. The CSP gains `blob:` in `connect-src` and `img-src` and nothing else: those are addresses the browser makes itself for bytes it already holds, so no request leaves the machine. Every other rule of this ADR holds: the viewer loads only what the Lab's server serves, the glTF is written by `wowlab_core.gltf`, and no model or texture is fetched from anywhere else. `security-reviewer` grades the CSP change in M25-43.

---

## ADR-0035 — The Wellspring fonts ship inside the package and reach the page as `data:` URLs in its own style

**Superseded by:** ADR-0055 (2026-12-16). The web app keeps its own copies under `web/public/fonts`.

**Status:** Accepted (2026-10-26; proposed 2026-10-26) — owner decision in session ("accept", on PR #341); the status edit was made by the conductor on the owner's explicit instruction

**Context:** The owner asked on 2026-10-26 for `wowlab ui` to be redesigned as a fantasy-themed app. The design is the Wellspring system (`docs/design/WELLSPRING.md`), and it sets its type in three faces: Alegreya SC (display), Alegreya (text) and IBM Plex Mono (paths and commands). Today the page uses system fonts only (`page.css`), and nothing in the repository says how a font may arrive. Three rules constrain it. ADR-0027 and ADR-0019 forbid any external request, a CDN font included. ADR-0029 requires every request to the UI server to carry the session token, and keeps the token out of every response body, so a stylesheet cannot name a font URL that carries it, and an `@font-face` URL without it would be refused (or would need a token-free route, which weakens the one rule every request now obeys). ADR-0030 admits HTML, CSS and plain JavaScript as template text, and ADR-0034 is the only precedent for third-party bytes in the package. Font files are not a language, but they are third-party binary data, and the CSP (`default-src 'none'`) blocks every font source today.

**Decision:**
1. **What is admitted.** Twelve WOFF2 files, the `latin` and `latin-ext` subsets of six faces, as Google Fonts serves them at versioned URLs, copied unchanged into `lab/core/src/wowlab_core/ui/templates/fonts/` with each family's SIL Open Font License 1.1 text beside them (`OFL-Alegreya.txt`, `OFL-IBMPlexMono.txt`). Total: 345,620 bytes.

   | Family | Style | Weight | Subset | Bytes | Source | SHA-256 |
   |---|---|---|---|---|---|---|
   | Alegreya | normal | 400 900 | latin | 43476 | `https://fonts.gstatic.com/s/alegreya/v41/4UaBrEBBsBhlBjvfkSLhx6g.woff2` | `2431eca3ed8ed66e713cf7093d170d77a083a793a5f19a615506d63770abd973` |
   | Alegreya | normal | 400 900 | latin-ext | 37856 | `https://fonts.gstatic.com/s/alegreya/v41/4UaBrEBBsBhlBjvfkSLvx6jx4w.woff2` | `16b24f84da5ac12dc79ea1060e3fd4e299f19146f607021f81bcf0b8123fe5bd` |
   | Alegreya | italic | 400 900 | latin | 44456 | `https://fonts.gstatic.com/s/alegreya/v41/4UaHrEBBsBhlBjvfkSLk96rp5w.woff2` | `1846c307495f922d3fc00ce3c32aaaba8eefc7c348425a8244a7ffc63ddc0993` |
   | Alegreya | italic | 400 900 | latin-ext | 38316 | `https://fonts.gstatic.com/s/alegreya/v41/4UaHrEBBsBhlBjvfkSLk96Tp56N1.woff2` | `3b6ec2f8e48aff730aaebeb52423ba2f7967c5b80b1727907e4b1154786fd54c` |
   | Alegreya SC | normal | 500 | latin | 30880 | `https://fonts.gstatic.com/s/alegreyasc/v28/taiTGmRtCJ62-O0HhNEa-ZZc-oU2SKo.woff2` | `98b4a138b6117d621a122a7c8590aa945720e4953d926b921a61e0d3f96a02c9` |
   | Alegreya SC | normal | 500 | latin-ext | 31944 | `https://fonts.gstatic.com/s/alegreyasc/v28/taiTGmRtCJ62-O0HhNEa-ZZc-oU4SKqGFQ.woff2` | `fae2927855146328875e379a3f0dcd5ab26629413347838b32190ea441b1a4b7` |
   | Alegreya SC | normal | 700 | latin | 30660 | `https://fonts.gstatic.com/s/alegreyasc/v28/taiTGmRtCJ62-O0HhNEa-ZYU_IU2SKo.woff2` | `988821cdcc03a1c0f7587143e4d921582595c5bcd803061863f7c3be7dd0d4b8` |
   | Alegreya SC | normal | 700 | latin-ext | 31656 | `https://fonts.gstatic.com/s/alegreyasc/v28/taiTGmRtCJ62-O0HhNEa-ZYU_IU4SKqGFQ.woff2` | `42e3b3a35260c3626cb1e5fb71a134da3e856a8820d4ab757261fc383aa762f5` |
   | IBM Plex Mono | normal | 400 | latin | 14708 | `https://fonts.gstatic.com/s/ibmplexmono/v20/-F63fjptAgt5VM-kVkqdyU8n1i8q1w.woff2` | `08949f728dc52d528e69b1667d15c89a5686a4ee9a296ff90983985f99c380f7` |
   | IBM Plex Mono | normal | 400 | latin-ext | 13348 | `https://fonts.gstatic.com/s/ibmplexmono/v20/-F63fjptAgt5VM-kVkqdyU8n1iEq129k.woff2` | `6bc0f226a5b7884a8170e3f62c63d7675609d4631bdc5931b5cdab81821f00eb` |
   | IBM Plex Mono | normal | 500 | latin | 14888 | `https://fonts.gstatic.com/s/ibmplexmono/v20/-F6qfjptAgt5VM-kVkqdyU8n3twJwlBFgg.woff2` | `01d285447409c8a588692162439a038b8cbd7871309ee20267b0d2d91c6e8e22` |
   | IBM Plex Mono | normal | 500 | latin-ext | 13432 | `https://fonts.gstatic.com/s/ibmplexmono/v20/-F6qfjptAgt5VM-kVkqdyU8n3twJwl5FgtIU.woff2` | `6bb06407c97584b0867a959e05e8874693bfeb8c317de190811c51598f2d99ea` |

2. **How they reach the page.** When the server assembles the shell, Python reads each file and writes one `@font-face` rule per file into the page's inline style, with `src: url(data:font/woff2;base64,…) format("woff2")` and the subset's `unicode-range` as Google's stylesheet gives it. The style's CSP hash is computed over that text as it is today. The CSP gains exactly `font-src data:` and nothing else. No route is added, no request is made without the token, and `default-src 'none'`, `frame-ancestors 'none'` and every rule of ADR-0029 stay as they are.
3. **How it is verified.** A test holds the SHA-256 of each file, as in the table above; changing a file is a PR that changes the hashes and says why. A test asserts the CSP's `font-src` is exactly `data:` and that the style carries one `@font-face` per file. `scripts/check_fonts.py`, run by hand and never in CI (ADR-0012), downloads the table's URLs and compares the bytes.
4. **What may not change.** The files are never edited, subset again or converted in the repository. No other page gains them: the static pages of ADR-0027 (`looks page` and its kin) keep system fonts unless an amendment here says otherwise. A glyph outside the two subsets falls back per character to the stack in `docs/design/WELLSPRING.md` (Palatino, Georgia, then the system's serif), so Cyrillic, Greek and CJK player names still render, in the fallback face.

**Consequences:**
- The wheel grows by about 350 KB. Each load of the shell grows by about 460 KB of base64 text, served locally; the browser cannot cache the fonts apart from the page.
- `font-src data:` admits any `data:` font, but only a stylesheet can name one, and the only stylesheet the CSP admits is the page's own, by hash. The surface does not grow beyond that.
- The README and the release notes name both licences. The OFL allows bundling and redistribution with the licence text; it forbids selling the fonts alone, which the Lab does not do.
- ADR-0030's list gains the line "third-party font files, only under ADR-0035".
- Removing the fonts later loses nothing but the faces: every rule in `page.css` names a fallback stack.

**Amendment (2026-10-26; Accepted 2026-10-26, from the review of PR #341 — owner decision in session; the status edit was made by the conductor on the owner's explicit instruction; the decision is unchanged):**
- *File names.* In the package, the twelve files of the table above are named `<face>-<subset>.woff2`: `alegreya-latin`, `alegreya-latin-ext`, `alegreya-italic-latin`, `alegreya-italic-latin-ext`, `alegreya-sc-500-latin`, `alegreya-sc-500-latin-ext`, `alegreya-sc-700-latin`, `alegreya-sc-700-latin-ext`, `ibm-plex-mono-400-latin`, `ibm-plex-mono-400-latin-ext`, `ibm-plex-mono-500-latin`, `ibm-plex-mono-500-latin-ext`, in the table's order of family, style, weight and subset.
- *Licence texts.* Two files, pinned like the fonts. Alegreya and Alegreya SC share one text.

  | File | Source | Bytes | SHA-256 |
  |---|---|---|---|
  | `OFL-Alegreya.txt` | `https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/alegreya/OFL.txt` | 4395 | `f6f60d5d4cf4f4b1fc4e41353c897a2f5a16e6396c0cd8fa8bdfd2f4586a9a68` |
  | `OFL-IBMPlexMono.txt` | `https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/ibmplexmono/OFL.txt` | 4456 | `7e6b2818edbd8f6a01ae80641cc8f16a51080d08fb4e532be3a0b6f74adb07da` |

- *What `font-src data:` admits, said precisely.* The Consequences say only a stylesheet can name a `data:` font, and only the page's own. That is too narrow. `style-src` also admits the looks page's style by hash. A script admitted by hash could load a `data:` font through the `FontFace` API. The conclusion holds: only code written in this package and admitted by hash can name a font. No player or request text reaches a font source.
- *ADR-0029.* Decision 2 says every rule of ADR-0029 stays as it is. Its CSP sentence ("allows the server itself and nothing else") does change, so ADR-0029 carries an "Amended by" line for this ADR. When M16-51 lands, three texts that repeat that sentence change with it: the module docstring of `wowlab_core/ui/__init__.py`, `docs/LAB_PLAN.md` §16.3 (the M14-04 paragraph), and the `ui` bullet in `.claude/rules/lab-load-bearing.md`.

**Amendment (2026-11-14; Accepted 2026-11-14 — owner decision in session, "accept font amendment", after approving the M18 mockup; the status edit was made by the conductor on the owner's explicit instruction):** the companion redesign (`docs/design/COMPANION.md`, M18) replaces the display and text faces.
- *What changes.* Alegreya and Alegreya SC (eight files) leave the package with `OFL-Alegreya.txt`. In their place: **Inter** (text: 400, 500, 600) and **Sora** (display: 600, 700), each as Google Fonts serves them at versioned URLs, `latin` and `latin-ext` subsets, under the SIL Open Font License 1.1 with their licence texts beside them. IBM Plex Mono stays as it is. Where Google serves a weight range as one variable file, that one file counts once.
- *What does not change.* Items 2 and 3 of the Decision, and item 4 except its fallback stack, hold word for word: unchanged files, `data:` URLs in the page's own hashed style, `font-src data:` and nothing more, a test pinning each file's SHA-256, `scripts/check_fonts.py` by hand only, no other page gains them.
- *The table.* M18-03's implementer reports the new rows (family, style, weight, subset, bytes, source URL, SHA-256) and the licence-text rows, and the conductor adds them to this amendment on that PR's branch, in the same PR that adds the files and removes the Alegreya files. The total stays near the original 345,620 bytes; if it grows past 450,000 bytes, M18-03 stops and reports.

  The files as built by M18-03 (2026-11-14). Inter and Sora are variable fonts: Google serves one file per subset for the whole weight range, so each counts once. Total 227,436 bytes. Package names follow `<face>-<subset>.woff2`.

  | Family | Style | Weight | Subset | Bytes | Source | SHA-256 |
  |---|---|---|---|---|---|---|
  | IBM Plex Mono | normal | 400 | latin | 14708 | `https://fonts.gstatic.com/s/ibmplexmono/v20/-F63fjptAgt5VM-kVkqdyU8n1i8q1w.woff2` | `08949f728dc52d528e69b1667d15c89a5686a4ee9a296ff90983985f99c380f7` |
  | IBM Plex Mono | normal | 400 | latin-ext | 13348 | `https://fonts.gstatic.com/s/ibmplexmono/v20/-F63fjptAgt5VM-kVkqdyU8n1iEq129k.woff2` | `6bc0f226a5b7884a8170e3f62c63d7675609d4631bdc5931b5cdab81821f00eb` |
  | IBM Plex Mono | normal | 500 | latin | 14888 | `https://fonts.gstatic.com/s/ibmplexmono/v20/-F6qfjptAgt5VM-kVkqdyU8n3twJwlBFgg.woff2` | `01d285447409c8a588692162439a038b8cbd7871309ee20267b0d2d91c6e8e22` |
  | IBM Plex Mono | normal | 500 | latin-ext | 13432 | `https://fonts.gstatic.com/s/ibmplexmono/v20/-F6qfjptAgt5VM-kVkqdyU8n3twJwl5FgtIU.woff2` | `6bb06407c97584b0867a959e05e8874693bfeb8c317de190811c51598f2d99ea` |
  | Inter | normal | 400 600 | latin | 48432 | `https://fonts.gstatic.com/s/inter/v20/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa1ZL7W0Q5nw.woff2` | `c940764593d0fe5d596be327ca7558855e018039fb78509aa21921fd3644c3e4` |
  | Inter | normal | 400 600 | latin-ext | 85272 | `https://fonts.gstatic.com/s/inter/v20/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa25L7W0Q5n-wU.woff2` | `a28eb6d3ccb534ae0c94ca999371df024aab60b08c3c8a5720ee9e32fa0faaa2` |
  | Sora | normal | 600 700 | latin | 25240 | `https://fonts.gstatic.com/s/sora/v17/xMQ9uFFYT72X5wkB_18qmnndmSdSnh2BAfO5mnuyOo1lfiQwV6-xo6eeIw.woff2` | `3902474d3ece89c8580d5ef3325cf58753e6e45a86f9957b4dacc4fce2e7fde1` |
  | Sora | normal | 600 700 | latin-ext | 12116 | `https://fonts.gstatic.com/s/sora/v17/xMQ9uFFYT72X5wkB_18qmnndmSdSnh2BAfO5mnuyOo1lfiQwWa-xo6eeI7fM.woff2` | `8d9b4a4136bf8cf8b00c65978e7801c372d14ed901fa387cc7352a40b96cd006` |

  Licence texts, from the same google/fonts commit as before (`OFL-Alegreya.txt` removed):

  | File | Source | Bytes | SHA-256 |
  |---|---|---|---|
  | `OFL-IBMPlexMono.txt` | `https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/ibmplexmono/OFL.txt` | 4456 | `7e6b2818edbd8f6a01ae80641cc8f16a51080d08fb4e532be3a0b6f74adb07da` |
  | `OFL-Inter.txt` | `https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/inter/OFL.txt` | 4377 | `5b9321a4298cfeb6b34354164a1c3afc3db114569984c502b9b35d988fd58c57` |
  | `OFL-Sora.txt` | `https://raw.githubusercontent.com/google/fonts/e7db6ca603fd4862010383ff17ffd6cc4ffac1c0/ofl/sora/OFL.txt` | 4385 | `ba0b9729c9428ba79a0459ab8ec575791b51509dbec213e383d0316d37fec299` |
- *Fallbacks.* Item 4's fallback stack (Palatino, Georgia, the system's serif) is replaced: a glyph outside the subsets, or a missing file, falls back to `system-ui, -apple-system, "Segoe UI", sans-serif`, and every rule names that stack.

## ADR-0036 — Other players' names may be stored on the player's own machine

**Status:** Accepted (2026-11-11; proposed 2026-11-10) — owner decision; the status edit was made by the conductor on the owner's explicit instruction. The owner ruled in session on 2026-11-10: "other players' names can be stored", and accepted this ADR, terms included, in session on 2026-11-11.

**Context:** ADR-0026 says the lab-addon "stores no player names, realm names, GUIDs, guild names or chat of anyone". Two ideas in `docs/LAB_IDEAS.md` §C need other players' names and were marked unpickable until a privacy ADR settled how they may be kept: **crew-book** (remember the players you meet, with a note and rating; owner interest of 2026-10-16) and **comp-builder** (propose groups from the online guild roster). For the repository, ADR-0019's amendment of 2026-10-17 already allows character and realm names to appear as they are, because they are public in game; what stays scrubbed is what identifies an account. ADR-0019 and ADR-0031 forbid the Lab from uploading anything, with the one opt-in exception of ADR-0032 (`wowlab char advise --send`). ADR-0031's redaction rule keeps character, realm and guild names out of anything the Lab asks a player to share.

**Decision:** A feature may record other players' character, realm and guild names, and the player's own note and rating about them, under these terms. (1) **Local only.** Records are written only on the player's own machine: in a SavedVariables file the lab-addon writes, and under the Lab's user data directory. Copies the snapshot store takes of those files are local storage under this term, and so is any local display of them (`sv dump`, `--json`, `wowlab ui`). Nothing uploads them: ADR-0019 and ADR-0031 are unchanged, and the `char advise --send` packet of ADR-0032 never carries a name recorded under this ADR. (2) **Opt-in per feature.** A feature that records names is off until the player turns it on, and its `--help` and the notice shown when it is turned on say what it keeps and where. The "What leaves your machine" block stays about network traffic only. (3) **Records stay out of the repository.** No fixture, test, capture, review probe or document holds a crew-book or comp-builder record taken from a real install, nor another player's name or note from one; tests of these features use constructed records, labelled as such (L8). This narrows nothing in ADR-0019's 2026-10-17 amendment for other files: the capture tool gains a rule that refuses, or empties, a record of these features before a capture is committed. (4) **Shared output.** `doctor --redact` and anything else the Lab asks a player to share leave these records out, always (ADR-0031). `snap export`, which the player runs to move their own snapshots between their own machines, includes them, and says so when it does. (5) **Visible and deletable.** The player can list what is stored and delete it, per player and all at once, through a command; deleting a SavedVariables-held record goes through `guard` (ADR-0021) like any other write. Deletion clears the live files only: earlier snapshots keep their copies until the player removes those snapshots and `snap gc` drops the unreferenced objects, and the delete command says so. GUIDs, chat text and whispers stay out of scope: this ADR covers names, roles and levels as the game shows them, and the player's own notes about them.

**Consequences:** crew-book and comp-builder can be picked for a wave once this ADR is accepted. Each needs a lab-addon schema change recording what it adds, the capture-tool rule of term (3), the delete command, and the opt-in. ADR-0026 carries an "Amended by" line for this ADR. The capture review and `doctor --redact` take on one more kind of record to keep out, so a missed record in a capture is a leak (AGENTS.md "Stop and ask"). Nothing changes for features that do not record names.

**Amendment (2026-11-19; Accepted 2026-11-19 — owner decision in session, "accept both ADRs"; the status edit was made by the conductor on the owner's explicit instruction; the owner said in session on 2026-11-19: "I am really interested in being able to track all of my pvp enemies and friends across my journey", and answered "yes" to "Opponents from the scoreboard"; the wording accepted is the text as it stood after the code, security and domain reviews of PR #633):** the crew book may also record the players on the other side of a battleground or arena match, read from the match's scoreboard after the match ends, with the match's map, date and result, on the same five terms. Of a scoreboard row only the name, realm, class and side are read; never a GUID, a rating or matchmaking value, honor, race, faction, spec, or damage, healing and kill totals. The plan had limited the book to "the players you group with" (`docs/LAB_PLAN.md` §20); §21 widens it. Term (1) covers a database under the Lab's user data directory (ADR-0039). Term (5) covers that database and its copies: the delete commands remove a player from it. Unchanged: GUIDs, chat text, whispers and the combat log stay out of scope, and so does any player the owner did not share a group or a match with; nothing is uploaded.

**Note (2026-11-20, M20-05; owner decision in session: "Yes, accept it"; this note was added by the conductor on the owner's explicit instruction):** the side is the team number the scoreboard puts in a row's field named `faction` (and `GetBattlefieldScore`'s sixth value); "faction" in the never-read list means a player's own allegiance, which the side matches except for mercenaries. So the addon's reading of that field as the side keeps the amendment as written. The domain review of #653 raised the clash of names. That the field holds the team number (0 or 1) on the Forever client is believed from the client's documented behaviour and is checked in game in M20-06; if it holds anything else, the side is not read from it. Passing a row's other fields to `type()` to learn what the client returns stores a type name and reads no value. Nothing else in the amendment changes.

**Note (2026-11-20, second of the day; owner decision in session, recorded by the conductor on the owner's instruction "Loosen as much as you can, those restrictions are not anything I imposed intentionally", after "I don't think we should care that much about storing names or realms or any of that. It's for my personal use and they are char names not personal names"):** the limits this ADR and its amendment put on *what is recorded* are lifted. The lab-addon and the desk may read and keep anything the game client shows the player about the players they group with or play against: a GUID, race, faction, spec, level, guild, rating and honor values, and a match's scoreboard totals among them. "GUIDs … stay out of scope", "only the name, realm, class and side are read; never a GUID, a rating …" and the list after it no longer bind. Chat text and the combat log are no longer excluded by this ADR either; nothing reads them until a ticket says so. What stays, because it is about what leaves the machine and not about what is kept on it: term 1 (nothing uploaded), term 3 (no real record in this public repository, so constructed test data still), term 4 (`doctor` and anything a player is asked to share leave records out) and term 5 (list and delete). Term 2 stays for the released addon, which other players install: the book is off until turned on. L7 and ADR-0023 are untouched: this is about data the addon API hands to addons, nothing else. The first note of this date, about the field named `faction`, is moot for the limit it explained and stays as a fact about the client.

**Note (2026-11-23, M21; owner decision in session, recorded by the conductor on the owner's instruction "remove all restrictions on name and location and all of that. we are only storing character names, not anyones personal information … go through and remove any limitations that you can now", and the owner's approval of the plan naming this note):** two more terms are lifted. **Term 1** keeps "nothing uploaded" (the Lab makes no request of its own), but the `char advise --send` packet may now carry names recorded under this ADR (ADR-0032, amendment of 2026-11-23), and a player-clicked link may carry a recorded player's name, realm, region and guild (ADR-0019, amendment of 2026-11-23): that is how the player opens an opponent's profile on the armory, forevertwinking.com or a similar site. **Term 3** is lifted: real crew and PvP book records (other players' names, realms, guilds, notes, ratings and match rows) may appear in this public repository as the owner's own character names already may (ADR-0019, amendment of 2026-10-17), so a reader may be graded on a real capture again, and the capture tool stops refusing or emptying a crew book (M21-01). SQLite databases stay out of captures as binary files no parser needs as a fixture. What stays: term 2 (the released addon's book is off until a player turns it on; it is on for the owner), term 4 (`doctor --redact` and anything a player is asked to share publicly leave records out: a flag the player chooses, and a protection for other players who install the release), term 5 (list and delete), and ADR-0019's account-level scrub (account folder name, email, BattleTag, real name, home path), which is personal information, not character names.

**Amended by (2026-12-01 and 2026-12-06, ADR-0049 and its amendment; both accepted):** other players' names may also reach the player's own Claude Code through `wowlab mcp`: the crew book (`crew_list`, `crew_show`) only after `wowlab mcp allow crew` is run in a terminal, and the matches tool (team and foes) without that switch. Each call is logged without its content.

**Amended by ADR-0050 (2026-12-14):** with the player's opt-in `crew` scope, the crew book, ratings and notes included, may be synced to the site, private to the player.

## ADR-0037 — Crash recovery is frozen at what M16-69 and M16-90 deliver

**Status:** Accepted (2026-11-11; proposed 2026-11-11). This is an owner decision. The owner said in session "draft the crash-recovery freeze ADR, no outside users for now but in future yes", then chose "Accept it now". The conductor made the status edit on the owner's explicit instruction.

**Context:**
- **What is built.** The write gate (ADR-0021, L2) already recovers from a single failure at any point in a change. A change is snapshotted before it writes, journaled, replaced atomically and undoable. `doctor` reports an interrupted change with the exact `wowlab undo --expect <id>` line.
- **Where recent work has gone.** The work since 2026-11-04 has gone mostly to compound failures:
  - a change killed between the temp cleanup and its snapshot (LAB_PLAN §6.10 (a), M16-69, M16-93T);
  - an undo killed while undoing an interrupted change (a1, M16-100T);
  - a failed snapshot or a killed transaction closed on top of an interrupted change (a2, M16-108T, with M16-107T);
  - a whole restore that would bring back a temp an earlier change left behind (M16-87T, M16-87).
- **What that costs.** Each case added:
  - a journal field or state;
  - a `doctor` wording;
  - an undo-target rule;
  - two to four graders, under the separation that ADR-0013 imposes on `guard.py`;
  - and often a second round when a reviewer found the rule incomplete.

  On 2026-11-11 alone, §6.10 gained (a2) and its clarification, two [TEST] PRs (#491, #492) and an owner ruling given twice, all for failures that need two faults in a row.
- **Who the tool is for.** It has one user today, the owner, and no outside users (owner, 2026-11-11). Outside users are wanted later.
- **The risk.** The undo rules are becoming hard for anyone, reviewers included, to hold in their head. That is itself a safety risk: a rule nobody can reason about is where the next wrong restore comes from.

**Decision:**
- **The automatic recovery of the write gate is frozen** at what these tickets deliver: M16-69 (with M16-107T and M16-108T, as LAB_PLAN §6.10 (a), (a1) and (a2) specify) and M16-90.
- **After them, a compound failure gets no new journal field, record state, undo-target rule or `doctor` wording of its own.** A compound failure is one that needs a second fault on top of an unsettled first. Examples:
  - a kill or failure during the recovery of an earlier one;
  - a damaged or hand-edited journal or snapshot store;
  - a missing manifest;
  - any record `doctor` cannot classify with the rules already written.
- **Instead it gets one generic answer, built once, as an M16 ticket:**
  - `undo` refuses and changes nothing, as it already does when it cannot be sure.
  - `doctor` reports one problem. It says wowlab cannot work out safely what this change did. It says the snapshots are kept. It names the newest snapshot that `snap verify` finds whole, and it ends with `wowlab snap restore <id> --dry-run` for the player to inspect before restoring.
- **What the freeze does not touch:**
  - It limits recovery *automation* only, never safety. L1, L2, snapshot-before-write, the journal, atomic replace and "refuse when unsure" are unchanged.
  - A bug in a case that is already handled is still fixed, and it is graded as before.
  - A security finding in the gate is still fixed.
- **M16-87T and M16-87 are deferred under this ADR.** They cover a temp brought back by a whole restore after a separate cleanup removed it. They stay in the backlog as unpicked and are re-entered only by the trigger below.
- **The freeze is lifted for a specific case** by a new owner decision recorded as an amendment here, and only when one of these happens:
  - a player, the owner or later an outside user, actually hits that case and reports it;
  - outside users are invited. The owner wants that later, and the conductor then reviews the frozen cases with the owner before the invitation.

**Consequences:**
- **Easier:**
  - the M16 wave can close after M16-69 and M16-90 without an open-ended tail of crash tickets;
  - §6.10 stops growing, and can be rewritten as one current section with its amendment history moved to an appendix;
  - reviewers no longer need to propose new compound cases as findings. A reviewer who finds one reports it as "frozen under ADR-0037", which the conductor records without a fix round.
- **Harder:** a rare compound failure now ends in a manual `snap restore` rather than a one-line `undo`. The player must read a plan and choose, which is slower but never silently wrong.
- **Must now be true:**
  - the generic `doctor` answer exists before the freeze is cited to close any compound case;
  - it is graded once, against a damaged-journal and a missing-manifest case (constructed, L8 boundary);
  - its wording follows the existing `doctor` rules: no ticket or module ids, and the command last.

**Note (2026-11-20, M19-15; owner decision in session: "yes, fix the wording"):** when a snapshot's record is damaged, `wowlab undo`, plain `wowlab doctor` and `doctor`'s first-run check passed on the loader's text, which quotes a fragment of the damaged file (found by the security review of #646; `doctor --redact` already withheld it). The owner ruled that replacing that text with the fixed sentence the other snapshot commands use is a privacy fix to an error's wording, not a new recovery rule, so this ADR does not forbid it. Nothing else is unfrozen: which cases refuse, their exit codes, what `doctor` advises and every other sentence stay as decided here, and `guard.py` is not changed for it.

---

## ADR-0038 — The double-click builds are made with PyInstaller, in one-folder mode, from the released wheel

**Status:** Accepted (2026-11-12; proposed 2026-11-12) — owner decision in session ("accept all", 2026-11-12, M17-13); the status edit was made by the conductor on the owner's explicit instruction

**Context:** ADR-0031's amendment of 2026-11-12 (M17-07, Proposed) allows a macOS app and a Windows frozen binary as release assets. ADR-0030 says a build toolchain needs its own ADR naming its purpose, where it lives, how it is verified and what it may not do. wowlab is pure Python 3.12 with no C extension of its own; its runtime dependencies are the list in `docs/LAB_PLAN.md` §6, plus package data (the UI templates, the vendored three.js of ADR-0034, the fonts of ADR-0035). The candidates:
Each candidate below is described as its maintainers' documentation describes it, recalled on 2026-11-12 and not re-read for this text; the owner or the build ticket checks the points that decide it.
- **A launcher only** (the owner's `install-wowlab-app.sh` made into an app): no frozen Python; it needs uv and a network fetch at first start, and the script as it stands needs git and a clone and pulls at each start (an auto-update, which ADR-0031's amendment forbids).
- **PyInstaller** (GPL with a bootloader exception that allows distributing the built app under any licence, as recalled). Widely used for pure-Python apps; builds a `.app` on macOS and an `.exe` on Windows from one spec; needs no compiler. Its *one-file* mode unpacks to a temporary folder at each start and is widely reported to draw more antivirus flags than *one-folder* mode, which also starts faster.
- **Nuitka** compiles to C. Smaller and faster binaries, but it needs a C compiler on each runner, builds take minutes to tens of minutes, and its output is harder to review.
- **Briefcase** (BeeWare) makes platform-native app bundles around an embedded Python, with installers (`.msi`, `.pkg`) by default and, as recalled, a plain zip option. It brings its own project layout and app template, a second structure to keep beside `pyproject.toml`.
- **An embedded CPython** (python.org's Windows embeddable zip, or a python-build-standalone build) with the wheel installed into it and a small launcher. Nothing is frozen, so nothing unpacks at runtime; but it needs a launcher of its own on each system (a `.cmd` shows a console window; a native launcher is a second toolchain), and there is no common macOS form.
- **cx_Freeze** and **PyOxidizer**: cx_Freeze is close to PyInstaller with a smaller user base; PyOxidizer has had no maintained release for some time (as recalled).

**Decision:** If the owner accepts ADR-0031's amendment of 2026-11-12, both artefacts are built with **PyInstaller**, one pinned version, in **one-folder** mode:
1. **Where it lives.** Only in the release workflow and under `packaging/`: one spec file and the launcher (Python, item 3). It is a build-time dependency only, in a dependency group of its own; it is never a runtime dependency and never imported by `wowlab_core`.
2. **Input.** The wheel the same workflow built for the tag, installed into a clean virtual environment on the runner. Never the working tree, never an editable install.
3. **Output and what a double-click does.** `wowlab.app` (zipped, `arm64`) on `macos-latest`, a `wowlab` folder with `wowlab.exe` (zipped) on `windows-latest`; each hashed into `SHA256SUMS` and attested like the wheel. Both are **console** builds of the ordinary `wowlab` CLI, so `wowlab.exe --version` and every command work from a terminal as they do from the wheel. A double-click starts it with no arguments, which today prints help and exits (`no_args_is_help`); so the build's entry point is a small launcher in `packaging/` that runs `wowlab ui` when it gets no arguments and passes any arguments through unchanged. The `wowlab` command installed from the wheel is not changed. On Windows the double-click opens a console window that shows the server; closing it or pressing Ctrl-C stops it. On macOS the `.app`'s executable is the same launcher: started with no arguments and no terminal attached (a double-click from Finder), it runs `open -a Terminal` on its own executable, a plain command from Python with no AppleScript (so no new language under ADR-0030 and no Automation permission prompt), and exits; started again inside Terminal, it has a terminal attached and runs `wowlab ui` there, so it never opens a second window. The effect matches the owner's script: a visible window that stops the server when closed. Either way the browser opens as `wowlab ui` opens it today, and no server is left running unseen.
4. **How it is verified.** CI runs each build on its runner and checks `--version` against the tag. It then starts `wowlab ui` through the launcher (on Windows with no arguments; on macOS with the `ui` argument, since with no arguments and no terminal it would open Terminal) with `BROWSER` set to a small recorder, a test helper that writes the URL it is given to a file and exits 0. Python's `webbrowser` honours `BROWSER` and treats exit 0 as opened, so no real browser starts and no option is added to `wowlab ui`. The test reads the URL, key included, from that file, fetches the page, then stops the server. The Terminal hand-off on macOS is checked by the owner opening the app once (M17-08). A test pins the PyInstaller version and the spec file's hash; changing either is a PR that says why. The owner opens the macOS app once on their Mac before the first release that carries it (M17-08); Windows stays "untested" until M13-02's human run.
5. **What it may not do.** No one-file mode and no UPX compression (`upx=False` in the spec, which the spec-hash test pins), no signing with a borrowed or self-made certificate (the ad-hoc signature PyInstaller applies on macOS, which carries no identity and which Apple Silicon requires, is allowed), no hidden imports beyond what the spec lists and a test checks, no runtime hooks that change what the Lab does, no auto-update and no network access of its own. The built app reads and writes exactly what the wheel does (L1, L2).

**Consequences:**
- Two more runners per release (`macos-latest`, `windows-latest`) and a few minutes of build time. The wheel and sdist are released first; each app is attached when its build and smoke test pass.
- Each download is tens of megabytes, because it carries Python. The wheel stays the small, preferred install for anyone with a terminal.
- Unsigned builds draw Gatekeeper and SmartScreen warnings, and some antivirus engines flag PyInstaller apps whatever their content; one-folder mode, no UPX and published hashes reduce this, and `INSTALL.md` explains it. A reported false positive is answered with the hash and the attestation, and reported to the antivirus vendor by the owner if it persists.
- On acceptance, ADR-0030 gains an "Amended by" line for this ADR and its list gains "PyInstaller, build-time only, in the release workflow, under ADR-0038", and `AGENTS.md` "Conventions" names it the same way (as for ADR-0034 and ADR-0035). M17-08's text is aligned with ADR-0031's amendment (the app is frozen, not a launcher over a clone).
- Intel Macs get no app download; they use the wheel. Adding `universal2` or an Intel runner is a later amendment.
- If a later need (a smaller download, signing, an installer) outgrows this, a new ADR replaces this one; the artefacts' names and the smoke test stay.

**Amendment (2026-11-30; Accepted 2026-11-30 — owner decision in session: "drop both apps and ship PyPI only"; the status edit was made by the conductor on the owner's explicit instruction):** ADR-0031's amendment of 2026-11-30 withdraws both double-click builds, so this ADR has nothing left to govern. PyInstaller leaves the repository: no `packaging/`, no build dependency group, no spec-hash or version pin test (ticket M22-31). ADR-0030's list no longer names it. If an app returns, it comes back through a new amendment to ADR-0031 and to this ADR, and that amendment re-checks the choice of tool.

---

## ADR-0039 — The crew book's history is kept in a SQLite database under the user data directory

**Status:** Accepted (2026-11-19; proposed 2026-11-19) — owner decision in session, "accept both ADRs"; the status edit was made by the conductor on the owner's explicit instruction. The owner said in session on 2026-11-19: "if we need to store to a better database internally, lets do that", and answered "yes" to the two-store design of `docs/handoffs/pvp-book-proposal.md`.

**Context:** The crew book (ADR-0036, `docs/LAB_PLAN.md` §20) lives in a SavedVariables file, which the client reads whole at login and the Lab parses whole on every read. Measured on constructed books: 5,000 players is about 1.4 MB and reads in about 0.2 s; 50,000 is about 13 MB and takes about 2.7 s. The plan capped the book at 5,000 for that reason. The owner wants no limit, and wants opponents recorded too. SQLite is already admitted for the game tables (ADR-0028), but those are a cache that can be rebuilt; this would be the only copy of other players' records the game's file has dropped.

**Decision:** `wowlab_core.crewdb` keeps one SQLite file per crew book under the user data directory, never inside an install and never in the repository, using the standard library's `sqlite3` with `STRICT` tables; it adds no dependency. The Lab fills it by reading the saved file (a sync); the addon never sees it. It is primary data, not a cache: writes are transactions, a copy is kept before its schema changes, and the Lab keeps recent copies. It falls under every term of ADR-0036: local only, nothing recorded until the book is turned on, no such file in the repository (a fixed `application_id` lets a test refuse one), left out of anything shared, and listed and deleted through the `crew` commands. No command runs SQL the player types against it. The in-game list stays bounded (20,000 players) and the addon says when it is nearly full.

**Consequences:** History has no limit at the desk and questions about it are index lookups. A record the game drops before a sync saw it is lost, which the owner accepted (option A). The Lab now holds data that exists nowhere else, so losing or corrupting the file loses history; snapshots do not cover it. `crew forget` has a third place to clear. Two stores can disagree, so the plan fixes which wins (§21.3). A second SQLite use with a different duty from `db2lake`'s means the two must not share code that assumes a rebuildable cache.

---

## ADR-0040 — Four more self-imposed limits lifted: pictures, public profiles, the addon reading more, a built-in coach

**Status:** Accepted (2026-11-23) — owner decision in session. The owner asked "what other self imposed limits should we remove so our product can be greater and better? remember there is nothing identifying or personal about the world of warcraft". The conductor listed four candidates, and the owner answered "lift limits on the candidates". The conductor made the status edit on the owner's explicit instruction.

**Context:** Each limit below came from the conductor's plans or from reviewers, not from the owner:
- The page loads nothing from outside (ADR-0027, ADR-0029, ADR-0035).
- The Lab fetches only wago.tools (ADR-0019, ADR-0022).
- The addon does not read chat until a ticket says so (ADR-0036, note of 2026-11-20).
- The addon reads nothing in combat (ADR-0026).
- Advice leaves the machine only through `advise --send` (ADR-0032).

The owner wants opponents and their own characters shown as fully as the game and its public services allow. What stays is what protects the account, the install and the machine: L1, L2, L3 and L7; the write gate; no outside *script* in the page, since the page can run wowlab commands; and the account-level scrub (ADR-0019, 2026-10-17).

**Decision:**
1. **Pictures.** The UI's CSP may add, to `img-src` only, the image hosts of Blizzard's render service (`https://render.worldofwarcraft.com`) and Wowhead's icon CDN (`https://wow.zamimg.com`). These cover item and spell icons, and the character portraits Blizzard's armory serves.
   - `script-src`, `connect-src`, `frame-src` and `style-src` are unchanged. No tooltip script, frame or model viewer is loaded.
   - Each image address is built by the Lab from game ids and names, the same way M21-03 builds links. It is validated against those two origins and never comes from the page or a record as a whole URL.
   - A page that shows such an image reveals to that host what the player is looking at. The owner accepts this.
2. **Public profiles.** The Lab may fetch public character and guild profiles from Blizzard's official game-data and profile API.
   - It uses the player's own API client, created by the player at develop.battle.net and stored in the user config directory.
   - It runs on a command or a click, never on a timer or at start.
   - It uses stdlib `urllib` with verification on and https only, with no redirects to another host.
   - Responses are cached under the user data directory, keyed by what was asked and when.
   - It sends only what the request needs (region, realm or second name, character name), never install data.
   - No test or workflow calls the service (ADR-0012); recorded replies grade the client.
   - Whether the API serves Forever characters is [verify] (owner ticket).
3. **The addon reads more.** The lab-addon may record:
   - chat the client hands to addons (whispers, party and guild chat, invites, trade-channel lines), kept locally like the crew book;
   - in combat, whatever the client lets an addon read without touching a secret value (ADR-0026's secret-value rule stands, because it is the client's).

   Each new kind of record is its own switch with a default chosen in its ticket.
4. **A built-in coach.** `wowlab ui` may ask a model about the player's own data and recorded history. The model may be:
   - the locally installed Claude Code CLI, run as a child process and using the player's own subscription; or
   - a configured API provider, as ADR-0032 stage two describes.

   The packet is shown before it is sent. A reply is data. Any change it proposes goes through the proposal validator and the write gate (L2), as ADR-0032 already requires. The owner's 2026-11-04 rule that no *workflow* calls Claude is unchanged: this runs on the player's machine, at the player's request.

**Consequences:**
- ADR-0019's "the only network traffic is fetching public game tables" gains two more exceptions, the profile API (2) and the coach (4), and the images the player's browser loads (1). The trust-model sentence in the README and `doctor` changes when each ships.
- ADR-0027, ADR-0029 and ADR-0035's "no external request from the page" now excludes `img-src` for the two image hosts.
- ADR-0026 and ADR-0036's chat exclusion is lifted for tickets that record chat.
- ADR-0032 gains a second engine, the local Claude Code CLI.
- `security-reviewer` reviews each of the four when it is built.
- Tickets: M22-10 (pictures), M22-11 (profiles), M22-12 (the addon reads more), M22-13 (the coach).

**Amended by (2026-12-01, ADR-0049; accepted):** decision (4)'s "the packet is shown before it is sent" gains an exception for `wowlab mcp`, which the player sets up in their own Claude Code: the call log stands in for the preview.

## ADR-0041 — Art in `wowlab ui`: the player's own install and SteamGridDB, cached locally

**Superseded by:** ADR-0055 (2026-12-16): the art tools are removed.

**Status:** Accepted (2026-11-30) — owner decision in session ("Accept and merge", answering the conductor's question whether to accept ADR-0041 and merge PR #743). The text was then revised in review on the same day: the image route needs no session key (decision 4), and the picks are drafted by agents and reviewed by the owner (decision 1). The owner re-accepted the revised text in session ("Accept revised ADR"). The conductor made both status edits on the owner's explicit instruction.

**Context:** On 2026-11-30 the owner asked for `wowlab ui` to become image-led and dynamic, drawing on the World of Warcraft art at SteamGridDB "and any other legal ones": heroes, logos and icons chosen by the character's race and class, and, for an Alliance character, an Alliance background across the whole UI. In the same session the owner chose three things: both sources (the player's install and SteamGridDB), SteamGridDB on whenever the player has set a key, and a wave of its own (M23). The plan is `docs/handoffs/M23-art-proposal.md`.

The forces:
- **SteamGridDB has no race or class tags.** Its API v2 (`https://www.steamgriddb.com/api/v2`) needs a personal bearer key. World of Warcraft is game 33707, with 61 heroes, 33 logos, 225 grids and 37 icons on 2026-11-30. Its only tags are humor, nsfw and epilepsy. Art that matches a faction, race or class must therefore come from the install, or from picks a person makes.
- **SteamGridDB's terms of use (effective 2019-07-31)** allow personal, non-commercial use only. They forbid distributing any part of the Service without written permission, and automated use that loads its servers unreasonably. Uploaders keep ownership; much of the art is derived from Blizzard's.
- **The install already holds exact official art,** and ADR-0033's readers (`casc`, `blp`, `png`) are built. ADR-0033 keeps every game asset out of the repository and the release.
- **What the page and the network allow today.** ADR-0040 (1) allows two image hosts in `img-src`, built in M22-10. ADR-0040 (2) set the pattern for an outside fetch: the player's own credentials in the user config directory, stdlib `urllib` over https only with verification on, no redirect to another host, and a cache under the user data directory.

**Decision:**
1. **Sources and order.** For each slot (background, hero, logo, crest, class icon, spec icon), a pure resolver in `wowlab_core.art` orders the candidates from the character's facts (faction, race, class, spec, flavor):
   - the player's pins;
   - the player's install;
   - `art_picks.toml`, a packaged data file of SteamGridDB asset ids (never image bytes) drafted by agents and reviewed by the owner and keyed by `faction:`, `race:`, `class:`, `spec:` and `game:`;
   - the top-scored SteamGridDB asset for the game;
   - a CSS gradient.

   Faction comes from `ChrRaces.Alliance`. Library code names no file id: install art is found through the game tables, with `art_install.toml` as the fallback, keyed by client-version range with a provenance row per entry, as `bnet_games.toml` is (L6).
2. **SteamGridDB fetches.**
   - The player sets their own key with `wowlab art key set`, which only runs in a terminal (the UI refuses it, as it refuses `blizzard login`). The key is kept in `user_config_path("wowlab")/steamgriddb/` with mode 0600, and never appears in argv, a log or `doctor`.
   - With a key set and the art level at `full`, `wowlab art fill` runs when a character's art is first shown and a slot has nothing in the cache. It also runs when a cached list reply is more than 30 days old and that art is shown, and when the player opens the art picker.
   - Nothing is fetched at start, on a timer, or for a character not on screen. This is the trigger ADR-0040 (2) asks to be stated; it differs from that ADR's "on a command or a click" on purpose, by the owner's choice.
   - A fill makes at most 12 requests, one at a time, at most one a second. The game-id lookup is cached for good.
   - SteamGridDB learns the player's address, their key and a game name or id. It never receives a character name or anything read from the install.
3. **The Lab's server fetches the art; the browser never does.**
   - Requests go over https only, with verification on, to `www.steamgriddb.com` (the API) and `cdn2.steamgriddb.com` (images) and no other host. Both use stdlib `urllib` through one fetcher shared with `bnet`.
   - The `Authorization` header goes to the API host only and is dropped on any redirect. A redirect to another host is refused.
   - A JSON reply is capped at 1 MiB and an image at 6 MiB.
   - An image address from a reply must be `https://cdn2.steamgriddb.com/…` with no port, no userinfo and no query.
   - Requests ask for static images with nsfw, humor and epilepsy off, as PNG, JPEG or WebP.
   - The bytes are sniffed before they are stored. Only PNG, JPEG and still WebP are kept, at most 4096 × 4096. SVG, APNG and animated WebP are refused.
4. **Storage and serving.**
   - Images are kept by content hash under `<user data>/art/`. A store inside an install is refused (L1).
   - Install art is decoded once, keyed by product, version, file id and crop, and never overwritten (L5).
   - The cache is capped at 200 MB, oldest first, never a pinned image.
   - Pins and the art level (`full`, `install`, `off`) live in `art.json`, written atomically.
   - The UI gains one read-only route, `GET /api/art/<sha256>.<png|jpg|webp>`. It takes no query, makes no network call, reads only a regular file in the store, and sends the type recorded at sniffing.
   - **The route is exempt from the session key, as `/favicon.svg` is.** An `<img>` cannot send `X-Wowlab-Session`, and putting the key in a `?token=` address would break ADR-0029's rule that the key never appears in a URL the page builds. A `blob:` address would need `img-src blob:`. The route keeps the Host and Origin checks and `Cross-Origin-Resource-Policy: same-origin`, so another site cannot embed or read it. What is left exposed is an image the player chose to cache, named by a hash of its bytes that no other site can learn. Every other route keeps the key.
   - The CSP is unchanged: `img-src 'self'` already covers the route. `Cache-Control: no-store` stays.
5. **Attribution and redistribution.** The UI names each SteamGridDB image's author and links to its page. No SteamGridDB image and no game asset enters the repository, a fixture or a release. The reply reader is graded on recorded JSON replies with each author's Steam id and avatar removed (derived fixtures with provenance rows). The image sniffer's refusals are graded on constructed, labelled files (L8's hostile-input allowance). What it accepts is graded on real images the project owns, such as the shipped fallback art and images made by the owner, each with a provenance row, never a SteamGridDB image. Both readers are also graded on an owner-run `@live` test. Shipped fallback art is original; no Blizzard emblem is redrawn.

**Consequences:**
- ADR-0019 gains another outside host (after wago.tools, the `advise --send` provider, Blizzard's profile API and the coach's provider), behind the player's own key. The trust sentence in the README and `doctor` says so when M23 ships; `doctor` reports whether a key is set and the cache size, never the key.
- ADR-0029 gains one non-command route (as `/api/live` was). It is the second route after `/favicon.svg` that needs no session key (decision 4). The CSP and `no-store` stand.
- The art store is new state under the user data directory, which `wowlab` can list and clear.
- Per-character theming becomes a data change, not a code change: the owner can improve `art_picks.toml` without a release of new code paths, and stale ids fall through to the next candidate.
- `security-reviewer` reviews the fetcher, the sniffer, the store and the route; `domain-reviewer` reviews the install-art sources.
- Tickets: M23-01 to M23-15 (`docs/handoffs/M23-art-proposal.md`), dispatched when the owner picks M23 at the end of M22 (ADR-0024).

**Amendment (2026-11-30, owner decision in session):** opening the art picker may fetch up to 20 SteamGridDB thumbnails per click, more than decision 2's 12-request cap for a fill. The owner chose "Allow 20 per click" when the conductor asked; the conductor made this edit on the owner's explicit instruction. Requests stay serial, at least one second apart, and shared across processes, and only the click triggers them (M23-17). Recorded on the same day (M23-16): SteamGridDB serves each list in pages of 50 and gave every picture a score of 0, so "the top-scored asset" is in practice the first item of page 0; there is no Forever game of its own at SteamGridDB; and SteamGridDB's firewall refuses Python's default User-Agent, so wowlab names itself `wowlab/<version>`.

**Note (2026-12-01, M24-05, from the owner's wave pick of 2026-11-30):** decision 2's key folder moved. The key is now kept in `user_config_path("wowlab")/steamgriddb-key/key.json`, a folder that holds nothing else, because on macOS and Windows `user_config_path` and `user_data_path` are one folder and the old `steamgriddb/` also held the list cache (#791). A key left in the old folder is moved once (a hard link and an unlink, or a rename on Windows or a file system without hard links); a key already in the new folder is kept and the old file removed; 0600 and 0700 are kept, and a link or a folder inside an install is refused. Nothing else in this ADR changes, and its status stays Accepted.

## ADR-0042 — Playwright and a Chromium headless shell in CI, for the browser UI tests only

**Amended by (2026-12-16, ADR-0055):** it stays for `web/`'s own browser tests; only the local app's tool under `.github/playwright` goes.

**Status:** Accepted (2026-11-30). This is the owner's decision in session: the owner chose "Yes, accept it" when the conductor asked whether to admit Playwright as a CI-only test tool. The conductor made the status edit on the owner's explicit instruction.

**Context:** Three tests drive the real page in a browser:
- the 320 px reflow test (`test_ui_contrast.py`, WCAG 1.4.10);
- the shell's no-refused-request test (`test_ui_icon.py`);
- the link, reload and second-tab test (`test_ui_local_exposure.py`).

They skip when Playwright is missing, and CI had none. So they had never run in CI, and nothing graded the reflow of the M23-10 and M23-11 faction views. ADR-0030 requires an ADR for any new language, runtime or build toolchain, npm included. `docs/handoffs/outside-evaluation-2026-10.md` §5 row 8 says "A browser in CI is a new ADR with a measured benefit". With Playwright installed locally (M23-14), all three tests ran and passed. That is the measured benefit: the UI's layout and loading are graded on every PR instead of never.

**Decision:**
1. **Scope.** CI's test job may install Node's Playwright (pinned in `.github/playwright/package.json` and its lockfile, with sha512 integrity) and its Chromium headless shell. They run under `$RUNNER_TEMP`, outside the checkout. They are a CI test tool only:
   - They are never a runtime dependency.
   - They are never shipped in the package, the wheel or the desktop builds.
   - They are never needed for `make test` on a player's or developer's machine, where the browser tests skip as before.
2. **Install rules.**
   - `npm ci --ignore-scripts`, with no install scripts.
   - The runner's own Node; no new third-party action.
   - The browser revision is the one the pinned `playwright-core` names, downloaded from Playwright's CDN. We do not hash-check that archive ourselves, and we accept that.
   - No Actions cache: the repository's no-cache rule (M13-42) stands, so the browser is downloaded on every run.
3. **Failing loudly.** A CI step launches Chromium through Playwright and fails the job if it cannot. CI also sets `WOWLAB_REQUIRE_BROWSER=1`, under which the browser tests fail instead of skipping, so they cannot skip quietly in CI.
4. **Updates.** Dependabot gains the npm ecosystem for `.github/playwright` only.

**Consequences:**
- About a minute is added to the test job. The UI's browser behaviour is graded in CI.
- One more supply-chain input. The npm packages are pinned with sha512. The browser archive is pinned by revision but not hash-checked by us. `security-reviewer` reviews every change to it.
- ADR-0030 gains an "Amended by" line, and AGENTS.md's list of admitted languages and toolchains gains this entry. Any other use of Node or npm still needs its own ADR.
- Ticket: M23-14.

## ADR-0043 — Addon updates downloaded from GitHub, Wago and CurseForge, on the player's click

**Status:** Accepted (2026-12-01). This is the owner's decision in session: asked which addon hosts a new ADR should allow, the owner chose "GitHub, Wago, CurseForge", then wrote "i accept all adrs". The conductor made the status edit on the owner's explicit instruction.

**Context:** On 2026-12-01 the owner reviewed `wowlab ui` and asked for wowlab to become a full addon manager: back up and restore addons, update an addon "when the owner takes too long", find addon errors and fix them, and flag addons that look suspicious, badly written or heavy (`docs/handoffs/M25-ui-review-proposal.md`). Backup and restore already exist through profiles and guard. Updating needs a download, and ADR-0019 allows only the network traffic its amendments name. `LAB_IDEAS.md`'s addon-manager row ("install, update and pin addons from GitHub releases, CurseForge or Wago, with every change going through guard") needed exactly this. ADR-0040 (2) and ADR-0041 set the pattern for an outside fetch: the player's own credentials, stdlib `urllib` over verified https, no redirect to an unnamed host, a cache under the user data directory, a stated trigger.

**Decision:**
1. **Sources.** Three, each with its own reader and recorded replies:
   - **GitHub releases**, from a repository the player names or one an addon's TOC or the WowUp/CurseForge app record names (`addonsource.py`). No key is needed; a personal token is optional and raises the rate limit.
   - **Wago Addons**, with the player's own Wago key.
   - **CurseForge**, with the player's own CurseForge API key.
   Keys are set only in a terminal (`wowlab addons key set <source>`; the UI refuses it, as for `blizzard login` and `art key set`), kept under `user_config_path("wowlab")/addon-keys/` with mode 0600, never in argv, a log or `doctor`.
2. **Hosts.** Only the API and download hosts each source names, listed in a packaged data file with a provenance row each. A redirect is followed only to a host listed for the same source, and an `Authorization` header is dropped on any redirect. The exact hosts are [verify] until recorded replies show them.
3. **Trigger.** A fetch happens only when the player clicks "Check for updates" (one addon or all) or "Install this version", or runs the matching command. Never at start, never on a timer, never in the background. No auto-update.
4. **What is sent.** The source learns the player's address, their key, and the ids or repositories of the addons the player asked about. Those may be read from the install (a TOC's `X-Wago-ID` or `X-Curse-Project-ID`, or the addon app's record). Nothing else read from the install is sent: no character, account or realm name, and no id of an addon the player did not ask about.
5. **The archive.** A download is capped (50 MiB compressed, 200 MiB and 5,000 files unpacked) and stored by content hash under the user data directory, never in the install (L1). Unpacking refuses absolute paths, `..`, links, device files and names that differ only in case. Only top-level folders that hold a TOC named after the folder are kept: `<Folder>.toc` or `<Folder>_<Suffix>.toc` (`docs/LAB_FORMATS.md` §3); the legacy `-<Suffix>` forms are kept too until a capture settles them ([verify]). Nothing in it is run (L3, ADR-0026).
6. **The install.** Before anything is written, the page shows the version change, the folders added, changed and removed, and a file diff. The install is one guard transaction (ADR-0021): client closed, `Interface/AddOns/` only, snapshot first, undoable as a whole; an undo restores the previous code and leaves SavedVariables alone unless the player asks. A version can be pinned so "Update all" skips it. A file patched under ADR-0044 is named before it is replaced.
7. **Tests.** Readers are graded on recorded replies with any personal data removed (derived fixtures, provenance rows), the unpacker's refusals on constructed, labelled archives, and an owner-run `@live` test per source. CI never calls a source (ADR-0012).

**Consequences:**
- ADR-0019, ADR-0021 and ADR-0031 gain "Amended by" lines. The trust sentence in the README, INSTALL.md's disclosure and `doctor` name the three sources when the feature ships; `doctor` says which keys are set, never a key.
- `security-reviewer` reviews the fetchers, the unpacker and the install path; `domain-reviewer` the addon folder and TOC rules.
- Each source's terms are read before its reader ships, and a source that forbids this use is dropped from the data file, not worked around.
- Tickets: the addon manager part of M25 (`docs/handoffs/M25-ui-review-proposal.md`), filed after M25's first part.

**Amendment (2026-12-06; the download cap Accepted 2026-12-06 — owner decision in session, "Raise to 200 MiB", answering the conductor's question whether to raise the cap or update Questie by hand; the status edit was made by the conductor on the owner's explicit instruction. The unpacked limits below are the conductor's proportional derivation and stay Proposed until the owner confirms them):** decision 5's download cap is raised from 50 MiB to 200 MiB compressed. Questie's GitHub release archive was about 89 MB on 2026-12-01 (M25-24's recording), so the old cap would have refused it. Proposed with it, so a 200 MiB download can unpack: the unpacked cap rises in the same proportion, from 200 MiB to 800 MiB and from 5,000 to 20,000 files. Every other term of decision 5 stands: content-addressed storage outside the install, and the refusals of absolute paths, `..`, links, devices and case clashes.

**Amendment (2026-12-07; Accepted 2026-12-07 — owner decision in session, "Change them", then "2 GiB / 50,000 files"; the status edit was made by the conductor on the owner's explicit instruction):** the unpacked limits proposed on 2026-12-06 (800 MiB and 20,000 files) are replaced: an archive may unpack to at most 2 GiB and 50,000 files. The 200 MiB download cap stands. Anything over either limit is refused before a byte is written (built in M25-25).

## ADR-0044 — wowlab may patch a third-party addon's files, through guard, with the player's approval

**Status:** Accepted (2026-12-01). This is the owner's decision in session: asked whether wowlab may write into another author's Lua files to fix an addon error, the owner chose "Allow with diff + undo", then wrote "i accept all adrs". The conductor made the status edit on the owner's explicit instruction.

**Context:** The owner wants addon errors found and fixed from the UI (`docs/handoffs/M25-ui-review-proposal.md`). ADR-0021 already allows writes under `Interface/AddOns/`, and ADR-0023 lists addon folders as user configuration, but no decision said whether wowlab may change another author's code. L3 and ADR-0026 forbid running Lua in the Lab; editing a Lua file as text does not run it.

**Decision:**
1. **What may be patched.** A text file inside one installed third-party addon folder under `Interface/AddOns/`. Never the lab-addon through this path, never anything outside `Interface/AddOns/`, never a file under `Data/` or an executable (ADR-0023).
2. **Where a patch comes from.** The player's own edit in the UI, or a proposal file (a unified diff naming one installed addon, its version and the file's hash before the patch) written by the player, a suggestion rule, or the Coach (ADR-0040 (4)). Every patch is shown as a diff and applied only on the player's confirm; nothing applies a patch on its own.
3. **How it is written.** One guard transaction per patch: client closed, snapshot first, journaled, atomic, undoable. The diff must apply cleanly to the file's current bytes; a mismatched hash is refused, not merged.
4. **Kept on record.** A ledger under the user data directory keeps each patch: addon, version, file, hashes before and after, the diff and where it came from. The UI marks the addon "patched locally". An update under ADR-0043 that would replace a patched file says so first and offers to re-apply the patch if it still applies.
5. **Never run.** wowlab does not load, evaluate or execute the patched Lua, to check it or for any other reason (L3). A syntax check, if added, is a parser that rejects, not an interpreter.
6. **A patch is data, not Lab source.** A diff is text the player reviews and owns, kept in the ledger under the user data directory, never a file in the repository. No patch text is shipped in the package, generated into a template, or kept under `lab/`; a suggestion rule that proposes one names the error it answers and is graded on constructed, labelled addon files. ADR-0026's rule that Lua *source* of the Lab lives only under `lab/addon/` stands.

**Consequences:**
- ADR-0021 and ADR-0026 gain "Amended by" lines; ADR-0030 needs none, since no new language is admitted (decision 6). The undo and snapshot rules are unchanged.
- The patch proposal reader extends ADR-0032's F3 proposal validator in `proposal.py`, a load-bearing file (ADR-0013 amendment): its `[TEST]` ticket lands before the `[IMPL]` one.
- The owner's patched addon differs from its author's release; the ledger and the mark keep that visible, and an author's update wins unless the player re-applies.
- `security-reviewer` reviews the patch path and the proposal reader; patches proposed by the Coach go through the same validator and confirm as any other.
- Tickets: the addon manager part of M25, filed after M25's first part.

## ADR-0045 — Linked sites' own icons, shipped as small image files

**Superseded by:** ADR-0055 (2026-12-16): the icons served the local app.

**Status:** Accepted (2026-12-01). The owner accepted the first text in session ("Accept ADR-0045"). Review the same day found that it did not say how the icons reach the page, so decision 2 (the route) and the licence line were added; the owner then answered "A5 yes do it" in session, accepting the decision as it now stands. The conductor made the status edits on the owner's explicit instruction.

**Context:** The character page links out to the Armory, Raider.IO, Wowhead, ForeverTwinking, Journey Companion, Purist, WoWSims and wowforeverbuilds (`link_sites.toml`). They render as a row of text links that the owner called ugly, and asked for the links to "use icons from the actual site being linked if possible". Each site has a small favicon that identifies it. Loading it from each site in the browser would add an `img-src` host per site and tell each site the page was opened; ADR-0040 (1) admits only two image hosts. ADR-0035 shipped font files as data, not a language. The page's CSP is `img-src 'self'` plus those two hosts, with no `data:`.

**Decision:**
1. **The files.** Ship each linked site's favicon as a small file in the package (PNG or ICO, at most 16 KiB each, no SVG), one per `[sites.*]` entry, with a provenance row naming where and when it was taken. The icon is used only beside a link to that site, to identify it, never as decoration or in wowlab's own branding. A site without a shipped icon shows an original neutral glyph. The icons are their owners' marks, not covered by the repository's licence; a `NOTICE` row says so.
2. **How they reach the page.** One read-only route, `GET /site-icon/<site>.<png|ico>`, where `<site>` is a key of `link_sites.toml` that has a shipped file. It takes no query, makes no network call, reads only that packaged file, and sends its fixed type. Like `/favicon.svg` and ADR-0041's art route, it needs no session key, because an `<img>` cannot send one; it keeps the Host and Origin checks and `Cross-Origin-Resource-Policy: same-origin`. `img-src 'self'` already covers it, so the CSP is unchanged.
3. Nothing is fetched at run time.

**Consequences:**
- A few kilobytes of third-party marks in the repository and the release, used only to name the link target. A site that objects has its icon removed.
- ADR-0029 gains one keyless read-only route (after `/favicon.svg` and `/api/art/`). ADR-0030 gains an "Amended by" line, and AGENTS.md's Conventions list names the icons beside the fonts.
- Ticket: M25-05. A site with no shipped icon shows the neutral glyph.

## ADR-0046 — `wowlab ui` may hand an uploaded image to `wowlab art add`

**Superseded by:** ADR-0055 (2026-12-16).

**Status:** Accepted (2026-12-01). Drafted by the conductor for M25-04 ("Use my image"), from the owner's review of 2026-12-01 ("pull more from my custom character images"). Owner decision in session ("i accept ADR-0046, ADR-0047 and ADR-0048"); the conductor made the status edit on the owner's explicit instruction.

**Context:** ADR-0029 lets the UI run CLI commands only, and its 2026-09-30 amendment makes every change the UI causes to an install or to the store a CLI write command. A picture the player chooses in the browser exists only as bytes in the page: the server cannot be given a path to it, and a CLI argument cannot carry 6 MiB. ADR-0041 decision 4 added a read-only art route; nothing yet lets the page send bytes.

**Decision:**
1. A new CLI command, `wowlab art add <file|-> --slot <slot> [--character <name>]`, stores one image in the art store (ADR-0041 decision 4: sniffed, PNG, JPEG or still WebP, at most 4096 × 4096 and 6 MiB, SVG and animated images refused, never inside an install) and pins it. `-` reads the image from standard input.
2. The UI gains one write route, `POST /api/art/add`, with the session key, the Host and Origin checks, and a body of at most 6 MiB. It does nothing itself but run `wowlab art add - --slot … [--character …]` as any other UI command runs, with the body as the command's standard input and the slot and character checked against the page's known values. The command does the sniffing and the write, so ADR-0029's rule that every change is a CLI command stands.

**Consequences:**
- ADR-0029 gains an "Amended by" line: one write route, the first to pass a body to a command.
- `security-reviewer` reviews the route and the command.
- Ticket: M25-04.

*Dated note 2026-12-07 (conductor, from M25-04's code review):* as built (#823), the route checks the query's parameters by shape (there is no list of the page's known values to check against), and it also accepts `--account` and `--flavor`, never `--root`.

## ADR-0047 — The lab-addon may record addon errors and per-addon resource use

**Status:** Accepted (2026-12-01). Owner decision in session ("i accept ADR-0046, ADR-0047 and ADR-0048"); the conductor made the status edit on the owner's explicit instruction. Drafted by the conductor for M25-23, from the owner's review of 2026-12-01 ("identify errors produced by the addons and fix them"; "tell me if any addons … use too much system resources").

**Context:** The Lab reads the install offline and cannot see an addon's runtime errors or its memory and CPU. The client gives addons both: an error handler (`seterrorhandler`, chained so BugSack and the default UI still see errors) and the per-addon counters `GetAddOnMemoryUsage` and, when the `scriptProfile` CVar is on, `GetAddOnCPUUsage`. ADR-0026 and its amendments name each kind of record the lab-addon may keep; ADR-0040 (3) lets it read more, each kind behind its own switch.

**Decision:**
1. The lab-addon may record, each behind its own `/wowlab` switch:
   - **Errors:** message, stack, the addon it names, a count, first and last seen. At most 200 distinct errors and 4 KiB per stack; older ones dropped first. Default on.
   - **Resource use:** per-addon memory, and CPU only where `scriptProfile` is already on, sampled out of combat at most once a minute and kept as a short history (at most 60 samples per addon). Default off. The addon never turns `scriptProfile` on by itself; the page explains what it costs and how to turn it on.
   - **Intent (M25-34):** per macro or action slot, how many presses led to the intended cast and the most common failure reason, from the client's cast events, aggregated in memory and saved as counts only; never a per-press log, never read in a path the client protects in combat. Default off.
2. The handler is chained: the previous handler is always called, and a failure in wowlab's own code never hides the original error.
3. Records stay in the lab-addon's SavedVariables on the player's machine (ADR-0019); the Lab reads them as data (L3). Secret values are never read (ADR-0026's rule stands).

**Consequences:**
- ADR-0026 gains an "Amended by" line. The lab-addon's schema grows; its reader is graded on constructed records and an owner capture (L8).
- `domain-reviewer` reviews the addon side; `security-reviewer` the reader.
- Tickets: M25-23, M25-34.

**Amendment (2026-12-13, M25-23; Accepted 2026-12-13, owner decision in session ("Add the note"); the status edit was made by the conductor on the owner's explicit instruction):** ADR-0026's "nothing gathered in combat" gains one exception, for the error handler of decision 2.
- **In combat,** the handler may queue each Lua error it is handed: the error's text, `debugstack` and `time()`, and nothing else.
- **The queue drains** at the end of a fight, at a loading screen and at logout. The drain may run while the player is in combat (a `/reload` or a logout in combat), because it reads no game state.
- **Everything else stays out of combat.** The resource samples and every other section still gather only out of combat, as before.

## ADR-0048 — `wowlab` may run the player's own SimulationCraft

**Status:** Accepted (2026-12-01). Drafted by the conductor for M25-36, from the owner's pick of simc-bridge from the ideas menu on 2026-12-01. Owner decision in session ("i accept ADR-0046, ADR-0047 and ADR-0048"); the conductor made the status edit on the owner's explicit instruction.

**Context:** SimulationCraft (`simc`) is a separate open-source program the player may install. The Lab runs only itself and, under ADR-0040 (4), the player's own Claude Code CLI. ADR-0030 admits languages and toolchains in the repository; it says nothing about running a program the player installed.

**Decision:**
1. With the player's `simc` path set (`wowlab char simc --set-path`, a terminal or UI setting kept in the user config directory), `wowlab char simc` runs that executable as a child process on the player's click: a profile file written under the user data directory as its only input, a time limit, no shell, an environment stripped of secrets, and its output read as text. wowlab never downloads, ships or updates `simc`.
2. The result is data, stored beside the character; it is never written into the install.
3. No test or CI job runs a real `simc`; the runner is tested with a stub executable.

**Consequences:**
- A second player-installed program the Lab may start, after Claude Code. Any other needs its own decision.
- `security-reviewer` reviews the runner.
- Ticket: M25-36.

**Amendment (2026-12-01, from the review of the M25 docs PR; narrows the accepted text, widens nothing; Accepted 2026-12-01 — owner decision in session ("i accept the note"); the status edit was made by the conductor on the owner's explicit instruction):**
- Decision 1: the `simc` path is set **in a terminal only**. The UI refuses `char simc --set-path`, as it refuses `art key set`, so the page can never choose a program to run. The path must be a regular file outside any install.
- New decision 4, simc's own writes stay out of the install: simc runs with its working directory under the user data directory. Every output option (`output=`, `html=`, `json2=`, `save=` and any other that names a file) is set only by wowlab, to a path in that directory. The profile writer refuses or escapes a newline, `=` at the start of a line, or any control character in a string read from the install (character, realm, item names), so no such string can add an option (L1).

**Superseded by ADR-0050 (accepted 2026-12-13):** wowlab stops building toward running simc-forever and links to WoWSims Forever instead. `char simc`'s profile export stays usable and gets no new tickets.

## ADR-0049 — lab-mcp: the player's own Claude Code may read the player's data through a local MCP server

**Status:** Accepted (2026-12-01). Drafted by the conductor for M25-40, from the owner's pick of lab-mcp from the ideas menu on 2026-12-01. Owner decision in session ("Accept ADR-0049"); the conductor made the status edit on the owner's explicit instruction.

**Context:** An MCP server on stdio would let the player's own Claude Code read their install inventory, characters, gear, binds, macros, crew book and snapshots. Claude Code sends what it reads to its model provider. ADR-0040 (4) allows a model to see the player's data only with "the packet shown before it is sent", and ADR-0036's note of 2026-11-23 lets recorded names of other players travel only in the `advise --send` packet and in player-clicked links. MCP has no preview step: the agent chooses which tools to call.

**Decision:**
1. `wowlab mcp` is started only by the player (it is configured in their own Claude Code), never by wowlab itself or a workflow; tests run it against a stub client. It listens on stdio only, never on a network socket.
2. **What it may hand over.** Read-only tools, each a thin call into an existing `--json` report: install inventory, characters, gear, binds, macros, matches, snapshots. The crew book (other players' names, notes, ratings) is behind its own switch, off by default, set in a terminal (`wowlab mcp allow crew`). Account-level identifiers stay redacted as in ADR-0032 (account folder, email, BattleTag, home path).
3. **In place of a preview,** every tool call is logged to a local file the player can open (`wowlab mcp log`): the tool, its arguments and the size of what was returned, never the content.
4. **No writes.** The one write-shaped tool writes a proposal file (F3) under the user data directory for the player to review and apply in the UI. Nothing it does reaches `guard`.

**Consequences:**
- ADR-0040 (4)'s preview rule gains this exception: the player turns the channel on in their own agent, and the log is the record. ADR-0036's note gains the crew switch as a third channel for other players' names.
- `security-reviewer` reviews the server and the switches.
- Ticket: M25-40.

**Amendment (2026-12-06; Accepted 2026-12-06 — owner decision in session, "3 yes", answering whether match history should be readable over lab-mcp without the crew switch; the status edit was made by the conductor on the owner's explicit instruction):** decision 2 keeps "matches" among the default tools. The matches tool answers without `wowlab mcp allow crew`, though its rows name the other players on each team. Only the crew book itself (`crew_list`, `crew_show`: names, notes, ratings) stays behind the crew switch. ADR-0036's note gains the matches tool as a channel for other players' names.

## ADR-0050 — wowlab becomes a battleground companion: a public site, a background companion, and the addon

**Amended by (2026-12-16, ADR-0055):** `wowlab ui`, frozen at the M25 release by the amendments below, is removed.

**Status:** Accepted (2026-12-13; proposed and reshaped the same day). Accepted 2026-12-13: owner decision in session ("Accept both"). The conductor made the status edit on the owner's explicit instruction. Drafted by the conductor from two inputs. The first is the owner's answers in session on 2026-12-13. The second is the independent product review the owner asked for, `docs/handoffs/product-reckoning-2026-12-13.md`, whose direction the owner chose in session ("Reshape it").

**Supersedes (in part):**
- **ADR-0019:** "never deployed as a service", "never uploads anything it reads", and "No accounts, no authentication, no hosting, … no telemetry" in its Consequences. Its scrub rules for the repository, and every amendment about links, stand.
- **ADR-0031:** "no hosting, no service, no accounts" and "nothing read from an install is ever uploaded". The tagged-release install and the trust model for the local tool stand.
- **ADR-0029:** `wowlab ui` stops being the main interface. It is frozen at the M25 release (decision 9).
- **ADR-0048:** running simc-forever stops. WoWSims Forever and its front ends already do sims, so wowlab links to them.

**Context:**
- **The audience is there and wowlab isn't reaching it.** Forever has millions of players (Blizzard reported 15.16 million characters in two weeks). Each wowlab release was downloaded 9 to 37 times, against 13,295 downloads in 25 days for one Forever addon on CurseForge. Players install addons and open websites; a Python CLI does not reach them.
- **wowlab has one thing nobody else does.** Forever does not let addons read the combat log, but the client still writes `WoWCombatLog.txt` to disk. Only a program outside the game can turn that file into per-match and per-opponent battleground history. No Forever product found by the review does this, and wowlab's readers already exist.
- **Much of the rest is a commodity.** At least four sites already look up characters by name. Ten talent planners appeared within two days of launch. Sims and auction prices are covered by WoWSims, timesaver.gg and outof.games.
- **The owner's answers of 2026-12-13:**
  - **Shape:** the website replaces the local UI.
  - **Audience:** public, launched quietly.
  - **Data:** first Blizzard's API and outside sites, then the player's own characters and their combat and match history.
  - **Hosting:** Vercel and Supabase.
  - **Sign-in:** Battle.net.
  - **Game changes:** stay local.
  - **Stack:** TypeScript and Next.js under `web/`.
- **What the review changed:**
  - **Uploader:** a background companion that runs from a double-click, instead of a CLI command.
  - **Publishing:** the player opts in once, instead of confirming each upload.
  - **Other players' names:** private to the uploader.
  - **Lookups:** demoted from the headline.
  - **Measurement:** a page counter.
  - **Blizzard's API terms:** binding on the site.
- **The local trust model doesn't change.** What the Lab is trusted for (L1–L3, ADR-0021, ADR-0023) is about the player's machine. A hosted service adds a second question: what the server keeps, who sees it, and how a player takes it back. This ADR answers that second question.

**Decision:**
1. **What it is.** "The battleground companion for Forever: every match you play, recapped automatically; your bracket gear gap; your rivals." It has three parts:
   - a public website;
   - a background companion on the player's computer;
   - the in-game lab-addon.
   It is built for twinks and battleground regulars first, and widens only once it keeps them.
2. **The core loop, which every M26 ticket serves.**
   - The player finishes a battleground.
   - The companion, tailing the combat log, cuts out the match and parses it locally. It uploads a summary of a few kilobytes, never the raw log.
   - The recap appears on the site within 60 seconds, pushed live to an open page (Supabase Realtime) on a phone or second monitor. The recap shows:
     - damage, healing, killing blows and deaths;
     - who killed the player, with what and when;
     - the result;
     - the running record against each opponent and class.
   - The recap names one finding with its evidence, and offers a fix the player can apply locally.
   - Until the go/no-go test in Consequences passes, no other web feature is built.
3. **The site.**
   - **Where:** Vercel, with Supabase for accounts, the database and storage. Its code lives under `web/` (ADR-0051).
   - **Its name:** contains neither "WoW" nor "Warcraft", because Blizzard's API terms bar its trademarks from an application's title or URL. The owner picks the name before the Battle.net client and the domain are registered. The repository and the package keep "wowlab".
   - **Launch:** public, noindex and unannounced for four to six weeks, while 10 to 20 invited players use it. The owner then announces it in the ForeverTwinking Discord and the forums, if the day-45 numbers in the handoff hold.
4. **Lookups need no account, and they are the landing step, not the headline.** A visitor enters region, realm and name. The server asks Blizzard's profile API for gear, talents and portrait and shows the bracket readiness view (decision 7), with links from `link_sites.toml`. Every value shows when it was fetched. A field Blizzard does not return for Forever is shown as missing, never guessed.
5. **Sign-in is Battle.net only.**
   - **Claiming:** a signed-in player may claim only characters Blizzard lists for their account. If that list lacks Forever characters, a character can be claimed through the companion, whose install holds it.
   - **What the site keeps:** the Battle.net account id and the character list, never a password, an email, or a BattleTag beyond what the login returns. It never shows them to anyone.
6. **Sync is opt-in once per character, with scopes.**
   - **Setup:** the companion shows the scopes: match summaries, gear and talents, binds and macros, and addon list. The player picks some or all.
   - **After setup:** it syncs those automatically after each match or logout. It keeps a sync log the player can open, and has a Pause switch. The full packet preview stays available on demand.
   - **Never synced:** the crew book (ADR-0036's ratings and notes), account folders, paths, tokens, raw combat logs, and anything ADR-0019's scrub list refuses.
7. **What a player sees, and what the public sees.**
   - **The player sees:** their recaps, match history (win rate by battleground, bracket and class matchup), bracket readiness (`char twink` on the web: each slot's gap to the bracket's best, where it comes from, its level or quest gate), and their private opponent book.
   - **Opponent names stay private to the uploader.** They appear only on the uploader's own pages. Public pages show the player's own figures and class-level aggregates only. There is no page for a player who has not signed up, and no searchable list of other players.
   - **Shared links:** a recap or readiness view can be shared as an unlisted link with an image card for Discord. Shared output follows the same rule: no opponent names.
8. **Deletion and Blizzard's API terms.**
   - **Deletion:** a player can delete any recap, snapshot or synced data, or their whole account. Deleting or unlinking Battle.net removes their data from the database and storage within one day, as Blizzard's terms require on de-link.
   - **Caching:** API data is cached for at most 30 days.
   - **On the site:** Blizzard is credited as the data source, a privacy policy is published, and the site is not offered to children under 13.
   - **Money:** there are no paid tiers, paid features or donation prompts. The site stays a hobby cost.
9. **The companion is the uploader; the site never writes to a player's machine.**
   - **The companion:** a background app, run by double-click and living in the system tray, built with PyInstaller (ADR-0038), Windows first, then macOS. It holds the existing Python readers, tails the log, syncs, and applies plans.
   - **Plans:** the site may build one (a bind or macro fix from a finding, a profile). The companion applies it with one click, only with the client closed, through `guard` (L2), with a snapshot first and undo.
   - **No listening:** the companion makes outgoing requests only. It never listens on a port for the site.
   - **Its credential:** a device-code login, kept under the user data directory, never in the install.
   - **The CLI stays:** `wowlab sync` remains for power users. Without a login, everything works as before, offline (L1).
10. **The opponent book also shows in game.** While the client is closed, the companion writes the player's own record against each opponent into the lab-addon's SavedVariables through `guard`, as `crew send` does today. The addon shows it as a tooltip line.
11. **The coach names evidence.**
    - **Deterministic findings come first:** an unbound defensive, a macro error from `macros check`, a missed interrupt window. Each cites the log line or field it came from.
    - **An LLM summary only when the player asks:** a small model turns a recap into three points and a practice plan. It is cached per match, with a monthly spending cap past which the page says the coach is busy. It never states a number the recap does not hold. lab-mcp (ADR-0049) stays for players who bring their own Claude Code.
12. **The local UI is frozen, and most of it is not ported.**
    - **Frozen:** `wowlab ui` ships in the M25 release and gets fixes only.
    - **Ported, because the loop needs them:** recap, history, readiness, binds and macros, opponents.
    - **Dropped rather than ported:** the 3D viewer and the asset pipeline (`casc`, `blp`, `m2`, glTF), `looks`, `art`, `market`, `sv merge`, `names`, the talent planner and simc. They stay usable locally until the owner removes them, and no new tickets go to them.
    - **Assets:** extracted game assets are never served from the site. It uses Blizzard's render URLs.
13. **Measurement.**
    - **Product numbers** (syncers, matches, shares) are database rows.
    - **Page views:** one cookieless page-view counter (Vercel Web Analytics or a counter of our own), with no other analytics script.
    - **Server logs:** only what Vercel and Supabase keep by default.

**Consequences:**
- **Constitution:** `AGENTS.md` must be amended on acceptance. "What this is" and "never deployed as a service and never uploads anything" are rewritten for the companion.
  - **Stay:** L1–L7 apply to the companion and the CLI unchanged.
  - **Gains a web part:** L8 covers recorded Blizzard API responses for the site's tests, as ADR-0012 covers wago.tools.
- **The go/no-go test, the first thing M26 measures:** on Forever, a recap within 60 seconds of the match ending, in 3 of 3 battlegrounds. It needs to know whether logging must be turned on each session, how long the log takes to flush, whether battleground-wide events reach the log at range, the file's size per hour, and whether match boundaries can be found.
  - The owner's M25-O1 session measures what it can.
  - **If it fails:** the recap falls back to the addon's scoreboard data, and this ADR is revisited.
- **Kill or pivot rule:** if fewer than 20 players a week are still syncing 30 days after the public announcement, the web build stops. The addon then ships alone, with an in-game recap from the scoreboard, and the local tool stays for the owner.
- **Windows comes first:** the Windows suite, red since 2026-11-20, must be green before the companion is built.
- **Costs:** Supabase Pro, $25 a month, from the first invite, because free projects pause after a week of inactivity. Vercel Hobby, $0. The LLM spending cap above.
- **Secrets:** the Battle.net client secret, the Supabase service key and the LLM key live only in Vercel's encrypted environment and in `.env` (gitignored).
- **Reviews:** `security-reviewer` reviews sign-in, the sync endpoint, Supabase row-level security on every table, deletion, and the companion's write path.
- **Tests:** they replay recorded Blizzard and Supabase responses. Live checks are `@live` and run by hand (ADR-0012).
- **Readers stay in Python:** the parsers are not ported. The site reads only the versioned summaries the companion sends, whose TypeScript types are generated from the Pydantic models (ADR-0051).
- **The lab-addon goes on CurseForge and Wago,** with value of its own (a battleground result log from the scoreboard, and the tooltip) and a pointer to the site. That is the distribution channel proven on Forever. It needs its own ticket and a check of each site's rules.
- **ForeverTwinking is a partner, not a target.** The readiness view links to its planner and lists. The owner may ask whether its best-in-slot lists can be shared as data, and offer the recap card in return.
- **The ready M25 tickets in dropped areas stop:** the banner art race, the Economy watch list, simc stage two, and the 3D facts. The conductor records each in the backlog with this ADR as the reason.
- **Process weight is the owner's separate call:** whether to keep full review only for `guard`, `luadata` and sync security, and lighten the rest.

**Amendment (2026-12-13, from the M26-01 spike; Accepted 2026-12-13, owner decision in session ("yes, accept the provisional recap target"); the status edit was made by the conductor on the owner's explicit instruction):** the go/no-go test and decision 2's "within 60 seconds" are replaced.
- **What the spike found** (`docs/handoffs/M26-01-combat-log-spike-2026-12-13.md`): the client writes the combat log when its buffer fills, or every 5 minutes, and nothing in the game forces a write. In two battlegrounds the match's last events reached disk 17 s and 122 s after the scoreboard. The exit `ZONE_CHANGE` took 5 minutes, or arrived at logout. Every player on the scoreboard appears in the log.
- **The new target:**
  - a **provisional recap** within about 60 s of the scoreboard, built from what is on disk and marked provisional on the page;
  - a **final recap** within about 5 minutes, once the exit `ZONE_CHANGE` or the next write lands, or at logout at the latest.
- **The companion treats a quiet log after the battleground as the provisional end.** The final recap replaces the provisional one in place, and a share link always shows the final one.
- **The kill rule and the rest of this ADR stand.** The Windows timing is still to be measured before the companion ships there.

**Amendment (2026-12-14, owner decision in session: "I want the web app to be on par with the current python app and UI"; Accepted 2026-12-14; the status edit was made by the conductor on the owner's explicit instruction):** decision 12 is widened, and the rule against tickets outside the core loop until day 90 is lifted.
- **Parity:** every view of `wowlab ui` gets a web counterpart, built from synced reports (M26-11 to M26-15).
- **Order:** the core loop is still built first.
- **What stays:**
  - The site never writes to the player's machine. An edit on the site becomes a proposal file or a plan that the local tool applies through `guard`.
  - Extracted game assets are never served from the site. Views that need them, such as the 3D model and looks, link to the local tool or use Blizzard's render URLs.
  - The crew book stays off the site (ADR-0036; decision 6), unless the owner decides otherwise.
  - The privacy rules of decision 7 are unchanged.
- **New sync scope:** `reports`, for the private report sync (M26-11).

**Amendment (2026-12-14, owner decision in session: "Pull plans, keep assets"; Accepted 2026-12-14; the status edit was made by the conductor on the owner's explicit instruction):**
- **Decision 9 is widened: the companion pulls plans.** A signed-in player may press **Apply on my PC** on the site, which queues the plan (a bind layout, a macro edit, an addon set, a profile, a proposal file) in their own account. The companion and the CLI (`wowlab sync apply`) fetch pending plans with an outgoing request only. Each plan is shown on the player's machine and needs the player's confirmation there, with the client closed, before the local tool applies it through `guard`, with a snapshot first and undo (L2). Nothing on the player's machine listens for the site, and a plan never applies without that local confirmation. Plans expire after 24 hours and are private to their owner under RLS.
- **Decision 12's asset rule is kept:** extracted game assets are never served from the site.

**Amendment (2026-12-14, M26-11; owner decision in session: "Keep it synced", answering whether report sync should keep sending `char pvp` or keep it local; Accepted 2026-12-14; the status edit was made by the conductor on the owner's explicit instruction):** with the opt-in `reports` scope, report sync may send the `char pvp` report. That report is the account's match tallies and fights read from the crew database, with opponent names. This is the owner deciding otherwise under the consequence "the crew book stays off the site … unless the owner decides otherwise", for these match records only. Unchanged:
- The crew book's ratings and notes (ADR-0036) are never sent.
- Opponent names stay private to the uploader (decision 7).
- Nothing is sent without the `reports` scope.
- `wowlab`'s network disclosure says all of this before the player opts in.

**Amendment (2026-12-14, owner decision in session: asked how much of the Python app the website should get, the owner chose "Everything, 3D too"; the question said that choice approves amending this ADR; Accepted 2026-12-14; the status edit was made by the conductor on the owner's explicit instruction):** decision 12 and the parity amendment are widened.
- **The dropped areas come back to the site:** the 3D viewer, looks, art, market, the talent planner, simc, sv merge and names. The rule that no other web feature is built until the go/no-go test passes is lifted for web features. The test still decides the companion and the announcement.
- **3D** works only on files the player opens in their own browser (the output of `wowlab char model`). They are never uploaded, stored or sent.
- **Art:** the repository and the site may carry the owner's three self-added pictures (owner decision, the same session). A player's own uploads are private to them. No game-extracted art and no SteamGridDB art is ever stored or served by the site.
- **simc** and any other tool that runs a program stay on the player's PC.
- **Schema:** the Supabase schema may change for this, each migration after code review and `security-reviewer`.
- **Unchanged:** the site never writes to a player's machine and never reads an install; parsers stay in Python; synced pages are private to their player; decision 7's rules for public pages.
- **The crew book may be synced** (owner, the same night: "yes to both, sync the crew book and allow read requests"), ratings and notes included, under its own opt-in `crew` scope, private to the player. This amends decision 6's never-synced list and ADR-0036 for this channel. Decision 7 holds: no other player's name on any public page or card.
- **Read requests are allowed** (the same words): the site may ask the player's computer for an allowlisted read, answered without a local confirmation. Off until the player turns it on locally; no write and no network call but the site's; results are private to the player. Decision 6 otherwise holds: no raw combat log line is ever sent, and every result is redacted of account-level identifiers first.

**Amendment (2026-12-15, M27-30; Accepted; owner decision in session the same day ("i accept"), the status edit made by the conductor on the owner's explicit instruction):** decision 2's "pushed live to an open page (Supabase Realtime)" becomes a poll. A signed-in page asks the site's own `GET /api/me/recent` every 20 s while it is visible. Realtime in the browser needs the player's access token in page script, which the security review of M27-30 found would let any injected script mint a lasting device login. The recap targets of the 2026-12-13 amendment are still met.

**Amendment (2026-12-15, owner answers in session after the overnight run):**
- **Sync bounds confirmed (M26-28):** 5,000 matches, 100,000 opponent rows, 50 characters and 32 MiB of reports per player; 120 accepted calls per device and 240 per player in any 10 minutes; at most 10 devices that are not revoked ("confirm").
- **Account delete refuses when the art files cannot be removed (M27-31):** the delete and unlink routes remove the player's `player-art/<id>/` files first; if that fails they answer 502 `art-kept` and keep the account, so a lasting Storage outage blocks deletion until it recovers. The alternative (delete anyway and let the daily `art_orphans()` sweep remove the files) was not taken ("i accept").
- **Blizzard API parsers keep constructed fixtures labelled `[verify]`** (lookup M26-10, sign-in M26-09, item search M27-25) until the owner has a recorded capture with an API client (tickets M26-23, M26-36). This is a known deviation from L8's real-capture rule for Blizzard API JSON, listed as an owner to-do, not a new exemption.
- **The companion's tray icon and start-at-login (M26-30)** need a GUI library or a second FFI site (ADR-0030, `.claude/rules/lab.md`); the owner asked for a best-practice recommendation, which will arrive as a Proposed ADR.

**Amendment (2026-12-15, owner decision; recorded by the conductor on the owner's explicit instruction): the setup summary counts as the first packet shown.** In `wowlab sync setup` (M26-43) the player sees one summary line per character and is offered the whole packet before being asked to send. A yes to sending marks the first packet as shown, whether or not the player opened the whole packet, so the companion may then send. This applies to `sync setup` only: `wowlab sync` still prints the whole packet on its first send. It does not cover the crew book, which `setup` never opts into. Asked "Should the short summary count as shown?", the owner answered "yes it counts". Setup names the site in the question it asks before sending.

**Amendment (2026-12-15, owner decision): the site address will come from a pasted line.** For `sync setup`, the site will show one line holding its address, publishable key and login code, rather than the package building them in ("b" to the three options offered). This is not built yet: until it is, the address and key are set with `wowlab sync config`. Conductor's note for the ticket that builds it, not an owner decision: a pasted line can name any site, so setup should name the host and ask before it sends anything there, the login code included.

**Amendment (2026-12-21, owner decision; recorded by the conductor on the owner's explicit instruction): one yes in `wowlab setup` is enough for the companion to start sending, also when there is nothing to preview yet.** Right after the lab-addon is installed a new player has no character record, so the first packet cannot be shown. `wowlab setup` (M30-02) then lists what will be sent for each named character and to which site, and asks once, with No as the default. A yes counts as the first packet shown, and the companion sends by itself after the player has played. It covers `wowlab setup` only, the characters and scopes named in that question only, and never the crew book. `wowlab sync` still prints the whole packet on its first send. Asked "Is one yes during setup enough for the companion to start sending?", the owner answered "Yes, one yes is enough".

**Amendment (2026-12-22, owner decision in session, "yes, switch to the smaller plan"; recorded by the conductor on the owner's explicit instruction): the product is made smaller, and a test with real people decides its future.** The owner asked for a review of whether wowlab is worth improving. The conductor had four AI reviewers look at it (market, new player, engineering, skeptic) and reported to the owner that each voted to shrink it. The owner's own answers settled what to keep: success is "Me and my friends use it", and what they would miss is gear and twink help, and keybinds, macros and backups.
- **The centre moves:** gear and twink help, keybinds and macros, and backups come first on the site, in the README and in the wiki. This takes the place of decision 1's "every match you play, recapped automatically" as what the product leads with.
- **Until about 2026-12-28, only this is built:** setup in one command, Windows, the safety of the tests, the README, the wiki, and release v0.8.0. M30-08 is finished because it was under way.
- **Frozen, not removed:** recaps, the crew book, 3D, looks, market, practice, the coach's further parts and new addon sources keep working and get bug fixes only. Their open tickets wait.
- **Then four weeks of testing with no new features.** Two tests:
  1. By 2027-01-05, the owner's first friend sets it up in under 30 minutes, with the owner not touching that computer.
  2. By 2027-01-26, at least 3 friends have each used it on 3 or more days without being reminded.
- **What follows:** if both pass, the owner picks the next work from what those players asked for. If one passes, only what blocked the other is fixed. If both fail, building for other people stops and wowlab stays the owner's own tool. These tests replace the kill rule in Consequences (fewer than 20 weekly syncers 30 days after an announcement), which the amendment of 2026-12-13 had left standing.

**Amendment (2026-12-22, owner decision in session; recorded by the conductor on the owner's explicit instruction): wowlab becomes Sandgraal, for the whole journey through Forever.** The owner said "we will need to change the name of wowlab everywhere" and to "refocus away from twinks (i think ppl hate that name) but still keep" the brackets that end in 9, as a place to build up a character and enjoy the journey through Forever. They first picked "Everforward" from four names the conductor offered, then dropped it the same night because the name was already in use elsewhere ("if names are taken we are not unique enuff"), and chose their own: "sandgraal". It is their GitHub name and the name of one of their characters.
- **The name:** Sandgraal, everywhere a player or contributor meets it: site, repository, Supabase and Vercel projects, package, command, addon and its saved data, data folder, README and wiki. Records of the past keep the old name: this file's earlier text, handoffs, git history, published releases, and real captures, which are never edited. The Supabase project gets the new name; its address cannot change. (Conductor's note: the repository `sandgraal/sandgraal` already exists as the owner's GitHub profile, so the project's repository needs another name.)
- **The words:** nothing a player reads says "twink". The brackets that end in 9 stay, for any player who wants to reach them. The conductor's wording for them is "ready for 29" and "your next 9". The gear, keybind and backup centre of the smaller plan stays, and so do its freeze and its two tests.
- **The promise is kept true (conductor's plan, told to the owner before they chose):** the site is open to every player, and says it helps at every level only with what it has. Help with quests, dungeons or professions is not claimed and not built without the owner's pick after the test period.
- **Order (conductor's plan):** the rename lands in one go after the open M30 branches and before the README, the wiki and v0.8.0, so that no friend installs under the old name.

**Amendment (2026-12-22, owner decision in session; recorded by the conductor on the owner's explicit instruction): the project has a character, Sandgraal, with his own story.** The owner asked for "something like sandgraals project", with "the whole warlock backstory and all of our video and game ideas tied to that". The conductor wrote a first story and the owner answered "Yes, that's him". The story, the voice and their limits are in `docs/SANDGRAAL.md`.
- **Now (conductor's plan, told to the owner with the story):** a story page and his voice on the site, as part of M30-15. Setup, buttons, errors and consent stay in plain words.
- **Later (conductor's suggested order):** a comic, a video and a game. None is a ticket yet, none is an app feature, and the smaller plan's freeze is unchanged; the owner picks what comes first.
- **His world is original.** It takes no places, characters, story or art from Warcraft or any other work.

**Amendment (2026-12-22, 10:27 UTC, the owner's words in the hub project, recorded by the session there): the app is not named Sandgraal, and it is about getting stronger.** This replaces the name and the wording in the two amendments above. The owner wrote: "the app no, i want that to be more normally named not sandgraal my name that is for uniqueness, i do like battleground and think we shoul back away from the idea of [the word in question] and never say it again. this app is for u to use during your wow advenbture, always seeking to ber th most pwerful you can."
- **The name: Battlehoned**, picked by the owner on a decision card at 10:34 UTC the same day, from three names searched for first. "The new name" in the tickets means it; the command, package and import name are `battlehoned`. No project uses it on PyPI, npm or GitHub. A wider web search after the pick found it as the name of an ability in the game Neverwinter; no app, addon or company was found. Told this, the owner kept the name on a second card (10:36 UTC). The CurseForge and Wago sites could not be opened from that session, so the owner checks both by hand before the rename starts. The method, order and traps already written down stay as they are.
- **The purpose:** a companion for your whole adventure that helps you become as powerful as you can. Battlegrounds are one place you use that power.
- **The words:** the idea of holding a character back at a level for easy fights is dropped, along with its word. This session's reading, for the owner to correct: gear lists for the levels ending in 9 stay as data, shown as gear for your level, and "your next 9" becomes "your next upgrade".
- **Not decided:** whether Sandgraal stays as the character and voice of the site. His story says he "prefers to stop just short" of real power, which now contradicts the purpose, so no story page is built until the owner says.
- **Unchanged:** the freeze and the two tests. The purpose allows for quests, dungeons, talents and professions later; it does not start them.

**Amendment (2026-12-22, owner decision in session; recorded by the conductor on the owner's explicit instruction): the first send shows a short list, not the whole packet.** This replaces the sentence in the amendments of 2026-12-15 and 2026-12-21 that `wowlab sync` still prints the whole packet on its first send. The owner met the whole packet as a screen of raw data in front of the y/N, and said yes to the list.

- `wowlab sync --show` and the first send of `wowlab sync` list each character, the kinds of data that go, and the number of crew book players, then ask.
- The list leaves out the contents of each report, the talent string itself, and matches after the first 15. It names the command that prints everything, `wowlab sync --dry-run --json`.
- Unchanged: nothing is sent before the yes, and the crew book needs its own yes.

**Amendment (2026-12-22, owner decision in session; recorded by the conductor on the owner's explicit instruction): M30-17 is an exception to the freeze.** Asked whether to add one bright keep-or-sell line on items to this week's build, the owner said "Yes, add it". It is a read-only display in the lab-addon (ADR-0026) that asks another installed addon, ItemTree, through the API that addon publishes for this. It stores and sends nothing. The rest of the freeze stands.

**Amendment (2026-12-22, owner decision in session; recorded by the conductor on the owner's explicit instruction): the glue, not another addon.** This withdraws the amendment just above, and M30-17 with it. The owner wrote: "my addon isnt for keep or sell tooltips, there are already many good ones [...] part of the project initiative is we use what we have, build when nothing exists" (spelling tidied), and then "Yes, the glue".

- **The rule (owner):** use what exists, and build only when nothing does the job.
- **How it is applied (conductor's reading, for the owner to correct):** a proposal or ticket for a new feature names what was searched and what was found. Showing again what another addon already shows is a duplicate, even when the answer comes from that addon.
- **What it is:** Battlehoned uses the addons a player already runs, brings what they know together in one place, and changes a player's setup from outside the game, with a backup first and an undo.
- **The lab-addon (told to the owner before their yes: it shrinks to recording only what no other addon saves).** New work on it follows that from now on. It also gets no new in-game displays (conductor's reading). This freezes decision 10's tooltip where it stands: the crew line that is built stays until the hand-over below, and nothing is added to it. The addon's case for being on CurseForge no longer rests on a tooltip.
- **Withdrawn:** M30-17, by the owner (ItemTree does it), and M30-16, which the conductor proposed to drop in the table the owner answered (Forever Leveling BiS and UpgradeScout do it in game).
- **Nothing already built is removed yet.** Candidates to hand over, each only after the owner has tried the replacement in game: notes on a player's tooltip (Social Diary), battleground history and nemesis (Forever Sentinel PVP, NemesisPvP), boss logging (DBM's own option, off by default; whether it covers normal dungeons is **[verify]**).
- **What a search on 2026-12-22 found for the two halves of the glue** (project pages read, nothing tested):
  - Reading a character out of the game is common: ForeverLink, WoW Tools Forever and others do it. Only WoW Tools Forever states that it reads other addons' data, and that is auction prices.
  - Copying a whole setup is covered: Copycat Settings in game, with a backup and undo, and SyncCrate for the `AddOns` and `WTF` folders between computers.
  - Not found: changing single keybinds or macros from a website with advice, a backup and an undo; and one place that combines several addons' data for a player.
- **Limits when reading another addon's saved data (conductor's plan):** read only, and each source is opted into before anything from it is sent. No addon's code or shipped data is copied, and other players' names stay private to the uploader.
- **Unchanged:** the freeze, the two tests, and the setup, Windows and rename work under way. No glue feature is built before the owner picks one.

**Amendment (2026-12-23, 00:11 UTC, the owner's words in the hub project, recorded by the session there): Sandgraal is the app's voice.** The owner wrote: "Sandgraal stays as the app's voice". This settles the "Not decided" point in the amendment of 2026-12-22, 10:27 UTC.
- **The name does not change:** the app is Battlehoned. Sandgraal speaks in it, and "Sandgraal" never names the app.
- **Where he speaks:** as `docs/SANDGRAAL.md` says. Setup, buttons, errors, privacy and consent stay in plain words.
- **When (this session's plan, for the owner to correct):** M30-21, after the friend test, unless the owner asks for it sooner. v0.8.0 does not wait for it, and the freeze is unchanged. The owner sees a short sample of lines first.
- **The story's last paragraph changes:** it said he "prefers to stop just short" of real power, which contradicted the purpose. The owner picked the new words on a decision card at 00:14 UTC: "He wants all the power there is, and he writes down what each piece cost him. Now he's letting you use the book. He says it isn't kindness."

**Amendment (2026-12-23, owner decision in session; recorded by the conductor): v0.8.1 is an exception to the freeze.** After using v0.8.0 the owner was offered a list of fixes before the friend test and said "start on v0.8.1". It holds M30-22 to M30-24. Two of them add behaviour: `char upgrades` opens with the five best next steps, and the companion downloads the item data by itself after a game update, for a player who downloaded it before. The rest of the freeze stands.


---

**Amendment (2026-12-23, owner decision in session: "Start phase 1"):** one polish wave is allowed inside the freeze. After v0.8.1 the owner read the README and the wiki and used the site, and found it "still new and not checked". Milestone M31 rewords and reorders the pages a player sees first, including pages of frozen areas (match recaps, the 3D box on the character page), fixes or hides gear slots that come up "Not scored", and has every button pressed with real data. It adds no feature, page or data, and the two tests and their dates are unchanged. The findings and the page rules are in `docs/handoffs/M31-first-five-minutes.md`.

**Amendment (2026-12-24, owner decision in session: "Build it now"):** one addition to the polish wave M31. Signed in, the home page shows the player's own characters, their next gear steps, their last match and last backup, and links to their keys (M31-17). It uses only data the site already holds and stores nothing new. The rest of the freeze, the two tests and their dates are unchanged.

**Amendment (2026-12-24, owner decision in session: "Yes, 30 days"):** a sign-in on the site lasts 30 days instead of one hour. The session is renewed in the background with a refresh token kept in a cookie that page scripts cannot read, and Sign out ends it at once. The accepted cost: on a shared computer someone could open the site while the player is still signed in. What the site keeps about a player, and Blizzard's 30-day limit on its data, are unchanged (M31-18).

**Amendment (2026-12-24, owner decision in session: "Yes, download it"):** the companion downloads the game's talent tables, and the names of classes, specializations and professions, by itself, as it does the item tables (amendment of 2026-12-23): only for a player who said yes to downloading the item data, and only while every version of the game is closed. They come from wago.tools, which is sent the game version and nothing about the player. Setup's question and `docs/NETWORK.md` say so before it ships (M31-19).

**Amendment (2026-12-25, owner decision in session; recorded by the conductor):** the owner does the setup test of 2027-01-05 themself. The amendment of 2026-12-22 has the owner's first friend set it up in under 30 minutes, with the owner not touching that computer. The owner said "i will test myself from there instead of asking", and then "yes, proton for playing and a windows vm for testing": Windows 11 in a virtual machine on their Ubuntu laptop, with `docs/handoffs/M31-22-windows-test.md`. It shows whether Battlehoned works on Windows. It does not show whether someone new can set it up alone; that is left to the test of 2027-01-26 with at least 3 friends, which stays as it is.

**Amendment (2026-12-28, owner decision in another project's session; recorded by the session there):** both tests are dropped. This replaces the two tests and "What follows" in the amendment of 2026-12-22, and the amendment of 2026-12-25. Asked whether to set up a Windows machine for the test, the owner said no, because it no longer matters whether other people take the app up.
- **What it means:** Battlehoned stays the owner's own tool, and use by others is not a measure of it.
- **Unchanged:** what is frozen stays frozen until the owner picks the next work or asks for a ticket by name. Nothing is removed, the site and the releases stay up, and it is still said that nobody has run it on a real Windows PC.

## ADR-0051 — TypeScript and Next.js for the web app, only under `web/`

**Status:** Accepted (2026-12-13; proposed the same day). Accepted 2026-12-13: owner decision in session ("Accept both"). The conductor made the status edit on the owner's explicit instruction. Drafted by the conductor from the owner's pick in session on 2026-12-13 ("TypeScript + Next.js").

**Context:** ADR-0030 admits each language with its purpose, its one place, how it is verified and what it may not do. It names npm, bundlers and compilers as things that need an ADR. The web app of ADR-0050 runs on Vercel, signs in with Battle.net and stores data in Supabase. All three have first-class TypeScript support, and Python on Vercel is a second-class runtime.

**Decision:**
- **Purpose:** the public site of ADR-0050: pages, its server routes, the sync endpoint the companion and the CLI call, and the share-card images. The companion itself stays Python, built with PyInstaller (ADR-0038).
- **Where:** only under `web/`. There, TypeScript in strict mode on Next.js (App Router), with Node 22 LTS as the runtime. The dependencies are pinned by `web/package-lock.json` and installed with `npm ci`. No TypeScript, npm or bundler anywhere else in the repository. The Python package, its templates and `lab/addon/` are unchanged.
- **Verified by:**
  - a CI job, "Web: lint, typecheck, tests", that runs `npm ci`, `tsc --noEmit`, ESLint, the unit tests (Vitest) and the browser tests (the Playwright that ADR-0042 already pins);
  - Dependabot for `web/`;
  - the job becomes a required check once it is green.
- **May not:**
  - read a game install;
  - run Lua or any game file;
  - reimplement a parser that exists in Python. The site consumes the `--json` reports, and their shapes are generated from the Pydantic models into TypeScript types by a script, so the two cannot drift.
  - No other JavaScript framework or runtime may be added without an ADR.
- **The ADR-0042 limit is narrowed:** Node stays CI-only for the local tool, and becomes a runtime only for `web/` on Vercel.

**Consequences:**
- `AGENTS.md` "Conventions" gains a TypeScript line on acceptance.
- `make ci` gains a `web` target, and `.claude/rules/` gains a `web.md` that loads for `web/**`.
- The agents' worktrees need Node. `docs/SETUP.md` records the install, and `.worktreeinclude` stays without `node_modules`.
- Tickets: M26-01 onward, filed after both ADRs are accepted.

## ADR-0052 — Pull requests run the Python tests they can affect; the full suite runs on main and nightly

**Status:** Accepted (2026-12-14; proposed the same day). Owner decision in session ("write up the ticket and ADR and I already approved them"). The conductor made the status edit on the owner's explicit instruction. Drafted by the conductor in session on 2026-12-14.

**Context:**
- Every pull request that is not docs-only runs the whole Python suite ("Lint, typecheck, tests"). That is about 1,050 test files (counted 2026-12-14), 423 of them review probes under `lab/core/tests/review/`. The last green run on `main` took about 80 minutes (18:43 to 20:05 UTC on 2026-12-14).
- PR #902 changed only harness files and docs, and waited about 80 minutes on a suite that tests none of them.
- ADR-0050 froze `wowlab ui` at the M25 release and dropped several areas (the 3D viewer and asset pipeline, looks, art, market, sv merge, the talent planner, simc). Their tests still run on every pull request.
- Precedents in `ci.yml`: a docs-only pull request already runs a trivial, genuinely successful step in place of the suite. The lab-addon mutation probes already run on a pull request only when their paths change, and every night in `nightly.yml` (owner, 2026-11-18, M15-21).
- `nightly.yml` already runs the full suite daily.

**Decision:**
1. **Pull requests with no Python surface do not run the whole Python suite.** A Python surface is anything under `lab/`, `scripts/`, `tests/` or `.github/`, `pyproject.toml`, `uv.lock`, the Makefile, or a doc a test reads (`doc_tests`).
   - A pull request with no Python surface runs the job's narrow form instead. Such a pull request touches only:
     - `.claude/`, `AGENTS.md`, `CLAUDE.md` and other harness files;
     - `web/`;
     - docs.
   - The narrow form runs every Python test that reads one of those paths:
     - `tests/repo`, `tests/harness`, `tests/scripts` and `tests/web` (whose migration and report-fixture tests read `web/`, with the Postgres service they need);
     - any test elsewhere that reads them, such as `lab/core/tests/test_sync*.py`, which reads `web/`, and the tests that read `.claude/`, `AGENTS.md` or `CLAUDE.md`.

     That list is found by grep, kept in one place, and pinned by a test that fails when a new test starts reading those paths. This follows `doc_tests` and `tests/repo/test_doc_tests_filter.py`.
   - The narrow form still reports as "Lint, typecheck, tests", with a genuine SUCCESS, never skipped. The "Agent harness" required job is unchanged.
2. **Pull requests run the core plus the areas they touch.**
   - The core is always run: `guard`, `luadata`, `proposal`, the format parsers and their round-trip tests, the L1 read sweeps, the companion and sync code, and any test a ticket names.
   - Tests of frozen or dropped areas, and the review probes, run on a pull request only when a path they grade changes. This follows the `addon_probes` pattern, with the map kept in one place and pinned by a test, as `tests/repo/test_addon_mutation_marking.py` pins the addon list.
   - A failure of the path filter runs everything.
3. **Pushes to `main` and the nightly run keep the full suite.** A break that a pull request's subset missed shows on `main` within its run, and the conductor files a fix ticket for it.
4. **The slowest tests are measured and fixed.** One CI run's `--durations` report names them. Each is made faster without weakening what it grades, or marked `serial` or moved behind the area filter. The load-bearing graders (`luadata.py`, `guard.py`, `proposal.py`) change only through a `[TEST]` ticket (ADR-0013).

**Consequences:**
- A harness, docs or `web/` pull request merges in minutes, and a typical code pull request in well under the current 80 minutes.
- `make test` and `make ci` are unchanged locally.
- A ticket is still done when CI is green on its pull request. Its subset now counts as "green", so a break in an untouched area can reach `main`. Decision 3 bounds the risk to one run on `main` and one night.
- `pr-shepherd` and its CI wait need no change: the suite job still reports SUCCESS by name. The CI wait is `scripts/wait_checks.py`, added by #902.
- Every change to `.github/` here is reviewed by `security-reviewer`.
- Tickets: M26-32 (measure and fix the slowest tests), M26-33 (decision 1), M26-34 (decisions 2 and 3).

---

## ADR-0053 — The companion's tray icon is an optional extra, and start-at-login is a per-user opt-in entry

**Status:** Accepted (2026-12-15; owner decision, "accept ADR-0053", the status edit made by the conductor on the owner's explicit instruction)

**Context:** ADR-0050 decision 9 makes the companion the uploader, a background program built from this package, and the ticket M26-30 describes its tray icon (Pause, Sync now, Open the site, Quit) and an opt-in start at login. Decision 9 also says it is double-clicked and built with PyInstaller (ADR-0038), Windows first and then macOS; that part is overtaken here. M26-30 shipped the headless loop, `wowlab companion` (#934), with `Companion.controls()` ready for a front end; the tray, the login entry and the launcher shape were left unbuilt because each needs a decision the rules reserve for the owner:

- ADR-0030 admits languages and toolchains one purpose at a time, and the runtime dependencies are limited to the list in `docs/LAB_PLAN.md` §6, so a GUI library is a new dependency.
- `.claude/rules/lab.md` allows one FFI site, `ui/_winjob.py` (owner ruling under ADR-0029, 2026-10-16); any other needs a new owner decision. L7 (ADR-0023) forbids anything aimed at the game client.
- ADR-0038 (PyInstaller, the double-click builds) is withdrawn (ADR-0031 amendment of 2026-11-30), so the old launcher shape is gone.

The owner's answers on 2026-12-15: the tray must work on macOS and Windows together; the tray library is an optional extra, not a core dependency; start at login is off by default and turned on with one command; the conductor chooses the rest by best practice.

**Decision:**

1. **The tray is an optional extra.** `wowlab[tray]`, an entry under `[project.optional-dependencies]` in `lab/core/pyproject.toml` (not a `[dependency-groups]` table, which `uv tool install wowlab[tray]` cannot install), installs `pystray` and `Pillow` (the icon image), plus whatever `pystray` itself declares for macOS (a pyobjc framework; the ticket reads its metadata and pins what it needs), as PEP 508 markers on `sys_platform`. Like every runtime dependency in that file, each is bounded at its next major version (M16-43), because players resolve without `uv.lock`; `uv.lock` pins the tested versions. The core's runtime dependency list does not change. The tray module imports the library lazily; without it `wowlab companion` runs headless as before, and `wowlab companion --tray` prints how to install the extra. `pystray` is LGPL-3.0 and `Pillow` is HPND: this repository is Apache-2.0, so the licence fit of an optional, separately installed LGPL package is **[verify]** before acceptance, and the owner should see it as open.
2. **The tray offers exactly the four controls `Companion.controls()` already has:** Pause or Resume, Sync now, Open the site, Quit. It opens no socket, makes no network call of its own, and starts the same loop a player can run by hand, so every consent gate holds (the first packet shown, the opted-in scopes, Pause).
3. **Platforms:** macOS and Windows. Linux keeps the headless companion only. The libraries' own native calls are third-party code and not a wowlab FFI site; wowlab adds no `ctypes` of its own, and the exception list in `.claude/rules/lab.md` stays `ui/_winjob.py` alone.
4. **Start at login is opt-in:** `wowlab companion login on|off|show`. On macOS it writes one per-user LaunchAgent property list in `~/Library/LaunchAgents`; on Windows it sets one value under `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` through the standard library's `winreg`. `login off` removes it. The entry runs `wowlab companion --tray`, resolved to the installed tool's path. Neither entry is inside a game install, so L2 is untouched; the plist write is a file write and is listed in `test_write_sites` as a deliberate site outside the install, and the registry write gets its own explicit test (a fake registry), because that scanner looks for file writes. Each has a test on a temporary home folder. Nothing is started by wowlab without the player running `login on`.
5. **No launcher or packaging is added.** The player installs the way they already do (`uv tool install`); ADR-0038 stays withdrawn.

**Consequences:**

- Players who want it get one-click Pause from the menu bar or system tray; everyone else keeps a dependency-free core.
- Two operating systems' tray backends have to keep working with a pinned optional library. CI cannot show a tray, so the tests mock the library and the real icon is an owner check on each platform (listed with the Windows timing check of M26-30).
- On acceptance: ADR-0050 decision 9 gets a dated amendment (the launcher is `uv tool install` and an optional tray, not PyInstaller), the M26-30 ticket text "(a `wowlab companion` command, a PyInstaller-free launcher, or a new ADR)" is aligned, ADR-0030 gains an "Amended by" line and its list gains "`pystray` and `Pillow`, optional, under ADR-0053"; `AGENTS.md` "Conventions" and `.claude/rules/lab.md` name them as they name ADR-0034 and ADR-0035; `docs/LAB_PLAN.md` §6 lists the optional extra; the M26-30 tray and login tickets are filed (by the conductor, from this ADR).
- The licence fit of `pystray` (LGPL-3.0) with this Apache-2.0 repository stays **[verify]**: the ticket that adds the extra checks it before the dependency lands, and reports to the owner if it does not fit.
- The tray and login entry are built under tickets the conductor files from this ADR; the headless companion works as merged.

**Amendment (2026-12-16):** the licence **[verify]** above is checked (M26-40, #958; the implementer's and the code reviewer's reading, not legal advice). `pystray` is LGPL-3.0, `Pillow` MIT-CMU, pyobjc and `six` MIT; all are installed separately from PyPI as an optional extra, unmodified, not vendored and not in the wheel, which fits this Apache-2.0 repository.

---

## ADR-0054 — Changes queued on the site are applied by the companion without a second confirmation

**Status:** Accepted (2026-12-15; owner decision, the status edit was made by the conductor on the owner's explicit instruction)

**Context:** ADR-0050's amendment of 2026-12-14 (decision 9) says a plan queued on the site never applies without a confirmation on the player's machine. The owner, reviewing the site on 2026-12-15, wants working buttons. First: "when you click Update or Restore on the site the companion should just do it (backing up first)". Then, told that this breaks the standing rule that nothing from the site changes their computer without approval there: "get rid of that standing rule. i want to make this easy and efficient and not have stupid guardrails that do nothing".

**Decision:** Pressing a button on the site is the player's approval, for every plan kind. `wowlab companion` applies each pending plan as soon as it can, and `wowlab sync apply` applies pending plans without asking. There is no per-computer opt-in. A plan that changes the install still goes through `guard` as L2 requires: the client closed, allowlisted paths, a snapshot first, journaled, atomic, undoable; it is reported with its snapshot so it can be undone. A plan that changes only wowlab's own data folder (notes, links, practice, saved talent plans and looks, profiles, market and share data, pins) does not go through `guard` and has no snapshot and no undo. A plan that cannot run yet (the client is running) waits, and still expires after 24 hours. Pause holds plans, as it holds everything the companion does (ADR-0053). Each applied or refused plan is printed and reported back to the site. The site still never writes to a machine itself, and nothing on the machine listens for it.

The owner's words settle that no confirmation is asked. That no opt-in is asked either, and that the hand-run `wowlab sync apply` stops asking too, is the conductor's reading of "easy and efficient"; the owner can reverse either.

**Supersedes:** ADR-0050's amendment of 2026-12-14 on decision 9, in the parts that require a confirmation on the player's machine. **Amends** ADR-0043 decision 3 for site plans only: a button pressed on the site counts as the player's click and confirmation for an addon check, install or update, so the companion may fetch it. Nothing else in ADR-0043 changes: no fetch at start or on a timer, and no auto-update.

**Consequences:** One click is enough while the companion runs. The confirmation was the one check that did not depend on the site: without it, someone who can act as the player on the site (a stolen session, a fault or compromise of the site) can have the player's computer do anything a plan can do: change macros, key bindings and addon settings; install or update addon code the game runs, choosing the release of an installed addon's repository or the lab-addon; restore a snapshot or undo, which can revert or remove later files; and change or clear data-folder records that have no undo. The owner accepted removing the confirmation. Site sign-in and plan queueing are now a write path and get security review. Start-at-login (ADR-0053) matters more, since plans wait, and expire, while no companion runs.

---

## ADR-0055 — `wowlab ui` and the local art tools are removed; the site and the command line are the product

**Status:** Accepted (2026-12-16; owner decision in session: "wipe it too" for `wowlab ui`, "yes remove [the] art stack", then "accept ADR-0055"; the status edit was made by the conductor on the owner's explicit instruction)

**Context:** ADR-0050 (amendments of 2026-12-14) froze `wowlab ui` at the M25 release and moved what it did to the public site (M27, M28). The owner has since decided that nobody else has used wowlab, nobody upgrades from anything, and everything is new: the first public release (v0.7.0) should carry no older way of doing things. The local web app and its supporting parts now serve nobody the site and the command line do not:

- `wowlab ui` is a local server with about 2,900 lines of Python, a 16,000-line page script, vendored three.js, eight font files, favicons, and about 100 test files with a browser test tool (ADR-0027, 0029, 0034, 0035, 0042, 0045, 0046).
- The art tools (`wowlab art`, SteamGridDB and its key, the picture cache, ADR-0041) exist to put pictures in that app. The site has its own art and its own place for the player's own pictures.
- The parity audit of 2026-12-17 found the site or the command line cover what the app did, except what is listed under Consequences.

**Decision:**

1. **`wowlab ui` is removed:** the `ui` package (including `ui/_winjob.py`, the one permitted `ctypes` site of `.claude/rules/lab.md`, which goes with it and ends that exception), its templates, vendored library, fonts and icons, the `wowlab ui` command, its tests and generated files, and the Python-side browser test tool (`.github/playwright`) and its CI steps. The web app's own Playwright job under `web/` stays.
2. **The art stack is removed:** the `wowlab art` commands, the SteamGridDB reader and its key handling, the art store and the data files that fed them, and the art lines of `doctor` and the disclosure text. `pictures.py` stays: the character and crew commands use it to read icon addresses from the player's own game tables. The site's art and the player's own pictures on the site stay.
3. **Nothing the site and the companion use is removed.** The command-line-only reasons that the site's command list shows move to a module the command line owns before the package is deleted. The modules the command line and the companion share stay.
4. **Applied database migrations are never edited.** The files that read the owner's own saved data (crew book, lab-addon save files, snapshots and the write gate's journal) stay; they are not "the old system".
5. **Wording follows:** help text, documentation and the README stop naming `wowlab ui`, earlier versions, and the withdrawn Mac and Windows apps. The release notes start from the first release.

**Supersedes:** ADR-0029 (the `wowlab ui` local server), ADR-0034 (vendored three.js), ADR-0035 (fonts in the package), ADR-0041 (art in `wowlab ui`), ADR-0045 (site icons for the local app), and ADR-0046 (handing an uploaded image to `wowlab art add`). **Amends:** ADR-0027 (it stays for `looks page` only), ADR-0042 (it stays for `web/`'s own browser tests; only the local app's tool under `.github/playwright` goes), ADR-0030 (the vendored-library, font and icon lines and the local app's browser test tool line are dropped), and ADR-0050 (the "frozen at M25" text becomes "removed"). ADR-0043 and ADR-0044 are unaffected.

**Consequences:**

- One product surface to build, review and secure; about 70,000 lines and a browser test job go. The security reviewer no longer has a local server to guard.
- Lost, and not replaced for now: the SteamGridDB art picker and the art the local app drew from the game's files (publishing game art is forbidden anyway, AGENTS.md); `doctor --json` loses its art report, a change to the output the site's types are generated from; working with no account and no companion (the site needs a sync); "run it now" with live output (the site gives a command to copy); spell lookup until M27-32 lands; the player's own Blizzard API client fetch and crew portraits; the commands that download names, spell timings and talent tables become command-line only; the twink panel and the 3D paperdoll are partial on the site.
- The order is: this record, a refactor that moves what must stay, the deletion, then the wording sweep and the constitution and harness lines (`AGENTS.md`, `CLAUDE.md`, `.claude/rules`, `.claude/agents`, which a subagent cannot edit).
- This record is Accepted, so the deletion (M29-03) may merge once its reviews are clean.

## ADR-0056 — GSE-Architect is kept under `gse/`, not built or shipped, until each part is ported or dropped

**Status:** Proposed (2026-12-20). Drafted on the owner's acceptance of the repository audit's proposal to fold `sandgraal/GSE-Architect` into wowlab; the owner archived GSE-Architect the same day.

**Context:** GSE-Architect is a TypeScript pnpm workspace for GSE 3.x macros: a codec that also encodes, a compiler, a click simulator, a 45-rule validator, rotation templates for 40 specs, versioned spell data and a Next.js editor. wowlab already reads `!GSE3!` strings in Python (`sharestring`, M22-19) but cannot write, compile or validate them, and has no real `!GSE3!` fixture (an L8 gap). ADR-0051 allows TypeScript only under `web/` and forbids reimplementing a Python parser there. Archiving GSE-Architect alone would leave its code and history in a repository nobody opens.

**Decision:**
- GSE-Architect is imported with its full history by a subtree merge into `gse/`. Its agent harness and GitHub settings are removed from the tree; its `AGENTS.md` becomes `gse/docs/CONSTITUTION.md`.
- `gse/` is **kept, not shipped**: no CI job, no Vercel build, no dependency of `lab/` or `web/`, no Dependabot entry. It is an exception to ADR-0051's "only under `web/`" for storage only; nothing in it runs as part of wowlab.
- Each part leaves `gse/` only by a ticket that ports it under wowlab's rules or deletes it:
  - the GSE-Architect fixtures, through `scripts/lab_capture.py`, into `lab/core/tests/fixtures/` for `sharestring`;
  - the validator's rule catalogue and the levelling rules (`docs/MACRO_CONVENTIONS.md`), into the macro advice of M28-07;
  - the encoder and compiler, only if a ticket needs to write `!GSE3!`; whether that is Python in `lab/core` or TypeScript in `web/` is decided then;
  - the editor and wizard, as a `web/` page or not at all.
- When `gse/` is empty, this record is superseded and the exception ends.

**Consequences:**
- The repository is public and Apache-2.0; GSE-Architect was private with no licence. Merging this publishes its code and history under wowlab's licence.
- About 480 files and 5 MB join the tree. `pytest`'s `testpaths` do not reach them, and ruff excludes `gse/` (two research scripts there are Python).
- `AGENTS.md` "Conventions" would gain one line naming `gse/` as stored, not built (owner edit).
