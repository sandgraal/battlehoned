# Machine setup

battlehoned targets machines without a system package manager. Every tool below
installs into the user's home directory from a verified release artifact.
On Homebrew, apt or winget, install the same versions your own way.

## Required

| Tool | Version | Why |
|---|---|---|
| uv | 0.12.12 | Python toolchain; provisions Python 3.12 itself |
| Python 3.12 | via `uv python install 3.12` | the library, the CLI, tests |
| Python 3.9+ (system) | any | Claude Code hooks run on it |
| Go | 1.27.1 | only so pre-commit can build its gitleaks and actionlint hooks |
| gh | 2.x | PR flow, bootstrap script |
| Node.js | 22.x (24 works locally) | the web app under `web/` and `make web` / `make ci` (ADR-0051) |

For the web app, install Node 22 (from nodejs.org, or `brew install node@22`), then once:

```bash
cd web && npm ci --ignore-scripts && npx playwright install --only-shell chromium
```

`make web` runs the web checks; `make ci` includes it.

A World of Warcraft install is **not** required to develop or to run the
test suite: tests use committed fixtures and synthetic trees, and none
touches a real install. It is required to use the tools, and for the
owner's fixture capture (`docs/handoffs/M10-03.md`).

## Install without a package manager (macOS arm64 shown)

```bash
mkdir -p ~/.local/bin
# Put it on PATH for interactive shells too (Claude Code's shell inherits the
# app's PATH, but a terminal you open yourself does not):
grep -q 'local/bin' ~/.zshrc || echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.zshrc

# uv — verify against the published checksum before installing
V=0.12.12; cd "$(mktemp -d)"
curl -sSfLO "https://github.com/astral-sh/uv/releases/download/$V/uv-aarch64-apple-darwin.tar.gz"
curl -sSfLO "https://github.com/astral-sh/uv/releases/download/$V/uv-aarch64-apple-darwin.tar.gz.sha256"
shasum -a 256 -c uv-aarch64-apple-darwin.tar.gz.sha256
tar -xzf uv-aarch64-apple-darwin.tar.gz && install -m 0755 uv-aarch64-apple-darwin/uv uv-aarch64-apple-darwin/uvx ~/.local/bin/
uv python install 3.12

# Go — checksum is on https://go.dev/dl/
V=1.27.1; cd "$(mktemp -d)"
curl -sSfLO "https://go.dev/dl/go$V.darwin-arm64.tar.gz"
echo "<sha256 from go.dev/dl>  go$V.darwin-arm64.tar.gz" | shasum -a 256 -c
tar -C ~/.local -xzf "go$V.darwin-arm64.tar.gz"
ln -sf ~/.local/go/bin/go ~/.local/bin/go && ln -sf ~/.local/go/bin/gofmt ~/.local/bin/gofmt
```

Then:

```bash
make setup    # uv sync --frozen, git hooks via core.hooksPath, pre-commit hook envs, .env
make ci       # lint, Lua lint, the whole suite (parser and hook tests included), hook tests on 3.9
uv run battlehoned --version
```

