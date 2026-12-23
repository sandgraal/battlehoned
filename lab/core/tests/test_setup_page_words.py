"""The setup page quotes what `battlehoned setup` prints (M30-03, M30-20): a
careful player compares the two. Every phrase the page quotes is taken from
the program itself here, by calling the functions that build the questions and
capturing what the connect step and the end of setup say, and is looked for in
the page's *visible* words: comments, tags and entities taken out, so a comment
that still holds a phrase does not count. Change either side alone and it fails."""

from __future__ import annotations

import html
import re
from pathlib import Path

import pytest
import typer
from test_cli_sync import KEY, URL, user_data  # noqa: F401  (autouse fixture)
from typer.testing import CliRunner

from battlehoned import sync
from battlehoned.cli import _cmd_setup, _cmd_sync

PAGE_FILE = Path(__file__).resolve().parents[3] / "web/src/components/account/LoginCode.tsx"
OFFICIAL = sync.Site(
    url=f"https://{sync.OFFICIAL_HOST}", key=KEY, url_from="config", key_from="config"
)
OTHER = sync.Site(url=URL, key=KEY, url_from="config", key_from="config")
OTHER_WEB = "https://web.example.org"


def visible_words(source: str) -> str:
    """What the page's JSX shows: no comment, no tag, entities decoded, white space as one."""
    text = re.sub(r"\{\s*/\*.*?\*/\s*\}", " ", source, flags=re.S)
    text = re.sub(r"/\*.*?\*/", " ", text, flags=re.S)
    text = re.sub(r"(?m)^\s*//.*$", " ", text)
    text = text.replace('{" "}', " ")
    text = re.sub(r"<[^>]*>", "", text)
    text = html.unescape(text)
    text = text.replace("\u201c", '"').replace("\u201d", '"').replace("\u2019", "'")
    return " ".join(text.split())


def said(call: object) -> str:
    app = typer.Typer()
    app.command()(call)  # type: ignore[arg-type]
    done = CliRunner().invoke(app, [], input="\n")
    return " ".join(done.output.split())


PAGE = visible_words(PAGE_FILE.read_text(encoding="utf-8"))


def test_the_visible_words_leave_comments_out() -> None:
    assert (
        visible_words("{/* Open the site */}<p>a &ldquo;b&rdquo;</p>\n// Open the site\n")
        == 'a "b"'
    )


def test_the_official_connect_question_and_the_lines_around_it() -> None:
    question = _cmd_sync._connect_question(OFFICIAL, None)
    assert question == "Connect this computer to battlehoned.com?"
    assert f'"{question}"' in PAGE
    out = said(lambda: _cmd_sync._setup_ask_site(OFFICIAL, None))
    assert question in out and "Where the site keeps its data:" in out
    assert "Open the site" not in out  # the program never prints it there
    assert '"Where the site keeps its data"' in PAGE


def test_another_address_is_named_not_official_and_prints_the_open_the_site_line() -> None:
    question = _cmd_sync._connect_question(OTHER, OTHER_WEB)
    assert question == f"Connect to {OTHER.host}?"
    out = said(lambda: _cmd_sync._setup_ask_site(OTHER, OTHER_WEB))
    assert "is not the official site" in out
    assert '"Open the site" will open:' in out
    assert "the address is not the official site" in PAGE
    assert '"Open the site" will open:' in PAGE  # the page's paragraph for another address


def test_the_send_question_is_quoted_with_its_name_and_the_site_it_names() -> None:
    q = _cmd_sync._send_question(OFFICIAL)
    head, _, tail = q.partition(" (data kept at ")
    assert head == "Send this to battlehoned.com" and tail.endswith(")?")
    assert f'"{head} ...?"'.replace("...", "\u2026") in PAGE
    # the supabase name can stand inside a question, and the page says so
    assert f'"{head} (data kept at \u2026supabase.co)?"' in PAGE


def test_the_question_for_characters_not_played_yet_is_quoted() -> None:
    q = _cmd_sync._allow_question(OFFICIAL)
    head, _, rest = q.partition(" (data kept at ")
    assert head == "Allow battlehoned to send these to battlehoned.com"
    assert rest.endswith(") once you have played?")
    assert f'"{head} \u2026 once you have played?"' in PAGE


def test_the_end_of_setup_with_no_character_is_quoted() -> None:
    result = _cmd_sync.SetupResult(paused=False, waiting=0, no_realm=0, sent=False, none_found=True)
    out = said(lambda: _cmd_setup._setup_companion(result, None))  # type: ignore[arg-type]
    assert "There is no character to send yet." in out
    assert '"There is no character to send yet"' in PAGE


def test_enter_is_no_for_characters_not_played_yet(monkeypatch: pytest.MonkeyPatch) -> None:
    """The page says it "is no unless you type y": Enter must record nothing."""
    recorded: list[object] = []
    monkeypatch.setattr(_cmd_sync, "_record_consent", lambda *a: recorded.append(a) or True)
    row = sync.CharacterScopes(
        flavor="flavor",
        account="ACCOUNT",
        character="Realm/Name",
        scopes=["matches"],
        set_at="2026-12-22T00:00:00Z",
    )
    answers: list[bool] = []

    def ask() -> None:
        # The token is only handed on to `_record_consent`, which a no never reaches.
        answers.append(
            _cmd_sync._setup_consent_for_later(OFFICIAL, None, [row], listed=True)  # type: ignore[arg-type]
        )

    app = typer.Typer()
    app.command()(ask)
    done = CliRunner().invoke(app, [], input="\n\n")  # the example, then the question itself
    words = " ".join(done.output.split())
    assert f"{_cmd_sync._allow_question(OFFICIAL)} (y or n; Enter for no)" in words
    assert answers == [False] and recorded == []
    assert "is no unless you type" in PAGE
