"""M30-20: what setup asks a newcomer, and what Enter does. For the official
site (its database and its web address) Enter is yes; for any other address it
is no, because that question is what protects someone who was handed a
stranger's line. No answer at all (end of input) is a no, for both."""

from __future__ import annotations

import pytest
import typer
from test_cli_sync import KEY, URL, user_data  # noqa: F401  (autouse fixture)
from typer.testing import CliRunner

from battlehoned import sync
from battlehoned.cli import _cmd_sync

OFFICIAL = f"https://{sync.OFFICIAL_HOST}"
ENTER_YES = "(y or n; Enter for yes)"
ENTER_NO = "(y or n; Enter for no)"


def _site(url: str) -> sync.Site:
    return sync.Site(url=url, key=KEY, url_from="config", key_from="config")


def _ask(url: str, web: str | None, answer: str) -> tuple[int, str]:
    app = typer.Typer()

    @app.command()
    def go() -> None:
        _cmd_sync._setup_ask_site(_site(url), web)

    done = CliRunner().invoke(app, [], input=answer)
    return done.exit_code, done.output


@pytest.mark.parametrize(
    "web",
    [None, sync.OFFICIAL_WEB, "https://wowlab-peach.vercel.app"],
    ids=["no web address", "the official web address", "the address it had before its domain"],
)
def test_enter_is_yes_for_the_official_site_constructed(web: str | None) -> None:
    code, out = _ask(OFFICIAL, web, "\n")
    assert code == 0, out
    assert f"Connect this computer to battlehoned.com? {ENTER_YES}" in out
    said = " ".join(out.split())
    assert "This line connects this computer to battlehoned.com." in said
    assert f"Where the site keeps its data: {sync.OFFICIAL_HOST}" in said
    assert "not the official site" not in out
    # A line made on someone else's page would connect this computer to their account.
    assert (
        "Use only a line you made yourself, on your own My account page. A line from someone "
        "else would connect this computer to their account." in " ".join(out.split())
    )


@pytest.mark.parametrize(
    ("url", "web"),
    [
        (URL, None),  # another database
        (URL, sync.OFFICIAL_WEB),  # another database, our web address
        (OFFICIAL, "https://web.example.org"),  # our database, another web address
        (OFFICIAL, "https://battlehoned.com.evil.example"),
        (OFFICIAL, "https://x-wowlab-peach.vercel.app"),
    ],
)
def test_enter_is_no_for_any_other_address_and_it_says_so_constructed(
    url: str, web: str | None
) -> None:
    code, out = _ask(url, web, "\n")
    assert code == 1, out
    said = " ".join(out.split())
    assert f"{_site(url).host} is not the official site" in said
    assert f"connects this computer to: {_site(url).host} (where that site keeps its data)" in said
    if web is not None:
        assert f'"Open the site" will open: {web}' in said
    assert f"Connect to {_site(url).host}?" in said
    assert ENTER_NO in said
    assert "Use only a line you made yourself" not in said  # the official site's sentence
    assert "Nothing was saved and nothing was sent." in said
    assert "To start again, run the setup command from My account on the site again" in said


@pytest.mark.parametrize("url", [OFFICIAL, URL])
def test_typing_y_connects_either_site_and_n_declines_both_constructed(url: str) -> None:
    assert _ask(url, None, "y\n")[0] == 0
    code, out = _ask(url, None, "n\n")
    assert code == 1 and "To start again" in out


@pytest.mark.parametrize("url", [OFFICIAL, URL])
def test_no_answer_at_all_is_a_no_even_for_the_official_site_constructed(url: str) -> None:
    code, out = _ask(url, None, "")
    assert code == 1, out
    assert "Nothing was saved and nothing was sent." in out and "To start again" in out


@pytest.mark.parametrize("command", [["sync", "setup"], ["setup"]])
def test_no_flag_answers_the_question_for_you_constructed(command: list[str]) -> None:
    """There is no `--yes` on the setup: a line handed over by a stranger can
    never be agreed to by a flag."""
    from battlehoned import cli

    done = CliRunner().invoke(cli.app, [*command, "--yes"])
    assert done.exit_code == 2, done.output
    assert "No such option" in done.output or "no such option" in done.output.lower()


def test_every_question_the_setup_asks_says_what_enter_does_constructed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen: list[str] = []

    def fake(
        text: str, default: bool = False, show_default: bool = True, err: bool = False
    ) -> bool:
        seen.append(text)
        assert show_default is False  # the hint replaces click's own "[y/N]"
        return default

    monkeypatch.setattr(typer, "confirm", fake)
    assert _cmd_sync._setup_ask("Install it?", default=True) is True
    assert _cmd_sync._setup_ask("Send it?", default=False) is False
    assert seen == [f"Install it? {ENTER_YES}", f"Send it? {ENTER_NO}"]
    # The question that follows the summary (`sync setup` without `battlehoned setup`).
    from battlehoned.cli._common import _confirm

    seen.clear()
    monkeypatch.setattr(typer, "confirm", lambda text, **k: (seen.append(text), False)[1])
    with pytest.raises(typer.Exit):
        _confirm("Send this?", False, enter_hint=True)
    assert seen == [f"Send this? {ENTER_NO}"]
