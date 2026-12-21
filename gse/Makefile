# GSE-Architect — the verification surface named in AGENTS.md.
#
# Imported into wowlab under gse/ (see gse/IMPORTED.md). Run from gse/:
# `make -C gse setup test-core`. The agent-harness targets (hooks, hooks-test)
# were removed with the harness; wowlab's own CI does not run these targets.

SHELL := /bin/sh
export PATH := $(HOME)/.local/bin:$(PATH)

.DEFAULT_GOAL := help
.PHONY: help setup lint format typecheck test test-core e2e ci

help: ## List the targets
	@grep -hE '^[a-z][a-z-]*:.*?## ' $(MAKEFILE_LIST) \
		| awk 'BEGIN {FS = ":.*?## "}; {printf "  %-12s %s\n", $$1, $$2}'

setup: ## Install dependencies, create .env
	pnpm install --frozen-lockfile
	@if [ ! -f .env ]; then cp .env.example .env; echo "created .env from .env.example"; fi

lint: ## prettier --check, eslint, tsc --noEmit
	pnpm format:check
	pnpm lint
	pnpm typecheck

format: ## Rewrite formatting in place
	pnpm format

typecheck: ## tsc --noEmit across the workspace
	pnpm typecheck

test: ## vitest across the workspace
	pnpm test

test-core: ## The gse-core suite: schema, fixtures, round-trip, compiler, validator
	pnpm --filter @gse/core test

# Playwright starts `next start`, which needs a production build. The build is
# turbo-cached, so this line is free when the app is already built and is the
# difference between `make e2e` working on a fresh clone and failing with
# "Could not find a production build in the '.next' directory".
e2e: ## Playwright smoke tests (builds the web app first)
	pnpm --filter web build
	pnpm --filter web exec playwright install chromium
	pnpm --filter web exec playwright test

# TURBO_FORCE stops `ci` replaying a cache built in another checkout: a
# worktree shares the turbo cache with the main clone, so a cached "success"
# can come from code that is not the code in front of you. `lint` deliberately
# stays cacheable — it is the commit gate and runs on every commit.
# `pnpm build` is here because the required web check runs it; `e2e` is not,
# because it downloads a browser.
ci: lint ## Everything the pull request has to pass, with no cache replay
	TURBO_FORCE=true pnpm test
	TURBO_FORCE=true pnpm build
	$(MAKE) test-core
