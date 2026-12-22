# ruff: noqa: F811
"""The setup line of `battlehoned sync setup` (M28-10): constructed lines (no real
key or code), the constructed site of `test_cli_sync`."""

from __future__ import annotations

import base64
import json
from typing import Any

import pytest
from test_cli_sync import (  # noqa: F401  (autouse fixtures)
    CODE,
    KEY,
    URL,
    Site,
    ingests,
    matches,
    report_calls,
    reports,
    root,
    run,
    site,
    user_data,
)
from typer.testing import CliRunner

from battlehoned import cli, companion, sync
from battlehoned.cli import _cmd_companion, _cmd_sync

# The site's unit test of its setup line holds the same vector.
VECTOR_URL = "https://abcdefgh.supabase.co"
VECTOR_KEY = "sb_publishable_" + "constructed_key_1"  # built: the secret scan
VECTOR_CODE = "wli_" + "ab" * 32
VECTOR_LINE = (
    "wls1.aHR0cHM6Ly9hYmNkZWZnaC5zdXBhYmFzZS5jbwpzYl9wdWJsaXNoYWJsZV9jb25zdHJ1Y3RlZF9rZXlfMQp"
    "3bGlfYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWJ"
    "hYg"
)


def make(*fields: str) -> str:
    return "wls1." + base64.urlsafe_b64encode("\n".join(fields).encode()).decode().rstrip("=")


def jwt(role: str) -> str:
    body = base64.urlsafe_b64encode(json.dumps({"role": role}).encode()).decode().rstrip("=")
    return f"eyJhbGciOiJIUzI1NiJ9.{body}.c2lnbmF0dXJlc2ln"


@pytest.fixture(autouse=True)
def no_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv(sync.ENV_URL, raising=False)
    monkeypatch.delenv(sync.ENV_KEY, raising=False)
    monkeypatch.setattr(_cmd_sync, "_setup_missing", lambda *a, **k: {})


def test_parse_the_vector_the_site_makes_constructed() -> None:
    got = sync.parse_setup_line(f"  {VECTOR_LINE}\n")
    assert (got.url, got.key, got.code) == (VECTOR_URL, VECTOR_KEY, VECTOR_CODE)
    assert VECTOR_CODE not in repr(got) and VECTOR_KEY not in repr(got)


@pytest.mark.parametrize(
    "line",
    [
        "wls1.",
        "wls1.!!!",
        "wls1.a",
        VECTOR_LINE + ";rm -rf ~",
        VECTOR_LINE + " x",
        VECTOR_LINE + "$(id)",
        VECTOR_LINE + "A" * 4000,
        VECTOR_LINE[:-8],
        "wls2." + VECTOR_LINE[5:],
        make(URL, KEY),
        make(URL, KEY, CODE, "extra"),
        make("http://abcdefgh.supabase.co", KEY, CODE),
        make("https://127.0.0.1", KEY, CODE),
        make("https://user@abcdefgh.supabase.co", KEY, CODE),
        make("https://abcdefgh.supabase.co:444", KEY, CODE),
        make("https://abcdefgh.supabase.co/x", KEY, CODE),
        make(URL + " ", KEY, CODE),
        make(URL, "sb_secret_" + "constructed_key_1", CODE),
        make(URL, jwt("service_role"), CODE),
        make(URL, KEY, "wli_short"),
        make(URL, KEY, CODE + "\x1b[2J"),
        "wls1." + base64.urlsafe_b64encode("é\né\né".encode()).decode().rstrip("="),
    ],
)
def test_hostile_lines_are_refused_and_never_quoted_constructed(line: str) -> None:
    with pytest.raises(sync.SyncSettingsError) as caught:
        sync.parse_setup_line(line)
    said = str(caught.value)
    assert CODE not in said and "wls1" not in said


def test_an_anon_jwt_is_taken_constructed() -> None:
    assert sync.parse_setup_line(make(URL, jwt("anon"), CODE)).key == jwt("anon")


@pytest.mark.parametrize("answer", ["n\n", "\n", ""])
def test_declining_the_site_saves_and_sends_nothing_constructed(site: Site, answer: str) -> None:
    done = run("setup", make(URL, KEY, CODE), stdin=answer)
    assert done.exit_code == 1, done.output
    host = URL.removeprefix("https://")
    assert host in done.output and "Nothing was saved" in done.output
    assert CODE not in done.output and "wls1." not in done.output
    assert site.requests == []
    assert not sync.site_path().exists() and not sync.device_path().exists()
    assert not sync.state_path().exists()


