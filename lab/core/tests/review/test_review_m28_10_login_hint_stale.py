# Probe from review of m28/10-setup-paste-line; reproduces `battlehoned sync login` with no site telling the player "the site shows both" (url and key), which the site no longer shows after M28-10.
"""Constructed: an empty user data folder, no network."""

from __future__ import annotations

import pytest
from typer.testing import CliRunner

from battlehoned import sync
from battlehoned.cli import app


@pytest.fixture
def no_site(tmp_path, monkeypatch: pytest.MonkeyPatch) -> None:  # type: ignore[no-untyped-def]
    monkeypatch.delenv(sync.ENV_URL, raising=False)
    monkeypatch.delenv(sync.ENV_KEY, raising=False)
    monkeypatch.setattr(sync, "site_path", lambda: tmp_path / "data" / "site.json")


def test_setup_without_a_site_points_at_the_setup_command_constructed(no_site: None) -> None:
    # Positive control: the command this branch changed says the new thing.
    done = CliRunner().invoke(app, ["sync", "setup"], input="")
    assert done.exit_code != 0
    assert "setup command" in done.output


def test_login_without_a_site_does_not_send_the_player_to_values_the_site_no_longer_shows_constructed(
    no_site: None,
) -> None:
    done = CliRunner().invoke(app, ["sync", "login"], input="")
    assert done.exit_code != 0
    assert "the site shows both" not in done.output, done.output
