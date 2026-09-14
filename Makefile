# GSE-Architect — the verification surface named in AGENTS.md.
#
# Every target below is what CI runs and what an agent runs locally. `make
# lint` is also the commit gate (.claude/hooks/precommit_gate.py), so it has
# to stay green and reasonably fast.
#
# Tools installed without a package manager (uv, gh, gitleaks) live in
# ~/.local/bin on the maintainer's machine and are already on PATH in CI.

SHELL := /bin/sh
export PATH := $(HOME)/.local/bin:$(PATH)

RUFF := uvx ruff@0.16.6
MYPY := uvx --with mypy==1.19.1 --python 3.12 mypy
UVRUN := uv run --isolated --no-project --with pytest

.DEFAULT_GOAL := help
.PHONY: help setup lint format typecheck test test-core hooks-test e2e ci

help: ## List the targets
	@grep -hE '^[a-z][a-z-]*:.*?## ' $(MAKEFILE_LIST) \
		| awk 'BEGIN {FS = ":.*?## "}; {printf "  %-12s %s\n", $$1, $$2}'

setup: ## Install dependencies, wire git hooks, create .env
	pnpm install --frozen-lockfile
	git config core.hooksPath .githooks
	@if [ ! -f .env ]; then cp .env.example .env; echo "created .env from .env.example"; fi

lint: ## prettier --check, eslint, tsc --noEmit, hook lint (the commit gate)
	pnpm format:check
	pnpm lint
	pnpm typecheck
	$(RUFF) check .claude/hooks tests/harness
	$(MYPY) --python-version 3.10 --strict .claude/hooks

format: ## Rewrite formatting in place
	pnpm format

typecheck: ## tsc --noEmit across the workspace
	pnpm typecheck

test: ## vitest across the workspace
	pnpm test

test-core: ## The gse-core suite: schema, fixtures, round-trip, compiler, validator
	pnpm --filter @gse/core test

hooks-test: ## The agent harness hooks under Python 3.9 and 3.12
	$(UVRUN) --python 3.9 -- pytest -q tests/harness
	$(UVRUN) --python 3.12 -- pytest -q tests/harness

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
	$(MAKE) hooks-test
