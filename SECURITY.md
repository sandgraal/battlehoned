# Security

battlehoned is a local-only tool in a public repository. Other players may
install it from a tagged GitHub release and run it on their own machine
(ADR-0031). There is still no service, no account system and no upload, so
the things that can go wrong are narrow: the tool damaging the install it
works on, the tool doing more than it says, and personal data reaching this
public repository, inside a fixture or inside something a player pastes.

## Reporting

Use GitHub's private vulnerability reporting on this repository
(Security → Report a vulnerability). Please do not open a public issue for a
security or privacy problem. You will get an acknowledgement within a few
days.

### If you are a player

Report a problem with your own install privately as above, or as an issue
if it is not a security or privacy problem. Paste only redacted output
(`battlehoned doctor --redact`), never your character, realm or
account folder names, your BattleTag or your home path. If you pasted one
by mistake, edit it out and tell us; a public issue keeps its edit history.

### A leaked identifier in a fixture

Fixtures under `lab/core/tests/fixtures/` are real captures that were
scrubbed by `scripts/lab_capture.py` (the capture tool, ticket M10-02).
Character and realm names are not identifiers there: they are visible to
anyone in the game, and since 2026-10-17 the capture tool keeps them as they
are (ADR-0019 amendment, M13-49). What identifies an account is an account
folder name that is not a pseudonym, an email address, a BattleTag, a real
name, a home path that carries a login, or a `Player-<n>-<hex>` GUID that is
not a pseudonym. If you find one of these in a fixture, do this:

1. Report it privately as above. **Do not quote the identifier in a public
   issue, PR or commit message**; that publishes it a second time. Give the
   file path and the line or byte offset.
2. The owner removes the file, rewrites history for it if the identifier is
   sensitive (a deleted file is still in the git history of a public repo),
   and adds the pattern to the scrub tool's refusal list with a test, so the
   same shape cannot pass again.
3. The fix is not complete until the tool refuses the original input.

## Scope and commitments

- **The install.** Every write into a game install goes through one gate
  (`battlehoned.guard`, ADR-0021): client closed, allowlisted subtree,
  snapshot first, atomic replace, rollback on error. A write that bypasses
  it, a path that escapes the allowlist (traversal, symlink, case variant),
  or a loss of data the gate should have been able to undo is a
  vulnerability.
- **No Lua execution.** SavedVariables and other Lua-syntax files are parsed
  as data by a literal-only parser with bounds. Input that gets evaluated,
  or that crashes or exhausts the parser instead of raising, is a
  vulnerability.
- **The client.** No process memory access, injection, packet handling or
  input automation (ADR-0023). `psutil` lists processes and nothing else.
  Code that crosses that line is a vulnerability, whatever its intent.
- **What leaves the machine, and only that.** The network traffic is
  downloading public game tables, the Blizzard profile fetch (`battlehoned
  blizzard fetch`; ADR-0040 (2)), the GitHub addon requests, opt-in sync
  with the companion, and a link you click opens in your own browser, carrying a character's name, realm, region and guild, and
  game ids to that site. Anything that transmits data read from an install
  is a vulnerability, with these exceptions, each held to its limits:
  - that link and the Blizzard profile fetch, below;
  - the GitHub addon requests (`battlehoned addons updates`, `addons install`,
    `addons update`; ADR-0043): only on a command or a plan the player
    queued, to `api.github.com` with the repository's owner and name (which
    may come from an addon's TOC file or an addon app's record) and nothing
    else of the install, a redirect followed only to a GitHub address
    battlehoned lists, and the archive download refused on any other address;
  - opt-in sync and the companion (`battlehoned sync`, `battlehoned companion`;
    ADR-0050, ADR-0054): only to the site the player set up, with no
    redirect, only for the characters and scopes the player opted into, the
    whole of what would go shown first; when a report is built,
    account folder names are removed from it and every path in it is cut to
    its place in the game folder or a placeholder, and at send time a
    report that still holds an email address, a BattleTag, a GUID or a home
    folder's path is refused. The companion sends each new or finished match under the same
    scopes without asking each time, and fetches the plans queued on the
    site every 30 seconds while it runs, is not paused and the game is
    closed; it never listens
    on a socket. A link's address (ADR-0019 and ADR-0031, amendments of 2026-10-19
  and 2026-11-23) never holds a path, the token, a Battle.net account folder
  name, an email or a BattleTag; battlehoned never requests it, and only the
  player's click sends it, from the player's own browser. The fetch runs
  only on a command or a click, with the player's own API client from
  develop.battle.net, over https to Blizzard's own hosts with no redirect to
  another host; it names the region, the game and the character's names,
  and sends the client ID and secret only to Blizzard's sign-in address.
  Anything else it sends, any other host it reaches, or a request made
  without the player asking, is a vulnerability. The picture
  addresses in battlehoned's reports (ADR-0040 (1)) are never requested by
  battlehoned and point at exactly two origins: Wowhead's icon CDN
  (`https://wow.zamimg.com`, the address naming the icon, from the game
  tables) and Blizzard's render host (`https://render.worldofwarcraft.com`,
  the path a saved profile fetch returned). A picture address that is not
  built and checked by battlehoned from those is a vulnerability.
- **Secrets.** The project needs no credentials of its own. The player's
  Blizzard API client and addon site keys are kept 0600 in battlehoned's settings
  folder, and the sync device token in battlehoned's data folder, readable only
  by the player (never in the install or the repository); the secret, a key
  or the token appearing in any output, log,
  report, saved fetch or error message is a vulnerability. gitleaks runs on every
  commit and on full history in CI; push protection is enabled.
- **CI.** Workflow permissions are least-privilege; secrets are unavailable
  to fork and Dependabot runs.

There is no bug bounty. Credit is given in the fix's commit unless you
prefer otherwise.
