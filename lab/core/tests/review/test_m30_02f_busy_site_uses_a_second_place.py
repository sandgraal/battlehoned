# Probe from review of m30/02-setup-followups; reproduces a busy site during the kept-login check redeeming the code and taking a second device place
# ruff: noqa: F811
"""Constructed site. On a computer whose kept login works, `wowlab setup
CODE` first checks the kept login with one read. When that read meets a busy
site (HTTP 503, `SyncUnavailableError`), the code is redeemed anyway: the
site makes a second device for the same computer (one more of the player's
ten places) and the first one is left live and unused. Only a refusal of the
kept token (`SyncAuthError`) says the login no longer works."""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from test_cli_sync import (  # noqa: F401  (autouse fixtures)
    CODE,
    TOKEN,
    Site,
    configure,
    root,
    run,
    site,
    user_data,
)

from wowlab_core import sync
from wowlab_core.cli import _cmd_sync

SECOND = "wli_" + "ef" * 32  # constructed


def _logins(s: Site) -> list[str]:
    return [r["body"]["code"] for r in s.requests if r["url"].endswith("redeem_invite")]


def _connected(site: Site, monkeypatch: pytest.MonkeyPatch) -> None:
    configure()
    assert run("login", CODE).exit_code == 0
    site.codes.add(SECOND)
    monkeypatch.setattr(_cmd_sync, "_setup_first_send", lambda *a, **k: (0, False))


def test_positive_control_a_working_login_leaves_the_code_unused_constructed(
    site: Site, monkeypatch: pytest.MonkeyPatch
) -> None:
    _connected(site, monkeypatch)
    done = run("setup", SECOND, stdin="n\n")
    assert done.exit_code == 0, done.output
    assert _logins(site) == [CODE]


def test_a_busy_site_does_not_take_a_second_place_constructed(
    site: Site, monkeypatch: pytest.MonkeyPatch
) -> None:
    _connected(site, monkeypatch)

    def busy(*a: Any, **k: Any) -> list[object]:
        raise sync.SyncUnavailableError("the site answered with HTTP 503 (constructed)")

    monkeypatch.setattr(sync, "pending_requests", busy)
    run("setup", SECOND, stdin="n\n")
    assert TOKEN in site.tokens  # the kept login was never refused
    assert _logins(site) == [CODE], "a busy site made the code be redeemed: a second device"