def test_a_yes_saves_the_site_logs_in_and_goes_on_constructed(
    site: Site, reports: dict[str, Any]
) -> None:
    line = make(URL, KEY, CODE)
    # connect yes, opt in yes, show no, send yes
    done = run("setup", line, stdin="y\ny\nn\ny\n")
    assert done.exit_code == 0, done.output
    assert CODE not in done.output and line not in done.output
    kept = sync.read_site_file()
    assert (kept.url, kept.key) == (URL, KEY)
    assert len(ingests(site)) == 1
    assert CODE not in sync.state_path().read_text()


def test_a_refused_code_keeps_no_site_constructed(site: Site) -> None:
    done = run("setup", make(URL, KEY, "wli_" + "0" * 64), stdin="y\n")
    assert done.exit_code != 0
    assert "wli_" + "0" * 64 not in done.output
    assert not sync.site_path().exists()


def test_an_environment_override_that_differs_is_refused_constructed(
    site: Site, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv(sync.ENV_URL, "https://elsewhere.example.org")
    done = run("setup", make(URL, KEY, CODE), stdin="y\n")
    assert done.exit_code != 0
    assert site.requests == [] and not sync.site_path().exists()


def test_a_service_key_line_sends_nothing_constructed(site: Site) -> None:
    done = run("setup", make(URL, "sb_secret_" + "constructed_key_1", CODE), stdin="y\n")
    assert done.exit_code != 0
    assert "sb_secret_constructed" not in done.output and CODE not in done.output
    assert site.requests == [] and not sync.site_path().exists()


def test_a_line_for_another_site_says_which_it_replaces_constructed(site: Site) -> None:
    sync.save_site("https://oldsite.example.org", KEY)
    done = run("setup", make(URL, KEY, CODE), stdin="n\n")
    assert done.exit_code == 1, done.output
    said = " ".join(done.output.split())
    new = URL.removeprefix("https://")
    assert "It replaces oldsite.example.org" in said
    assert f"would be offered to {new}." in said
    assert said.index("It replaces") < said.index(f"Connect to {new}?")
    assert site.requests == [] and sync.read_site_file().url == "https://oldsite.example.org"


def test_a_line_for_the_kept_site_replaces_nothing_constructed(site: Site) -> None:
    sync.save_site(URL, KEY)
    done = run("setup", make(URL, KEY, CODE), stdin="n\n")
    assert "replaces" not in done.output


def test_a_line_pasted_at_the_hidden_prompt_is_taken_constructed(
    site: Site, reports: dict[str, Any]
) -> None:
    line = make(URL, KEY, CODE)
    done = run("setup", stdin=f"{line}\ny\ny\nn\ny\n")
    assert done.exit_code == 0, done.output
    assert line not in done.output and CODE not in done.output
    assert sync.read_site_file().url == URL
    assert len(ingests(site)) == 1


def test_a_line_pasted_at_the_prompt_is_asked_about_first_constructed(site: Site) -> None:
    sync.save_site(URL, KEY)
    other = "https://elsewhere.example.org"
    done = run("setup", stdin=f"{make(other, KEY, CODE)}\nn\n")
    assert done.exit_code == 1, done.output
    assert "Nothing was saved" in done.output
    assert site.requests == [] and sync.read_site_file().url == URL


def test_a_code_at_the_prompt_with_no_site_sends_nothing_constructed(site: Site) -> None:
    done = run("setup", stdin=f"{CODE}\n")
    assert done.exit_code != 0
    assert CODE not in done.output
    assert site.requests == [] and not sync.site_path().exists()


# ─── the web address (M28-11) ───────────────────────────────────────────────

WEB = "https://web.example.org"


def test_a_line_may_carry_the_web_address_constructed() -> None:
    assert sync.parse_setup_line(make(URL, KEY, CODE, WEB)).web == WEB
    assert sync.parse_setup_line(make(URL, KEY, CODE)).web is None


@pytest.mark.parametrize(
    "web",
    [
        "",
        "http://web.example.org",
        "https://web.example.org/x",
        "https://web.example.org:444",
        "https://user@web.example.org",
        "https://127.0.0.1",
        "file:///etc/passwd",
        WEB + " ",
        WEB + "\nmore",
    ],
)
def test_a_hostile_web_address_is_refused_constructed(web: str) -> None:
    with pytest.raises(sync.SyncSettingsError):
        sync.parse_setup_line(make(URL, KEY, CODE, web))


def test_setup_shows_and_keeps_the_web_address_and_sends_it_nothing_constructed(
    site: Site, reports: dict[str, Any]
) -> None:
    done = run("setup", make(URL, KEY, CODE, WEB), stdin="y\ny\nn\ny\n")
    assert done.exit_code == 0, done.output
    said = " ".join(done.output.split())
    assert said.index(f'"Open the site" will open: {WEB}') < said.index("Connect to ")
    assert f"Open {WEB} and look under My matches" in said
    assert sync.read_site_file().web == WEB
    assert all(r["url"].startswith(URL + "/") for r in site.requests)
    loaded = sync.load_site()
    assert loaded is not None and sync.web_address(loaded) == WEB


def test_the_web_address_goes_with_its_site_constructed() -> None:
    sync.save_site(URL, KEY, WEB)
    sync.save_site(None, KEY)
    assert sync.read_site_file().web == WEB
    sync.save_site("https://other.example.org", None)
    assert sync.read_site_file().web is None
    assert "web" not in sync.site_path().read_text()


def test_without_a_web_address_only_the_official_project_has_one_constructed() -> None:
    def at(url: str) -> sync.Site:
        return sync.Site(url=url, key=KEY, url_from="config", key_from="config")

    official = f"https://{sync.OFFICIAL_HOST}"
    assert sync.web_address(at(official)) == sync.OFFICIAL_WEB
    assert sync.web_address(at(URL)) is None
    # A kept web address of another site is not this one's.
    sync.save_site("https://other.example.org", KEY, WEB)
    assert sync.web_address(at(URL)) is None


def test_a_saved_old_web_address_reads_as_the_official_one_and_is_not_rewritten_constructed() -> (
    None
):
    """M30-15: the address the web app had before its domain. The file the
    player has stays as it is; only what is shown and opened changes."""
    official = f"https://{sync.OFFICIAL_HOST}"
    at = sync.Site(url=official, key=KEY, url_from="config", key_from="config")
    old = "https://wowlab-peach.vercel.app"
    sync.save_site(official, KEY, old)
    before = sync.site_path().read_bytes()
    assert sync.web_address(at) == sync.OFFICIAL_WEB == "https://battlehoned.com"
    assert sync.site_path().read_bytes() == before
    assert sync.read_site_file().web == old
    # Any case is still the old host; another host is left alone.
    sync.save_site(official, KEY, "https://WowLab-Peach.vercel.app")
    assert sync.web_address(at) == sync.OFFICIAL_WEB
    sync.save_site(official, KEY, "https://web.example.org")
    assert sync.web_address(at) == "https://web.example.org"
    # A host that only ends like the old one is not it.
    sync.save_site(official, KEY, "https://x-wowlab-peach.vercel.app")
    assert sync.web_address(at) == "https://x-wowlab-peach.vercel.app"


@pytest.mark.parametrize(("web", "opened"), [(None, None), (WEB, [WEB])])
def test_the_companion_opens_the_web_address_never_the_database_constructed(
    monkeypatch: pytest.MonkeyPatch, web: str | None, opened: list[str] | None
) -> None:
    sync.save_site(URL, KEY, web)
    sync.save_state(sync.read_state().model_copy(update={"shown": True}))
    visited: list[str] = []
    seen: list[companion.Companion] = []
    monkeypatch.setattr(_cmd_companion, "_visit", visited.append)
    monkeypatch.setattr(companion.Companion, "run", lambda self: seen.append(self))
    done = CliRunner().invoke(cli.app, ["companion"])
    assert done.exit_code == 0, done.output
    open_site = seen[0].controls().open_site
    if opened is None:
        assert open_site is None
    else:
        assert open_site is not None
        open_site()
        assert visited == opened


def test_a_used_line_is_refused_and_nothing_is_saved_or_sent_constructed(
    site: Site, reports: dict[str, Any]
) -> None:
    assert run("setup", make(URL, KEY, CODE), stdin="y\ny\nn\ny\n").exit_code == 0
    kept, token, state = sync.read_site_file(), sync.read_device(), sync.read_state()
    sent = len(site.requests)
    # The same site and code again, with a web address: the code is used up.
    done = run("setup", make(URL, KEY, CODE, WEB), stdin="y\ny\ny\n")
    assert done.exit_code != 0
    assert CODE not in done.output
    assert sync.read_site_file() == kept and sync.read_site_file().web is None
    assert sync.read_device() is not None and sync.read_device().secret() == token.secret()  # type: ignore[union-attr]
    assert sync.read_state() == state
    # Only the refused redeem went out: no characters opted in, no packet.
    assert [r["body"].get("code") for r in site.requests[sent:]] == [CODE]


def test_a_used_code_for_another_site_keeps_nothing_constructed(
    site: Site, reports: dict[str, Any]
) -> None:
    assert run("setup", make(URL, KEY, CODE), stdin="y\ny\nn\ny\n").exit_code == 0
    kept = sync.read_site_file()
    done = run("setup", make("https://other.example.org", KEY, CODE, WEB), stdin="y\n")
    assert done.exit_code != 0
    assert sync.read_site_file() == kept