While you work, `make test-fast` runs the suite without the review probes
(`lab/core/tests/review/`) and the `serial` pass, on at most 4 workers; it is
for iteration, and `make test` or `make ci` (and the PR's CI) is the proof
that a change is done. `make test-clean` removes pytest's temp dirs
(`$TMPDIR/pytest-of-<user>`) and `.pytest_cache` and prunes the uv cache,
printing the sizes before and after; do not run it while tests run (it
skips only a session dir whose `.lock` is fresh, pytest's own rule). Every test has a 300-second hang guard
(`pytest-timeout`). `make ci` runs every stage even when one fails, prints
each stage's result at the end, exits non-zero if any failed, and says so
when selene is missing (`make selene` fetches it).

`make setup` never runs `pre-commit install`; see "Worktree hygiene" in
`docs/AGENT_WORKFLOW.md` for why.

## Pointing the tools at your install

Discovery looks in the platform default locations
(`/Applications/World of Warcraft`, `/Games/World of Warcraft`, the same
under `~` and each volume on macOS; `C:\Program Files (x86)\World of Warcraft`,
`C:\Games\World of Warcraft` and the like under each drive on Windows; the
full order is in `docs/LAB_PLAN.md` §6.1, amendment of 2026-11-11). For anything else, including Linux
installs under Wine, Lutris or Proton, set the install root, the directory
that holds `.build.info`:

```bash
export BATTLEHONED_WOW_ROOT="/path/to/World of Warcraft"
```

On Windows, in PowerShell: `$env:BATTLEHONED_WOW_ROOT = "D:\Games\World of Warcraft"`
(this window only), or `setx BATTLEHONED_WOW_ROOT "D:\Games\World of Warcraft"` for
new windows. Windows is supported; nobody has yet run battlehoned on a real
Windows PC (`docs/INSTALL.md`, "Platforms").

`.env.example` documents the variable; an explicit `--root` argument wins
over it. There are no credentials anywhere in this project: battlehoned reads a
local install and public game tables, and uploads nothing.

Where battlehoned keeps its own data (the snapshot store, the game-table cache):
the platform user data directory, `platformdirs.user_data_path("battlehoned")`.
Never inside the install and never inside the repository.

## GitHub Actions secrets (owner)

Claude does not run in CI (owner decision, 2026-11-04): no workflow uses the
Claude Code action, a Claude token or an Anthropic API key, and
`tests/repo/test_no_claude_in_workflows.py` holds every workflow to it. The
`@claude` responder, the automated PR review and the daily wiki pass were
deleted that day. What they left behind on GitHub, for the owner to remove.
Deleting a secret only makes GitHub forget its copy; it does not revoke the
token it held, so each credential is also revoked at its source.

1. `gh secret delete CLAUDE_CODE_OAUTH_TOKEN --repo sandgraal/battlehoned`. A
   `claude setup-token` token stays valid until it expires (a year after it
   was minted) and has no self-service revocation; if it ever leaked, ask
   Anthropic support (support.claude.com) to revoke it.
2. `ANTHROPIC_API_KEY`, if it is still set: revoke the key in the Claude
   Console (API keys), then `gh secret delete ANTHROPIC_API_KEY --repo
   sandgraal/battlehoned`.
3. `WIKI_PUSH_TOKEN`, if it was ever created: revoke the fine-grained token
   at GitHub, Settings, Developer settings, Personal access tokens, then
   `gh secret delete WIKI_PUSH_TOKEN --repo sandgraal/battlehoned`.
4. The `WIKI_DAILY_PUBLISH` variable:
   `gh variable delete WIKI_DAILY_PUBLISH -R sandgraal/battlehoned`.
5. The `wiki-daily` label and any open report issue: close the issue
   (`gh issue list -R sandgraal/battlehoned --label wiki-daily`, then
   `gh issue close <n> -R sandgraal/battlehoned`) and
   `gh label delete wiki-daily -R sandgraal/battlehoned --yes`.
6. The Claude GitHub App: uninstall it, or remove this repository from it,
   at GitHub, Settings, Applications, Installed GitHub Apps.

## Web sign-in (owner, M26-09)

Battle.net sign-in needs these before the first real account. None is in the
repository; set each in Vercel (and `.env` for local runs).

**After changing any variable in Vercel, force the build.** A changed variable
takes effect only after a redeploy, and `web/vercel.json` skips a build when
nothing under `web/` changed. So untick "Use project's Ignore Build Step" in
Vercel's Redeploy dialog. Otherwise the redeploy may be canceled and
production keep the old value.

1. Register a Battle.net API client with the redirect URI
   `<site origin>/api/auth/bnet/callback`; set `BLIZZARD_CLIENT_ID` and
   `BLIZZARD_CLIENT_SECRET`. The site origin is `NEXT_PUBLIC_SITE_URL`
   when set. Without it a Vercel preview uses the branch address
   (`<project>-git-<branch>-<team>.vercel.app`), so register that redirect
   URI too to sign in on a preview, and leave `NEXT_PUBLIC_SITE_URL` unset
   for the Preview environment. A sign-in started on any other host is moved
   to the site origin first.
   The site moves from `wowlab-peach.vercel.app` to `battlehoned.com`
   (M30-15). The sign-in callback and a page's own POSTs are accepted on
   either address. Supabase needs nothing for it: the site turns its own magic
   link into a session on the server and never follows it, so its redirect
   list is not consulted. Do these in this order, and none earlier:
   1. `battlehoned.com` is attached to the Vercel project and answers; its
      callback `https://battlehoned.com/api/auth/bnet/callback` is registered
      at Battle.net, and the old callback is kept. Before attaching it: if
      `NEXT_PUBLIC_SITE_URL` is not set for Production, set it to
      `https://wowlab-peach.vercel.app`. Vercel may otherwise name the new
      domain as the site's own at the next deploy, and until step 3 the site
      would refuse what a page on the old address sends.
   2. The repository is renamed to `sandgraal/battlehoned`, and never again
      created under its old name. PyPI's trusted publisher for `battlehoned`
      names the repository as it is called when the release runs (workflow
      `release.yml`, environment `release`).
   3. The branch that renames the links is merged (its links break until step
      2 is done, so it waits).
   4. `NEXT_PUBLIC_SITE_URL=https://battlehoned.com` is set for Production,
      the site is redeployed with the build forced (see above), and sign-in is
      tried on both addresses.
   5. Only then `REDIRECT_OLD_SITE_ADDRESS=1`, and a redeploy, forced the same
      way. It sends the old
      address's pages, and only its pages, to the same path on the new one:
      never `/api`, `/sync/revoke`, `/live/feed`, a POST or a call with an
      `Authorization` header. While production still names the old host, the
      new host would send a sign-in back to the old one and the old would send
      it on again: a loop. So the code does nothing unless
      `NEXT_PUBLIC_SITE_URL` is the new address, whatever the variable says.
   6. The CLI release that reads a saved old address as the new one goes out.
   7. When convenient, the Vercel project's own name. Check first and after
      that `wowlab-peach.vercel.app` is still in its list of domains.

   **The old address stays on the Vercel project for good.** Computers set up
   from it saved it, and whoever owned `wowlab-peach.vercel.app` after us
   could show those players a page of their own. If it must ever go: first
   ship a CLI that reads a saved old address as the new one (this change does:
   `OLD_WEB_HOSTS` in `sync.py`, which only changes what is shown and opened,
   and never rewrites the player's file), wait until those who set up
   from it have updated, then remove the old callback at Battle.net, then the
   host from `OLD_HOSTS` (`web/src/lib/site.ts`) and `OLD_WEB_HOSTS`, then
   detach it from the project.
2. `SUPABASE_SERVICE_ROLE_KEY`: the secret (`sb_secret_…`) or `service_role`
   key, never the publishable one, which the site refuses. Server only; the sign-in route uses it to
   create the player, open the session, record Blizzard's list and delete an
   account.
3. `BNET_ID_PEPPER`: at least 16 random characters, server only. It keys the
   hash that identifies a player. Set it once: changing it later strands
   every account. Without it sign-in refuses to run.
4. `CRON_SECRET`: at least 16 random characters. Vercel sends it to the daily
   `/api/cron/purge-claims` job (`web/vercel.json`) that enforces Blizzard's
   30-day limit, and to `/api/cron/purge-art`, which removes player-art files
   whose account is gone. Without it both routes refuse every call.
5. In the Supabase project, disable public sign-up (Authentication, Sign In
   / Providers, "Allow new users to sign up" off). Players are created only
   by the site's server with the service-role key, and the sign-in refuses an
   existing account it did not create. Whether the e-mail provider itself
   must stay enabled is **not verified**: the sign-in uses
   `auth.admin.generateLink` (magiclink) and `verifyOtp`, which may need it.
   Leave the provider as it is until the manual live check below says
   otherwise; do not rely on switching it off.

6. Staying signed in for 30 days (M31-18; `web/src/lib/renew.ts`) relies on
   these settings of the Supabase project (Authentication, Sessions and Rate
   Limits). The time-box has to be set; the other defaults are right, so check
   that nobody changed them:
   - **Access token (JWT) expiry:** 3600 seconds. Under two minutes, most
     requests would renew; a long one keeps a copied token good after Sign out.
   - **Detect and revoke compromised refresh tokens:** on. Off, a stolen old
     token is refused but does not end the session.
   - **Refresh token reuse interval:** 10 seconds. At 0, only
     the token before the newest is still accepted, so a request that is two
     renewals behind ends the session.
   - **Time-box user sessions:** exactly **720** hours (30 days), set at
     `https://supabase.com/dashboard/project/_/auth/sessions`, under User
     Sessions (Pro plan). The default, 0, is never. The site ends its own
     sign-ins after 30 days, but someone who copied a refresh token could use
     it directly against Supabase for ever; only this setting stops them. It
     counts from the sign-in and is checked at each renewal, so the last
     access token may work for up to an hour more. Shorter signs players out
     sooner than the privacy page says. It applies to sessions that exist
     already: one older than 30 days ends at its next renewal.
   - **Inactivity timeout:** 0 (never), or more than 720 hours.
   - **JWT signing key:** ES256 (`/auth/v1/.well-known/jwks.json` lists it).
     The site checks a token's signature with these keys before it asks for a
     renewal. With the old shared secret (HS256) or an RSA key nothing is
     renewed and players look signed out after an hour (the log says `Supabase
     lists no ES256 signing key`); the same while the keys cannot be fetched.
     The token's issuer must be `NEXT_PUBLIC_SUPABASE_URL` plus `/auth/v1`, so
     that variable stays the address Supabase puts in its tokens. Rotate
     through a standby key, made at least 20 minutes before, and revoke the
     previous key no sooner than 30 days after: a player who was away has to
     sign in again if their key is gone.
   - **Single session per user:** off. On, signing in on a phone signs the
     computer out within the hour.
   - **Anonymous sign-ins:** off, or anyone can make a session that counts as
     proof.
   - **Token refreshes rate limit:** counted by address, and the site's servers
     share few. When it is used up, players look signed out until it refills.
     The server log then says `session renewal: status=429`; raise the limit.
   - **Customize Access Token hook:** none, or one that keeps the `amr` claim.
     The 30 days are counted from it; without it every sign-in ends with its
     access token (the log says `no sign-in time in the token`).

Manual live check (once the Battle.net client is registered; never in CI):
with sign-up disabled and the e-mail provider as it is, run one sign-in and
confirm a session cookie is set; then try with the provider off and write
down which setting made `generateLink` or `verifyOtp` fail. Also check that
`/profile/user/wow` lists Forever characters, that the claim marks the row the
companion synced, and that `POST /api/account/delete` removes the player.

## Claude Code

`CLAUDE.md` imports `AGENTS.md`. Personal overrides go in
`.claude/settings.local.json`; machine notes in `CLAUDE.local.md`. Both are
gitignored. A `CLAUDE.local.md` template:

```markdown
# Local notes (not committed)
- No Homebrew; user binaries in ~/.local/bin (uv, go, gh).
- WoW install: <path>; flavors present: <list>. BATTLEHONED_WOW_ROOT is exported in ~/.zshrc.
- This volume has dropped writes before: verify pushes with `git ls-remote`.
```
