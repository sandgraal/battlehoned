# Machine setup

GSE-Architect targets machines without a system package manager. Every
tool below installs into the user's home directory from a verified release
artifact. Contributors on Homebrew or apt can install the same versions
their own way.

## Required

| Tool | Version | Why |
|---|---|---|
| Node | 24 (`.nvmrc`) | workspace, Next.js, Vitest |
| pnpm | 12 | package manager (`corepack enable` or `~/.local/bin`) |
| Python 3.9+ (system) | any | Claude Code hooks run on it |
| uv | 0.12.x | provisions Python 3.12 for the hook test matrix (`make hooks-test`) |
| gitleaks | 8.30+ | pre-commit secret gate (fails closed without it) |
| gh | 2.x | PR flow, bootstrap script |
| Playwright browsers | via `pnpm exec playwright install chromium` | web smoke tests |
| colima + supabase CLI | latest | local Supabase (M6 onward only) |

## Install without a package manager (macOS arm64 shown)

Run these yourself. Inside a Claude Code session the shell guard refuses
`cd "$(mktemp -d)"`, because it cannot resolve a directory built from a
substitution.

```bash
mkdir -p ~/.local/bin
grep -q 'local/bin' ~/.zshrc || echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.zshrc

# Node via nvm, then pnpm via corepack
export NVM_DIR="$HOME/.nvm" && . "$NVM_DIR/nvm.sh" && nvm install 24 && nvm use 24
corepack enable && corepack prepare pnpm@12 --activate

# uv — verify against the published checksum before installing
V=0.12.12; cd "$(mktemp -d)"
curl -sSfLO "https://github.com/astral-sh/uv/releases/download/$V/uv-aarch64-apple-darwin.tar.gz"
curl -sSfLO "https://github.com/astral-sh/uv/releases/download/$V/uv-aarch64-apple-darwin.tar.gz.sha256"
shasum -a 256 -c uv-aarch64-apple-darwin.tar.gz.sha256
tar -xzf uv-aarch64-apple-darwin.tar.gz && install -m 0755 uv-aarch64-apple-darwin/uv uv-aarch64-apple-darwin/uvx ~/.local/bin/
uv python install 3.12

# gitleaks — checksum is in the release's checksums.txt
V=8.30.1; cd "$(mktemp -d)"
curl -sSfLO "https://github.com/gitleaks/gitleaks/releases/download/v$V/gitleaks_${V}_darwin_arm64.tar.gz"
tar -xzf "gitleaks_${V}_darwin_arm64.tar.gz" gitleaks && install -m 0755 gitleaks ~/.local/bin/
```

Then:

```bash
make setup    # pnpm install --frozen-lockfile, git hooks (core.hooksPath), .env from .env.example
make ci       # lint, typecheck, tests, core suite, hook tests
```

`make setup` and the `Makefile` arrive with ticket M0-02. Until then the
hook suite alone runs with:

```bash
uv run --python 3.12 --isolated --no-project --with pytest -- pytest -q tests/harness
uv run --python 3.9  --isolated --no-project --with pytest -- pytest -q tests/harness
```

## Environment variables

`.env.example` documents every variable. Nothing in M1–M4 needs one. M5
adds `ANTHROPIC_API_KEY`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`;
M6 adds the Supabase URL and publishable key (`NEXT_PUBLIC_` only for the
publishable key, never a secret); M7 adds Blizzard client id and secret.
`.env` is gitignored and copied into worktrees by `.worktreeinclude`.

## Worktrees

Agents work in `.claude/worktrees/<name>/`. Run `make setup` there; never
copy `node_modules` between checkouts. Vitest, ESLint and tsc ignore
`.claude/worktrees`.

## GitHub (owner, once)

```bash
scripts/bootstrap-github.sh          # squash-only, ruleset, secret scanning, labels
gh secret set ANTHROPIC_API_KEY      # enables claude.yml (the @claude responder)
```

The ruleset's required checks are the six job names in
`.github/rulesets/main.json`; they exist once M0-02's `ci.yml` has run on
`main`.

### GitHub Pages preview

`.github/workflows/pages.yml` publishes `apps/web` as a static export to
<https://sandgraal.github.io/GSE-Architect/> on every push to `main`. Pages
serves static files only — the AI routes from M5 need Vercel.

Pages is enabled once, by `scripts/bootstrap-github.sh`: it posts
`build_type=workflow` (Settings → Pages → Source: GitHub Actions does the same
by hand). The workflow does not enable Pages itself, because
`actions/configure-pages`' `enablement` input needs a token other than the
workflow's `GITHUB_TOKEN`; its build job only reads the existing site
(`pages: read`) and fails with "Get Pages site failed" until the script has
run.

- **Plan.** A *private* repository needs GitHub Pro or better to serve Pages.
  On the Free plan the enable call fails and there is no preview until the
  repository is public or the plan changes.

`GITHUB_PAGES=true` is what switches `apps/web/next.config.ts` to
`output: "export"`. The base path is not written into the workflow: it passes
`configure-pages`' `base_path` output to the build as `NEXT_BASE_PATH`, and
when that is unset `next.config.ts` falls back to this repository's
project-site path, so a hand-run build matches the deployed one. Local builds,
`next dev`, Playwright and Vercel never set `GITHUB_PAGES` and are unaffected;
to reproduce the Pages build locally run
`GITHUB_PAGES=true pnpm --filter web build` and serve `apps/web/out`.

The export includes `apps/web/public/.nojekyll`: the upload step sets
`include-hidden-files: true`, without which `upload-pages-artifact` leaves
every dot-file out of the deployed site.

## `CLAUDE.local.md` template

```markdown
# Local notes (gitignored)
- PATH quirks, container runtime, ports in use
- Where real GSE exports for /fixture are kept locally
```
