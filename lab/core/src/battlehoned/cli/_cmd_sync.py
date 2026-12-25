"""`battlehoned sync` (M26-07, ADR-0050 decisions 6 and 9): login, scopes, sending and the log.

`battlehoned sync` (the group's own callback, in `_common`) sends what is new;
`sync config` names the site, `sync login` trades a one-time invite code for
this computer's device token and `sync logout` forgets it, `sync scopes`
opts a character in or out of each scope, `sync log` lists what was sent,
and `sync pause` and `sync resume` stop and restart sending. `sync apply`
(M26-16) fetches the plans queued on the site with Apply on my PC and applies
each one without asking (the button pressed on the site is the player's yes,
ADR-0054), through the local apply paths and so through `guard`, then tells
the site what came of it; `battlehoned companion` runs the same (`_take_plans`).
The calls are Supabase RPC (`redeem_invite`,
`sync_ingest`, `sync_reports`, `plans_pending`, `plan_mark`) made by
`battlehoned.sync` over https with the site's publishable key; there is no
web route between, and nothing here listens on a socket.

Nothing is sent over the network without a login, a scope and the player's
yes: the first send, and every `--show`, lists what the packet holds, in
short (`_packet_lines`), and asks; `--dry-run --json` prints the whole packet
word for word. `--yes` answers that question; `--json` without `--yes`
refuses rather than ask about a packet it has not shown. Without a login, `sync scopes`, `sync
log`, `sync pause|resume` and `sync --dry-run` work offline. Nothing here
writes into an install: the state, the token and the site live in battlehoned's
own folders (`sync`).

Match summaries are `battlehoned recap`'s (`_recap_found`), provisional ones
included; a final one replaces its provisional one on the site. Every
item's character is `syncpacket.character_ref`'s, the snapshot's too: its
realm is the one the player's own unit name (found by the record's GUID)
gives in the newest combat logs, so a snapshot and a match name the character alike.

Reports (the `reports` scope, M26-11) are the `--json` output of each
allowlisted read command (`syncpacket.REPORT_KINDS`), run for the character
as the player would run it (`_run_report`, a child `battlehoned` process), then
redacted and stripped of paths by `syncpacket.make_report_item`, named by
the snapshot's ref. `addons updates` is never run here: it asks GitHub, and
a report makes no request, so the report of the player's own
last run is sent, dated then (`addonupdates.read_run`, M27-03). `char twink`
runs with `--cached-only` (M26-26): it downloads no game table, and when one
is not cached it is left out and the note says so. `live recap` runs with
`--character-only`, so nothing of the crew book goes with it.

The game's data is kept current before the reports are built (M30-23, M31-19,
`_item_data_update`): a player who has downloaded the item tables, for any game
version, gets from wago.tools any item, talent, name or icon table missing for
the installed version of a game whose reports are sent (after a game update, or
one a newer battlehoned wants). `battlehoned sync` run by hand fetches at once;
the companion waits until the game is closed, every installed version of it,
and remembers what it is owed (M30-28). Nothing is fetched while sending
is paused, by a dry run or by a read request.

Read requests (M27-23, `syncrequest`) are off until the player runs `battlehoned
sync requests on`. With them on, each `battlehoned sync` that is not paused or a
dry run fetches the pending ones (`requests_pending`), runs each as its
allowlisted read command in a new empty folder (`_run_request`, as a report
runs), and sends the cleaned report, or why it was refused, back
(`request_answer`).
"""

import contextlib
import hashlib
import json
import os
import re
import signal
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
from collections.abc import Callable, Generator, Sequence
from concurrent.futures import Future, ThreadPoolExecutor
from concurrent.futures import wait as _wait_futures
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from itertools import pairwise
from pathlib import Path
from typing import IO, Annotated, Any, Literal, Self, get_args

import typer
from pydantic import Field, ValidationError

from battlehoned import (
    addonupdates,
    combatlog,
    doctorredact,
    dressing,
    gear,
    guard,
    install,
    labaddon,
    layout,
    longpath,
    redact,
    region,
    reportmemory,
    snapshot,
    sync,
    syncpacket,
    syncplan,
    syncrequest,
    worldpvp,
)
from battlehoned.cli._cmd_addons import _addons_set
from battlehoned.cli._cmd_binds import ProposalGiven, _apply_proposal
from battlehoned.cli._cmd_live import _live_book
from battlehoned.cli._cmd_log import _logs_dir
from battlehoned.cli._cmd_profile import profile_apply
from battlehoned.cli._cmd_recap import _recap_found
from battlehoned.cli._common import (
    _CONFIRM_ANSWERS,
    _CONFIRM_AUTO,
    _CONFIRM_RECHECK,
    _FAILURES,
    EXIT_REFUSED,
    EXIT_USAGE,
    AccountOpt,
    CharacterOpt,
    CliError,
    FlavorOpt,
    JsonOpt,
    RootOpt,
    _chosen_lab_file,
    _client_running,
    _confirm,
    _discover,
    _emit,
    _enter_words,
    _given_flavor,
    _handled,
    _is_lab_file,
    _lab_char_file,
    _listed,
    _note,
    _open,
    _Out,
    _plural,
    _say,
    _say_prose,
    _select_account,
    _select_flavor,
    sync_app,
)
from battlehoned.errors import BattlehonedError

# ─── reports ─────────────────────────────────────────────────────────────────


class SyncConfigReport(_Out):
    """`battlehoned sync config --json`: the site battlehoned syncs with (`url`, None
    when none is set), whether a publishable key is set (`key_set`; the key
    itself is not printed), where each comes from (`config`, `env`, or None),
    the settings file, and whether this run changed it."""

    url: str | None
    key_set: bool
    url_from: str | None
    key_from: str | None
    site_path: str
    changed: bool


class SyncLoginReport(_Out):
    """`battlehoned sync login --json`: the site's host this computer is now
    logged in to and the file that keeps the device token (never the token)."""

    host: str
    device_path: str
    replaced: bool


class SyncLogoutReport(_Out):
    """`battlehoned sync logout --json`: whether a kept device token was removed."""

    removed: bool
    device_path: str


class SyncScopesReport(_Out):
    """`battlehoned sync scopes --json`: every character opted into a scope
    (`characters`, each `flavor`, `account`, `character`, `scopes` and
    `set_at`), the one this run set (`changed`, None when none), and the
    state file. A character with no scope is not listed and nothing of it
    is sent."""

    characters: list[sync.CharacterScopes]
    changed: sync.CharacterScopes | None
    state_path: str


class SyncPauseReport(_Out):
    """`battlehoned sync pause --json` and `sync resume --json`: whether sending
    is paused now, and whether this run changed it."""

    paused: bool
    changed: bool


class SyncLogReport(_Out):
    """`battlehoned sync log --json`: whether this computer is logged in and to
    which host, whether sending is paused, and the newest entries of the
    sync log, oldest first (each `at`, `host`, `outcome` (`sent`, `refused`,
    `failed`, `withheld`), `packets`, `matches`, `characters`, `bytes`, `scopes`,
    `recaps` and `detail`). Reads battlehoned's own files only; asks the site
    nothing."""

    logged_in: bool
    host: str | None
    paused: bool
    entries: list[sync.LogEntry]
    total: int


class SyncRequestsReport(_Out):
    """`battlehoned sync requests --json`: whether read requests are answered at
    each sync (`enabled`; off until the player turns them on), and whether
    this run changed it."""

    enabled: bool
    changed: bool


class RequestAnswer(_Out):
    """One read request a sync met: its id and command (None when the site
    sent one battlehoned cannot read), and `outcome`: `answered` (its cleaned
    report was sent), `refused` (why, in `reason`, was sent instead),
    `waiting` (left on the site: a newer battlehoned may answer it, or the site
    did not take the answer), or `expired`."""

    id: str | None
    command: str | None
    outcome: Literal["answered", "refused", "waiting", "expired"]
    reason: str | None = None


class SyncReport(_Out):
    """`battlehoned sync --json`: one send. `host` is the site's (None on a dry
    run with no site set); `paused` and `dry_run` say why nothing was sent;
    `new` and `unchanged` count the items built; `packets` holds the whole
    packets when they were shown (the first send, `--show`, `--dry-run`),
    else null; `results` what the site wrote for each packet sent; `skipped`
    each character not read and why; `requests` each read request met, when
    they are on (`battlehoned sync requests on`); `notes`."""

    host: str | None
    paused: bool
    dry_run: bool
    sent: bool
    new: int
    unchanged: int
    packets: list[syncpacket.SyncPacket] | None
    results: list[sync.IngestResult]
    skipped: list[str]
    notes: list[str]
    requests: list[RequestAnswer] = Field(default_factory=list)


# ─── config, login, logout ───────────────────────────────────────────────────


@sync_app.command("config", short_help="Name the site battlehoned syncs with.")
@_handled
def sync_config(
    url: Annotated[
        str | None, typer.Option("--url", help="The site's https address, as the site shows it.")
    ] = None,
    key: Annotated[
        str | None,
        typer.Option(
            "--key", help="The site's publishable key (sb_publishable_...), never a secret key."
        ),
    ] = None,
    json_out: JsonOpt = False,
) -> None:
    """Set or show the site battlehoned syncs with: its https address and its
    publishable key, kept in battlehoned's settings folder. Two environment
    variables, listed in the docs, replace them when set. A secret key is
    refused. Asks the site nothing.

    \f
    JSON: SyncConfigReport."""
    changed = url is not None or key is not None
    if changed:
        sync.save_site(url, key)
    site = sync.load_site()
    kept = sync.read_site_file()
    report = SyncConfigReport(
        url=site.url if site is not None else kept.url,
        key_set=site is not None or kept.key is not None,
        url_from=site.url_from if site is not None else ("config" if kept.url else None),
        key_from=site.key_from if site is not None else ("config" if kept.key else None),
        site_path=str(sync.site_path()),
        changed=changed,
    )
    if json_out:
        _emit(report)
        return
    _say(
        f"Site: {report.url or 'not set'}"
        + (f" (from {report.url_from})" if report.url_from else "")
    )
    _say(
        "Publishable key: "
        + ("set" if report.key_set else "not set")
        + (f" (from {report.key_from})" if report.key_from else "")
    )
    _say(f"Kept in: {report.site_path}")
    if site is None:
        _say_prose(
            "Set both with `battlehoned sync config --url URL --key KEY`; nothing is sent until then."
        )


def _site_or_raise() -> sync.Site:
    site = sync.load_site()
    if site is None:
        raise sync.SyncNotConfiguredError(
            "no site is set, so nothing was sent; copy the setup command from My account on the "
            "site and run it (`battlehoned sync config` sets a site by hand)"
        )
    return site


def _log_in(site: sync.Site, code: str) -> Path:
    """Trade the invite code for the device token and keep it (`sync login`,
    `sync setup`); the path of the kept token."""
    token = sync.redeem(site, code)
    # The invite may be another account's: what this site was sent before
    # is forgotten, so the new login is sent everything again. The state is
    # reset before the token is kept, both under the state lock: a new token
    # is never kept beside what the old one was shown.
    try:
        with sync.state_locked():
            state = sync.read_state().without_sent(token.url)
            # A new login is agreed to afresh: `shown`, the crew books, setup's
            # consent, and the site's read requests (switched on by the player
            # for the login before) all start over.
            sync.save_state(
                state.model_copy(
                    update={"shown": False, "crew_shown": [], "consent": None, "requests": False}
                )
            )
            return sync.save_device(token)
    except sync.SyncError as exc:
        raise sync.SyncError(
            f"this computer was not logged in: {exc}. The code is used up, so take a new "
            "setup command from My account on the site"
        ) from None


@sync_app.command("login", short_help="Log this computer in with a one-time invite code.")
@_handled
def sync_login(
    code: Annotated[
        str | None,
        typer.Argument(
            metavar="[CODE]",
            help="A bare one-time invite code (wli_...), if you have one. Without it, it is "
            "asked for, hidden. My account on the site gives a setup line for `battlehoned sync "
            "setup` instead.",
        ),
    ] = None,
    json_out: JsonOpt = False,
) -> None:
    """Trade a bare one-time invite code for this computer's device
    token, and keep the token in battlehoned's data folder, readable by you only,
    never in the game folder. Sends the code to the site and nothing else.
    Logging in again replaces the kept token, and the next sync sends
    everything again. The site's setup line goes to `battlehoned sync setup`, not
    here.

    \f
    JSON: SyncLoginReport."""
    site = _site_or_raise()
    if code is None:
        if not sys.stdin.isatty():
            raise CliError(
                "give the invite code, or run this in a terminal to be asked", EXIT_USAGE
            )
        code = typer.prompt("Invite code", hide_input=True, err=True)
    sync.check_code(code)
    try:
        had_token = sync.read_device() is not None
    except sync.SyncError:
        had_token = True
    path = _log_in(site, code)
    report = SyncLoginReport(host=site.host, device_path=str(path), replaced=had_token)
    if json_out:
        _emit(report)
        return
    _say(f"Logged in to {sync.site_label(site)}. The device token is kept in {path}.")
    _say_prose(
        "Nothing is sent yet: opt a character in with `battlehoned sync scopes --character NAME "
        "--on matches`, then run `battlehoned sync`, which lists what the packet holds first."
    )


@sync_app.command("logout", short_help="Forget this computer's device token.")
@_handled
def sync_logout(json_out: JsonOpt = False) -> None:
    """Forget the device token this computer keeps. The site keeps what was
    sent; delete it there. Asks the site nothing.

    \f
    JSON: SyncLogoutReport."""
    removed = sync.clear_device()
    if not reportmemory.forget():
        _note(
            "The record of which reports were sent could not be removed; it holds no names and "
            "is of no use to another login."
        )
    report = SyncLogoutReport(removed=removed, device_path=str(sync.device_path()))
    if json_out:
        _emit(report)
        return
    _say("Logged out: the device token was removed." if removed else "Not logged in.")


# ─── scopes ──────────────────────────────────────────────────────────────────


@sync_app.command("scopes", short_help="Opt a character in or out of each scope.")
@_handled
def sync_scopes(
    character: CharacterOpt = None,
    account: AccountOpt = None,
    on: Annotated[
        list[str] | None,
        typer.Option(
            "--on",
            metavar="SCOPE",
            help="A scope to opt the character into: matches (your figures, the result, who "
            "killed you, your record against each opponent and class), gear_talents (level, "
            "class, item ids, enchants, gems and talent string) or binds_macros (only how many "
            "key bindings and macros you have; the bindings and the macros' text "
            "are not in it, they go with reports) or reports (the --json report of each "
            "read command the site's pages show: character, kept characters, sim export, "
            "advice packet, latest match, talents, saved plans and looks, binds (your key "
            "bindings), macros (the full text of every macro), "
            "addons and your last update check, practice, your deaths (the time and length "
            "of each fight, what you cast and tried with the game's reasons, the debuffs on "
            "you, and what killed you: a creature's name, or only that it was a player), "
            "market, settings plan, profiles, "
            "snapshots, install, file map gaps, the calls your Claude Code made (without "
            "arguments) and doctor; private to you, with "
            "account names and paths removed) or crew (your crew book: each player's "
            "name, realm, class, level, guild, your rating and note, your record against "
            "them, the matches, Spy's sightings and Trade prices; never chat lines, "
            "whispers or GUIDs; private to you). Repeat for more.",
        ),
    ] = None,
    off: Annotated[
        list[str] | None,
        typer.Option("--off", metavar="SCOPE", help="A scope to opt the character out of."),
    ] = None,
    root: RootOpt = None,
    flavor: FlavorOpt = None,
    json_out: JsonOpt = False,
) -> None:
    """List the characters opted into sync and their scopes, or, with
    --character and --on or --off, set that character's: matches,
    gear_talents, binds_macros, reports, crew. A scope not named keeps its value. Nothing is sent here, and nothing of a character with
    no scope is ever sent.

    \f
    JSON: SyncScopesReport."""
    adds, drops = _scope_words(on or []), _scope_words(off or [])
    state = sync.read_state()
    changed: sync.CharacterScopes | None = None
    if adds or drops:
        if character is None:
            raise CliError("name the character with --character to set its scopes", EXIT_USAGE)
        if adds & drops:
            raise CliError("a scope is either --on or --off, not both", EXIT_USAGE)
        _, chosen, lay = _open(root, flavor)
        acct = _select_account(lay, account)
        files = [f for f in lay.saved_variables() if f.account == acct.folder and _is_lab_file(f)]
        target, _, _ = _lab_char_file(lay, acct, files, character)
        key = f"{target.realm_folder}/{target.character_folder}"

        def opt(current: sync.SyncState) -> sync.SyncState:
            nonlocal changed
            was = current.scopes_for(chosen.folder, acct.folder, key)
            had = set(was.scopes if was is not None else ())
            now = (had | adds) - drops
            changed = sync.CharacterScopes(
                flavor=chosen.folder,
                account=acct.folder,
                character=key,
                scopes=[s for s in sync.SCOPES if s in now],
                set_at=datetime.now(UTC).isoformat(timespec="seconds"),
            )
            current = current.with_scopes(changed)
            if "crew" in adds and "crew" not in had:
                # The crew book (ratings, notes, other players' names) is shown
                # in full before it first goes, even to a player who has already
                # seen other packets: the next send that holds it prints it.
                book = (chosen.folder, acct.folder)
                current = current.model_copy(
                    update={"crew_shown": [b for b in current.crew_shown if b != book]}
                )
            return current

        state = sync.update_state(opt)
    elif character is not None:
        raise CliError(
            "give --on SCOPE or --off SCOPE to change a character's scopes; without one this "
            "lists them",
            EXIT_USAGE,
        )
    report = SyncScopesReport(
        characters=state.characters, changed=changed, state_path=str(sync.state_path())
    )
    if json_out:
        _emit(report)
        return
    if changed is not None:
        what = ", ".join(changed.scopes) or "no scope (not synced)"
        _say(f"{changed.character} in {changed.flavor}: {what}")
    if not state.characters:
        _say("No character is opted into sync.")
        return
    _say("Opted into sync:")
    for row in state.characters:
        _say(f"  {row.character} ({row.flavor}, account {row.account}): {', '.join(row.scopes)}")


def _scope_words(given: list[str]) -> set[syncpacket.Scope]:
    """The scopes named, each checked."""
    out: set[syncpacket.Scope] = set()
    for word in given:
        found = [s for s in sync.SCOPES if s == word.strip().lower().replace("-", "_")]
        if not found:
            raise CliError(
                f"{word!r} is not a scope; the scopes are {', '.join(sync.SCOPES)}", EXIT_USAGE
            )
        out.add(found[0])
    return out


# ─── pause, resume, log ──────────────────────────────────────────────────────


def _set_paused(paused: bool, json_out: bool) -> None:
    changed = False

    def switch(state: sync.SyncState) -> sync.SyncState:
        nonlocal changed
        changed = state.paused != paused
        return state.model_copy(update={"paused": paused})

    sync.update_state(switch)
    report = SyncPauseReport(paused=paused, changed=changed)
    if json_out:
        _emit(report)
        return
    _say("Sending is paused." if paused else "Sending is on.")


@sync_app.command("pause", short_help="Stop sending until `battlehoned sync resume`.")
@_handled
def sync_pause(json_out: JsonOpt = False) -> None:
    """Stop sending: `battlehoned sync` sends nothing until `battlehoned sync resume`.

    \f
    JSON: SyncPauseReport."""
    _set_paused(True, json_out)


@sync_app.command("resume", short_help="Start sending again after a pause.")
@_handled
def sync_resume(json_out: JsonOpt = False) -> None:
    """Start sending again after `battlehoned sync pause`.

    \f
    JSON: SyncPauseReport."""
    _set_paused(False, json_out)


# ─── read requests (M27-23) ──────────────────────────────────────────────────

_REQUESTS_ON = (
    "Read requests are on: each `battlehoned sync` answers up to five reads you asked for on the "
    "site (a folder's listing, an addon's saved values, your settings, key bindings, "
    "macros, a snapshot, a share string, a lookup in the tables already here), for the "
    "characters opted into reports only, with account names, email addresses, BattleTags, "
    "GUIDs, your home folder and paths taken out first. Nothing is written and nothing is "
    "downloaded. `battlehoned sync requests off` stops it, and so does each new login: turn them "
    "on again after one."
)
_REQUESTS_OFF = "Read requests are off: the site's requests wait, unanswered, until they expire."


@sync_app.command("requests", short_help="Answer the reads you ask for on the site (on or off).")
@_handled
def sync_requests(
    switch: Annotated[
        str | None,
        typer.Argument(help="on answers them at each sync; off (the default) does not."),
    ] = None,
    json_out: JsonOpt = False,
) -> None:
    """Turn read requests on or off, or show which. With them on, each
    `battlehoned sync` fetches the reads you asked for on the site and answers
    them from this computer: only allowlisted reads, only for the
    characters opted into reports, and each answer is cleaned of account
    names, email addresses, BattleTags, GUIDs, your home folder and paths
    before it is sent, privately, to the site. No read request writes
    anything or downloads anything. Off until you turn it on here; the site
    cannot turn it on.

    \f
    JSON: SyncRequestsReport."""
    if switch is not None and switch not in ("on", "off"):
        raise CliError("say on or off", EXIT_USAGE)
    changed = False
    if switch is not None:
        wanted = switch == "on"

        def turn(state: sync.SyncState) -> sync.SyncState:
            nonlocal changed
            changed = state.requests != wanted
            return state.model_copy(update={"requests": wanted})

        sync.update_state(turn)
    enabled = sync.read_state().requests
    report = SyncRequestsReport(enabled=enabled, changed=changed)
    if json_out:
        _emit(report)
        return
    _say_prose(_REQUESTS_ON if enabled else _REQUESTS_OFF)


_REQUEST_TIMEOUT_S = 120.0
_REQUEST_WORDS: dict[str, str] = {
    "not_opted_in": "it is not for a character opted into reports here",
    "invalid": "its arguments are not ones battlehoned takes",
    "failed": "the read printed no report",
    "too_large": "the report was too large to send",
    "withheld": "the cleaned report still held an account-level detail, so it was not sent",
    "other_account": "the report named another account's folder",
}


def _run_request(argv: list[str], cwd: Path) -> tuple[int, str]:
    """Run one read request's command (`battlehoned <argv>`) in `cwd`, as a
    report is run. The tests replace this."""
    return _run_report(argv, cwd=cwd, timeout=_REQUEST_TIMEOUT_S)


def _request_result(
    request: syncrequest.Request,
    opted: list[syncrequest.Opted],
    install_root: Path,
    accounts_here: set[str],
) -> dict[str, object]:
    """The cleaned report that answers `request`, or `RequestError`. The
    command runs in a new empty folder (`explain` reads a relative path
    against the current folder first), with any share string in a file
    there; the folder is removed after."""
    how = syncrequest.invocation(request, opted, install_root)
    with tempfile.TemporaryDirectory(prefix="battlehoned-request-") as folder:
        run_folder = Path(folder)
        for name, text in how.files:
            (run_folder / name).write_bytes(text.encode("ascii"))
        code, out = _run_request(list(how.argv), run_folder)
        if code == _REPORT_TOO_LARGE:
            raise syncrequest.RequestError("the report was too large", reason="too_large")
        if code in (_REPORT_TIMED_OUT, _REPORT_FAILED):
            raise syncrequest.RequestError("the read did not finish", reason="failed")
        try:
            body = json.loads(out)
        except ValueError:
            raise syncrequest.RequestError("the read printed no report", reason="failed") from None
        return syncrequest.clean_result(
            body,
            install_root=install_root,
            accounts=sorted({o.account for o in opted}),
            other_accounts=accounts_here,
            other_roots=[run_folder],
        )


def _request_opted(state: sync.SyncState, token: sync.DeviceToken) -> list[syncrequest.Opted]:
    """The characters a read request may be answered for: opted into reports
    and covered by the player's yes (`SyncState.may_send`)."""
    return [
        syncrequest.Opted(r.flavor, r.account, r.character)
        for r in state.characters
        if "reports" in r.scopes
        and state.may_send(token, r.flavor, r.account, r.character, "reports")
    ]


def _answer_requests(
    site: sync.Site,
    token: sync.DeviceToken,
    root: Path | None,
    *,
    stopping: Callable[[], bool] = lambda: False,
) -> tuple[list[RequestAnswer], list[str]]:
    """Fetch the pending read requests and answer each: its cleaned report,
    or why not. A request this battlehoned cannot read yet, or whose time is up,
    is left alone. What was sent goes in the sync log."""
    if stopping():
        return [], []
    state = sync.read_state()
    opted = _request_opted(state, token)
    if not opted and any("reports" in r.scopes for r in state.characters):
        # Opted into reports but not covered by the yes: the requests wait.
        return [], [
            "Read requests wait: no character is covered by your yes for reports. "
            "`battlehoned setup` or `battlehoned sync --show` asks."
        ]
    try:
        entries = sync.pending_requests(site, token)
    except sync.SyncError as exc:
        # The send before it stands: its report still comes out.
        return [], [f"Read requests were not fetched: {exc}. They wait on the site."]
    if not entries:
        return [], []
    notes: list[str] = []
    try:
        inst, _ = _discover(root)
        install_root: Path | None = Path(inst.root)
    except (BattlehonedError, OSError):
        install_root = None
    if install_root is None:
        return [RequestAnswer(id=None, command=None, outcome="waiting", reason=None)], [
            "Read requests were not answered: battlehoned found no game install here. They wait on "
            "the site until they expire."
        ]
    accounts_here = set(doctorredact.identities(install_root).accounts)
    answers: list[RequestAnswer] = []
    sent_bytes = 0
    with syncpacket.cleaning_pass():
        for entry in entries:
            if stopping():
                break  # what was answered is logged below; the rest wait
            # The player may have paused, turned requests off, logged in again or
            # opted out meanwhile (the companion runs for hours): look again
            # before each answer.
            fresh = sync.read_state()
            try:
                now_token = sync.read_device()
            except sync.SyncError:
                now_token = None
            if (
                fresh.paused
                or not fresh.requests
                or now_token is None
                or (now_token.url, now_token.secret()) != (token.url, token.secret())
                or (opted and not _request_opted(fresh, now_token))
            ):
                notes.append(
                    "Read requests stopped: sending was paused, requests were turned off, the "
                    "login changed, or reports are no longer covered. The rest wait on the site."
                )
                answers.append(RequestAnswer(id=None, command=None, outcome="waiting"))
                break
            opted = _request_opted(fresh, now_token)
            request_id = syncrequest.request_id_of(entry)
            command: str | None = None
            result: dict[str, object] | None = None
            reason: syncrequest.Reason | None = None
            try:
                request = syncrequest.parse_request(entry)
                command = request.command
                if syncrequest.expired(request):
                    answers.append(RequestAnswer(id=request.id, command=command, outcome="expired"))
                    continue
                result = _request_result(request, opted, install_root, accounts_here)
            except syncrequest.RequestError as exc:
                if exc.waiting or request_id is None:
                    answers.append(RequestAnswer(id=request_id, command=command, outcome="waiting"))
                    continue
                reason = exc.reason
            assert request_id is not None
            try:
                try:
                    size = sync.answer_request(
                        site, token, request_id, result=result, reason=reason
                    )
                except sync.SyncIdentifierError:
                    reason = "withheld"
                    size = sync.answer_request(site, token, request_id, reason=reason)
            except sync.SyncRejectedError as exc:
                notes.append(f"A read request was not answered: {exc}.")
                answers.append(RequestAnswer(id=request_id, command=command, outcome="waiting"))
                continue
            except sync.SyncError as exc:
                # The site went away or refused the token: the rest wait for the
                # next sync, and what was answered so far is logged below.
                notes.append(f"Read requests stopped: {exc}. The rest wait on the site.")
                answers.append(RequestAnswer(id=request_id, command=command, outcome="waiting"))
                break
            sent_bytes += size
            if reason is None:
                answers.append(RequestAnswer(id=request_id, command=command, outcome="answered"))
            else:
                answers.append(
                    RequestAnswer(id=request_id, command=command, outcome="refused", reason=reason)
                )
                notes.append(
                    f"A read request ({syncpacket.report_command(command) if command else 'unknown'}) "
                    f"was refused: {_REQUEST_WORDS[reason]}."
                )
        done = [a for a in answers if a.outcome in ("answered", "refused")]
        if done:
            entry_done = sync.LogEntry(
                at=datetime.now(UTC).isoformat(timespec="seconds"),
                host=site.host,
                outcome="sent",
                requests=len(done),
                bytes=sent_bytes,
            )
            sync.update_state(lambda s: s.with_log(entry_done))
            answered = sum(a.outcome == "answered" for a in done)
            notes.append(
                f"Answered {answered} of {len(entries)} read requests from {sync.site_label(site)}."
            )
    return answers, notes


@sync_app.command("log", short_help="What was sent, newest last.")
@_handled
def sync_log(
    last: Annotated[
        int, typer.Option("--last", min=1, max=sync.MAX_LOG, help="How many entries.")
    ] = 20,
    json_out: JsonOpt = False,
) -> None:
    """The sync log: each send, when, to which site, what came of it and
    how many matches and characters went; never what they held. Reads
    battlehoned's own files only.

    \f
    JSON: SyncLogReport."""
    state = sync.read_state()
    try:
        token = sync.read_device()
    except sync.SyncError:
        token = None
    host = None if token is None else (token.url.split("//", 1)[1])
    report = SyncLogReport(
        logged_in=token is not None,
        host=host,
        paused=state.paused,
        entries=state.log[-last:],
        total=len(state.log),
    )
    if json_out:
        _emit(report)
        return
    _say(f"Logged in to {host}." if host else "Not logged in.")
    if state.paused:
        _say("Sending is paused.")
    if not report.entries:
        _say("Nothing was sent yet.")
    for e in report.entries:
        what = (
            f"{e.matches} matches, {e.characters} characters, {e.reports} reports, "
            f"{e.crew} crew items, {e.bytes} bytes"
        )
        extra = f": {e.detail}" if e.detail else ""
        _say(f"{e.at}  {e.host}  {e.outcome}  {what}{extra}")


# ─── sending ─────────────────────────────────────────────────────────────────

# How many of the newest combat logs are always read for the player's own unit
# name, and, when no realm is kept for the character (M30-02), how many bytes of
# logs are read in all, newest first, before giving up. A search that found
# nothing is remembered (`RealmSearched`) and made again only when a new log
# appears.
_UNIT_NAME_LOGS = 3
_UNIT_NAME_BYTES = 64 * 1024 * 1024
_UNIT_NAME_LINES = 200_000


def _unit_logs(folder: Path, *, extended: bool) -> list[tuple[Path, int]]:
    """The combat logs to look for unit names in, newest first, each with its
    modification time: the newest `_UNIT_NAME_LOGS`, and with `extended` the
    older ones too while their sizes together stay within `_UNIT_NAME_BYTES`.
    Logs are never skipped in the middle: the age order of the places
    `_last_unit_names` compares is the order of this list."""
    logs = list(reversed(combatlog.find_logs(folder)))
    chosen: list[tuple[Path, int]] = []
    total = 0
    for n, log in enumerate(logs):
        try:
            st = longpath.stat(log)
        except OSError:
            if n < _UNIT_NAME_LOGS:
                chosen.append((log, 0))
                continue
            break
        if n >= _UNIT_NAME_LOGS and (not extended or total + st.st_size > _UNIT_NAME_BYTES):
            break
        total += st.st_size
        chosen.append((log, st.st_mtime_ns))
    return chosen


@dataclass(frozen=True)
class _UnitFound:
    """A unit name a combat log gave, and the modification time of that log."""

    name: str
    seen_ns: int


# The wire's slot tokens, by the client's slot number 1 to 19 (the order of
# `syncpacket.GearSlot`, which is `gear_slots.toml`'s numbering).
_SLOTS: tuple[syncpacket.GearSlot, ...] = get_args(syncpacket.GearSlot)
_TALENTS = re.compile(syncpacket.TALENTS_PATTERN)
_CLASS_TOKEN = re.compile(r"[A-Z]{2,16}")
_GUID_SERVER = re.compile(r"Player-([0-9]+)-")


# Each summary with the game id of the character recap counted (None when
# the reader does not say), and why there are none.
_Found = tuple[list[tuple[str | None, syncpacket.MatchSummary]], str | None]
# The matches found, by (flavor, account); and, under the key ("report", argv),
# a report command's result, kept so an install- or account-wide report (one
# whose command line names no character) is built once per run (M26-43).
_MatchCache = dict[tuple[str, str], Any]


def _sync_matches(
    inst: install.Install,
    chosen: install.Flavor,
    lay: layout.Layout,
    account: str,
    cache: _MatchCache | None = None,
) -> _Found:
    """Every match summary the flavor's combat logs give for the account
    (`battlehoned recap`'s, provisional ones included), and why there are none.
    A run reads each flavor's and account's logs once (`cache`)."""
    key = (chosen.folder, account)
    if cache is not None and key in cache:
        held: _Found = cache[key]
        return held
    read = _recap_found(inst, chosen, lay, account)
    summaries = [(m.owner_guid, m.summary) for m in read.found if m.summary is not None]
    unsent = [m for m in read.found if m.summary is None]
    words = read.words
    if unsent and words is None:
        many = "1 match" if len(unsent) == 1 else f"{len(unsent)} matches"
        words = f"{many} in the combat logs could not be sent: {unsent[0].summary_words}"
    got = (summaries, words)
    if cache is not None:
        cache[key] = got
    return got


def _own_unit_found(
    lay: layout.Layout, guid: str | None, second_names: bool, *, extended: bool = False
) -> _UnitFound | None:
    """The player's own unit name as the newest combat logs write it
    (`<First>-<Second>-<Realm>-<Region>` on Forever): the name field that
    follows the record's own GUID, so a same-named player from another realm
    is never taken. None when the record holds no GUID or no log names it;
    the GUID itself is only matched, never returned. `extended` goes on
    through older logs within a byte budget (`_unit_logs`)."""
    if not guid:
        return None
    folder = _logs_dir(lay)
    if folder is None:
        return None
    try:
        logs = _unit_logs(folder, extended=extended)
    except OSError:
        return None
    for log, seen_ns in logs:
        try:
            for n, entry in enumerate(combatlog.read_log(log)):
                if n >= _UNIT_NAME_LINES:
                    break
                if not isinstance(entry, combatlog.Record) or guid not in entry.raw:
                    continue
                named = _named_after(entry, {guid}, second_names)
                if named:
                    return _UnitFound(named[0][1], seen_ns)
        except OSError:
            continue
    return None


def _own_unit_name(lay: layout.Layout, guid: str | None, second_names: bool) -> str | None:
    """`_own_unit_found`'s name, from the newest logs only."""
    found = _own_unit_found(lay, guid, second_names)
    return found.name if found is not None else None


def _named_after(
    entry: combatlog.Record, guids: set[str], second_names: bool
) -> list[tuple[str, str]]:
    """(GUID, unit name with a realm) for each of `guids` a line names."""
    out: list[tuple[str, str]] = []
    for field, named in pairwise(entry.fields):
        if (
            isinstance(field, str)
            and field in guids
            and isinstance(named, combatlog.Quoted)
            and worldpvp.unit_parts(named.text, second_names=second_names).realm
        ):
            out.append((field, named.text))
    return out


def _last_unit_names(
    lay: layout.Layout, guids: set[str], second_names: bool, *, extended: bool = False
) -> tuple[dict[str, tuple[tuple[int, int], str]], bool]:
    """For each GUID the newest logs name: (its latest line's place, its unit
    name there). A later place compares greater: the log file's age rank
    (`find_logs` order), then the byte offset. Second value: whether places
    can be compared, False when a log was cut at the line limit (a later line
    may be unread)."""
    found: dict[str, tuple[tuple[int, int], str]] = {}
    ordered = True
    folder = _logs_dir(lay)
    if folder is None or not guids:
        return found, ordered
    try:
        logs = [log for log, _ in _unit_logs(folder, extended=extended)]
    except OSError:
        return found, ordered
    for age, log in enumerate(logs):
        wanted = guids - found.keys()
        if not wanted:
            break
        try:
            for n, entry in enumerate(combatlog.read_log(log)):
                if n >= _UNIT_NAME_LINES:
                    ordered = False
                    break
                if not isinstance(entry, combatlog.Record):
                    continue
                here = {g for g in wanted if g in entry.raw}
                if not here:
                    continue
                for guid, name in _named_after(entry, here, second_names):
                    found[guid] = ((-age, entry.offset), name)
        except OSError:
            ordered = False
    return found, ordered


def _identity_name(record: labaddon.CharDB, second_names: bool) -> str | None:
    """The character's game name as the record gives it, `battlehoned recap`'s
    rule (`_recap_characters`): the identity name, with the second name on a
    flavor with second names; None when the record holds none."""
    ident = getattr(record, "identity", None)
    if not isinstance(ident, labaddon.IdentityV5):
        return None
    name = ident.name if isinstance(ident.name, str) and ident.name else None
    if name is not None and second_names and isinstance(ident.second_name, str):
        name = f"{name}-{ident.second_name}"
    return name


def _identity_guid(record: labaddon.CharDB) -> str | None:
    ident = getattr(record, "identity", None)
    if isinstance(ident, labaddon.IdentityV5) and isinstance(ident.guid, str) and ident.guid:
        return ident.guid
    return None


def _slot_token(slot: int) -> syncpacket.GearSlot | None:
    """A slot's token on the wire, by the client's slot number; None for a
    number outside 1 to 19."""
    return _SLOTS[slot - 1] if 1 <= slot <= len(_SLOTS) else None


def _snapshot(
    record: labaddon.CharDB,
    ref: syncpacket.CharacterRef,
    taken_at: datetime,
    scopes: set[syncpacket.Scope],
) -> tuple[syncpacket.CharacterSnapshot | None, list[str]]:
    """The character's snapshot within `scopes`, or None and why."""
    why: list[str] = []
    level = dressing.level_of(record)
    identity = labaddon.identity_of(record)
    if level is None or not (identity.class_file and _CLASS_TOKEN.fullmatch(identity.class_file)):
        return None, [
            f"{ref.name}: the record holds no level or class, so no gear or binds were sent"
        ]
    items: list[syncpacket.GearItem] | None = None
    talents: str | None = None
    binds: syncpacket.BindsSummary | None = None
    if "gear_talents" in scopes:
        section = record.gear
        if isinstance(section, labaddon.Gear):
            filled, _ = gear.rows(section, gear.shipped_slot_table())
            items = []
            seen: set[str] = set()
            for row in filled:
                slot = _slot_token(row.slot)
                if slot is None or row.item_id is None or slot in seen:
                    continue
                seen.add(slot)
                items.append(
                    syncpacket.GearItem(
                        slot=slot,
                        item_id=row.item_id,
                        enchant_id=row.enchant_id or None,
                        gem_ids=[g for g in row.gem_ids if g > 0][:4],
                    )
                )
        else:
            why.append(f"{ref.name}: the record holds no gear")
        held = getattr(record, "talents", None)
        cls = getattr(held, "class_", None) if held is not None else None
        if (
            isinstance(cls, labaddon.ClassTalents)
            and cls.export
            and len(cls.export) <= 512
            and _TALENTS.fullmatch(cls.export)
        ):
            talents = cls.export
    if "binds_macros" in scopes:
        bindings = getattr(record, "bindings", None)
        macros = getattr(record, "macros", None)
        if isinstance(bindings, labaddon.Bindings) and isinstance(macros, labaddon.Macros):
            binds = syncpacket.BindsSummary(
                binds=len(bindings.list_),
                account_macros=macros.account,
                character_macros=macros.character,
            )
        else:
            why.append(f"{ref.name}: the record holds no bindings or macros")
    if items is None and talents is None and binds is None:
        return None, why
    try:
        snap = syncpacket.CharacterSnapshot(
            character=ref,
            taken_at=taken_at,
            level=level,
            class_name=identity.class_file,
            gear=items,
            talents=talents,
            binds=binds,
        )
    except ValidationError:
        return None, [*why, f"{ref.name}: the record holds a value the site does not take"]
    return snap, why


def _sync_identity_realm(record: labaddon.CharDB) -> str | None:
    """The record's own realm, never the value `UnitFullName` gave (on
    Forever the second name), as `battlehoned recap` reads it."""
    ident = getattr(record, "identity", None)
    if not isinstance(ident, labaddon.IdentityV5) or ident.realm_from == "full_name":
        return None
    return ident.realm if isinstance(ident.realm, str) and ident.realm else None


def _server_digits(guid: str | None) -> str | None:
    """The digits after `Player-` in a GUID: probably the server's id
    [verify]."""
    match = _GUID_SERVER.match(guid or "")
    return match.group(1) if match else None


def _sibling_realm(
    lay: layout.Layout,
    files: Sequence[layout.SavedVariablesFile],
    target: layout.SavedVariablesFile,
    guid: str | None,
    second_names: bool,
) -> tuple[str | None, str | None, str | None]:
    """A realm for a character whose record holds none and no log names
    (M26-38), from the other characters under the same realm folder of the
    same account. Returns (realm, where it came from, None), or (None, None,
    why); all None when no sibling has one.

    The owner's statement (2026-12-15, not checked against the client): a
    Forever player is on one realm type, and changing it changes every
    character (`docs/GLOSSARY.md`, Ruleset). The log writes that type where
    retail writes the realm. That one WTF folder is one realm is otherwise
    assumed, [verify]. A sibling whose GUID's server digits differ from
    `guid`'s is ignored [verify].

    A sibling's realm is its combat log unit name's (for its record's own
    GUID), else its record's; a record may hold another kind of string, so
    when any sibling has a log value only log values are used. When log
    values differ on a flavor with second names (Forever), the type was
    changed: the latest log line's is the current one, taken if the lines can
    be ordered. Every other disagreement takes none. Nothing else is guessed
    from (L6). The region is not taken: it comes from Config.wtf or the crew
    book as for every character."""
    siblings: dict[str, list[layout.SavedVariablesFile]] = {}
    for f in files:
        if (
            f.scope == "character"
            and f.realm_folder == target.realm_folder
            and f.character_folder is not None
            and f.character_folder != target.character_folder
        ):
            siblings.setdefault(f.character_folder, []).append(f)
    server = _server_digits(guid)
    held: dict[str, tuple[str | None, str | None]] = {}  # folder -> (GUID, record's realm)
    for folder in sorted(siblings):
        try:
            record = _listed(labaddon.read_char, lay, _chosen_lab_file(siblings[folder]).path)
        except (BattlehonedError, OSError):
            continue
        other = _identity_guid(record)
        digits = _server_digits(other)
        if server is not None and digits is not None and digits != server:
            continue
        held[folder] = (other, _sync_identity_realm(record))
    named, ordered = _last_unit_names(
        lay, {g for g, _ in held.values() if g}, second_names, extended=True
    )
    logged: dict[str, tuple[tuple[int, int], str]] = {}  # folder -> (place, realm)
    recorded: dict[str, str] = {}
    for folder, (other, own) in held.items():
        place, unit = named.get(other or "", ((0, 0), ""))
        realm = worldpvp.unit_parts(unit, second_names=second_names).realm if unit else None
        if realm:
            logged[folder] = (place, realm)
        elif own is not None:
            recorded[folder] = own
    values = {r for _, r in logged.values()} if logged else set(recorded.values())
    if not values:
        return None, None, None
    newer = ""
    if len(values) == 1:
        first = min(logged or recorded)
    elif logged and second_names and ordered:
        first = max(sorted(logged), key=lambda name: logged[name][0])
        newer = "; the others differ, and this is the latest combat log line's"
    else:
        return (
            None,
            None,
            f"the records or combat logs of the characters in WTF folder {target.realm_folder} "
            "name different realms, so none was taken",
        )
    if logged:
        realm, source = logged[first][1], f"{first}'s combat log line"
    else:
        realm, source = recorded[first], f"{first}'s record"
    return realm, source + newer, None


# The report kinds a sync runs: a report makes no request.
# `addons updates` asks GitHub (ADR-0043: only the player's own run asks), so
# it is not run; the player's last run is sent (`_kept_updates`). `char twink`
# is run with `--cached-only` (M26-26): it reads the game tables already
# cached and downloads nothing (the sync fetches them first, when it may).
_REPORT_NOT_RUN = frozenset({"addons updates"})
_REPORT_RUN: tuple[str, ...] = tuple(k for k in syncpacket.REPORT_KINDS if k not in _REPORT_NOT_RUN)
_REPORT_NO_ARGUMENTS = frozenset(
    {"snap list", "snap verify", "profile list", "mcp log", "talents list", "looks list"}
)
# The commands that keep a file when the player runs them: `char advise` its
# packet, `talents char` its table database.
_REPORT_NO_SAVE = frozenset({"char advise", "talents char"})
_REPORT_TIMEOUT_S = 300.0
# A line at least this often while reports are being built (M30-23).
_PROGRESS_EVERY_S = 20.0
# The companion waits this long after a failed item data download (M30-23),
# gives all of one pass's downloads this long together, so match summaries
# never wait longer, and looks again this long after finding the game running.
_ITEM_DATA_WAIT_S = 3600.0
_ITEM_DATA_BUDGET_S = 600.0
_ITEM_DATA_LOOK_S = 60.0
# The reports of one pass share a single pool (M26-47), sized to the CPUs.
_REPORT_WORKERS_MIN = 2
_REPORT_WORKERS_MAX = 8
# Started first, since the pass waits for the slowest: the reports that take
# longest on a real install (measured, M26-47). The rest follow in order.
_REPORT_LONGEST_FIRST: tuple[str, ...] = ("addons scan", "char advise", "live recap")
# The most of a child's output read: past it the child is stopped.
_REPORT_OUTPUT_CAP = 8 * syncpacket.MAX_REPORT_BYTES
_REPORT_CHUNK = 64 * 1024
# `_run_report`'s codes for a child stopped by battlehoned (or not started).
_REPORT_FAILED = -1
_REPORT_TOO_LARGE = -2
_REPORT_TIMED_OUT = -3


def _report_argv(kind: str, row: sync.CharacterScopes, name: str, install_root: Path) -> list[str]:
    """`kind`'s command line for the opted-in character, `--json` last. Each
    value is joined to its option (`--character=NAME`), so none is read as
    an option of its own; no shell ever sees it."""
    at = [f"--root={install_root}"]
    flavor = [f"--flavor={row.flavor}"]
    account = [f"--account={row.account}"]
    character = [f"--character={row.character}"]
    if kind == "log practice-trends":
        args = [f"--character={name}"]
    elif kind in _REPORT_NO_ARGUMENTS:
        args = []
    elif kind in ("filemap gaps", "install show"):
        args = at
    elif kind == "char kept":
        # No `--flavor`: a kept character's flavor folder may be gone.
        args = [*account, *at]
    elif kind == "market history":
        args = [*account, *flavor]
    elif kind.startswith(("addons ", "doctor")):
        args = [*flavor, *at]
    elif kind == "state plan":
        args = [*character, *flavor, *at]
    else:
        args = [*account, *character, *flavor, *at]
    if kind == "char twink":
        args = [*args, "--cached-only"]  # the report downloads nothing (M26-26)
    if kind == "live recap":
        args = [*args, "--character-only"]  # nothing of the crew book (ADR-0036)
    if kind in _REPORT_NO_SAVE:
        args = [*args, "--no-save"]  # building a report writes no file (M26-45)
    return [*syncpacket.report_command(kind).split(), *args, "--json"]


# `subprocess.CREATE_NO_WINDOW` on Windows: a child of the companion, which has
# no console, never opens one; 0 elsewhere.
_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0


def _battlehoned_argv() -> list[str]:
    """The running interpreter by absolute path, never a name on PATH, with
    the working directory kept off the import path (`-P`); as `battlehoned mcp`
    starts its reports. No interpreter path, or a relative one, refuses."""
    exe = sys.executable
    if not exe or not Path(exe).is_absolute():
        raise sync.SyncError(
            "the running Python has no absolute path to start the reports with; nothing was sent"
        )
    if os.name == "nt" and Path(exe).name.lower() == "pythonw.exe":
        # The companion at login runs with no console; its reports run on the
        # console `python.exe` beside it, which `_NO_WINDOW` keeps from showing
        # a window and which has the pipes the report is read from (M30-11).
        console = Path(exe).with_name("python.exe")
        if console.is_file():
            exe = str(console)
    return [exe, "-P", "-m", "battlehoned"]


def _stop(process: subprocess.Popen[bytes]) -> None:
    """Kill the child and, on POSIX, its whole session."""
    try:
        if os.name == "posix":
            os.killpg(process.pid, signal.SIGKILL)
        else:
            process.kill()
    except (ProcessLookupError, PermissionError, OSError):
        pass


def _run_report(
    argv: list[str], *, cwd: Path | None = None, timeout: float | None = None
) -> tuple[int, str]:
    """Run `battlehoned <argv>` in a child process (in `cwd` when given): no
    shell, stdin closed, stderr discarded. Its exit code and standard
    output, read up to `_REPORT_OUTPUT_CAP` bytes; a child that prints more
    (`_REPORT_TOO_LARGE`) or does not finish in `timeout` seconds (by
    default `_REPORT_TIMEOUT_S`; `_REPORT_TIMED_OUT`) is killed, its session with it, and reaped."""
    command = [*_battlehoned_argv(), *argv]
    try:
        process = subprocess.Popen(
            command,
            cwd=cwd,
            env=dict(os.environ),
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            shell=False,
            start_new_session=os.name == "posix",
            creationflags=_NO_WINDOW,
        )
    except OSError:
        return _REPORT_FAILED, ""
    assert process.stdout is not None
    out = bytearray()
    over = threading.Event()

    def pump(stream: IO[bytes]) -> None:
        while chunk := stream.read(_REPORT_CHUNK):
            if len(out) + len(chunk) > _REPORT_OUTPUT_CAP:
                over.set()
                _stop(process)
                return
            out.extend(chunk)

    reader = threading.Thread(target=pump, args=(process.stdout,), daemon=True)
    reader.start()
    timed_out = False
    try:
        process.wait(timeout=_REPORT_TIMEOUT_S if timeout is None else timeout)
    except subprocess.TimeoutExpired:
        timed_out = True
        _stop(process)
        process.wait()
    if os.name == "posix":
        # Anything the child started and left holding the pipe goes too.
        _stop(process)
    reader.join(timeout=5.0)
    if not reader.is_alive():
        process.stdout.close()
    if over.is_set():
        return _REPORT_TOO_LARGE, ""
    if timed_out:
        return _REPORT_TIMED_OUT, ""
    return process.returncode, out.decode("utf-8", errors="replace")


_RunReport = Callable[[list[str]], tuple[int, str]]


def _kept_updates(
    row: sync.CharacterScopes, ref: syncpacket.CharacterRef, install_root: Path
) -> tuple[syncpacket.ReportItem | None, str | None]:
    """The report of the player's last `addons updates` run on this flavor,
    dated when it ran, or None with why it is not sent (no why when there was
    no run)."""
    kept = addonupdates.read_run(row.flavor, install_root)
    if kept is None:
        return None, None
    try:
        item = syncpacket.make_report_item(
            "addons updates",
            ref,
            kept.report,
            install_root=install_root,
            accounts=[row.account],
            synced_at=kept.at,
        )
    except (ValidationError, ValueError):
        return None, "addons updates (a report the site does not take)"
    return item, None


def _report_workers() -> int:
    return max(_REPORT_WORKERS_MIN, min(_REPORT_WORKERS_MAX, os.cpu_count() or 4))


class _ReportPool:
    """The one pool that runs the report commands of a whole pass. A command
    line that names no character gives the same report for every character:
    it is run once per pass and its result shared (M26-43), also while it is
    still running (`futures`). A command line with `--character` differs per
    character, so is never shared. Submit from one thread only."""

    def __init__(
        self,
        run: _RunReport | None,
        cache: _MatchCache | None,
        stopping: Callable[[], bool] = lambda: False,
        memory: reportmemory.ReportMemory | None = None,
    ) -> None:
        self.stopping = stopping
        self.memory = memory
        self.run = run or _run_report
        self.cache = cache
        self.executor = ThreadPoolExecutor(max_workers=_report_workers())
        self.futures: dict[tuple[str, str], Future[tuple[int, str]]] = {}
        self.started: float | None = None
        self.ready = 0  # characters whose reports have all been collected

    def __enter__(self) -> Self:
        return self

    def __exit__(self, exc_type: object, *_: object) -> None:
        # On an error or Ctrl-C the reports still queued are not started (the
        # ones running finish); nothing waits on a cancelled one.
        self.executor.shutdown(wait=True, cancel_futures=exc_type is not None)

    def submit(self, argv: list[str]) -> Future[tuple[int, str]]:
        key = ("report", "\0".join(argv))
        if key in self.futures:
            return self.futures[key]
        if self.cache is not None and key in self.cache:
            held: Future[tuple[int, str]] = Future()
            held.set_result(self.cache[key])
            self.futures[key] = held
            return held

        def work() -> tuple[int, str]:
            if self.stopping():  # queued, and the companion is quitting
                return _REPORT_FAILED, ""
            result = self.run(argv)
            if self.cache is not None:
                self.cache[key] = result
            return result

        self.futures[key] = self.executor.submit(work)
        return self.futures[key]


class _ReportsRun:
    """One character's reports, started and not yet collected."""

    def __init__(
        self,
        row: sync.CharacterScopes,
        ref: syncpacket.CharacterRef,
        install_root: Path,
        jobs: list[tuple[str, list[str]]],
        futures: list[Future[tuple[int, str]]],
        pool: _ReportPool,
    ) -> None:
        self.row, self.ref, self.install_root = row, ref, install_root
        self.jobs, self.futures, self.pool = jobs, futures, pool


def _start_reports(
    row: sync.CharacterScopes,
    ref: syncpacket.CharacterRef,
    install_root: Path,
    pool: _ReportPool,
) -> _ReportsRun:
    """Start each allowlisted report of the character on `pool`, the slowest
    first, and return at once. `_finish_reports` collects them. With a
    `pool.memory`, only those it says are due (M31-29)."""
    jobs = [(kind, _report_argv(kind, row, ref.name, install_root)) for kind in _REPORT_RUN]
    if pool.memory is not None:
        jobs = pool.memory.due(install_root, row, ref, jobs)
    if _counted(jobs) and pool.started is None:
        pool.started = time.monotonic()
    rank = {kind: n for n, kind in enumerate(_REPORT_LONGEST_FIRST)}
    order = sorted(range(len(jobs)), key=lambda i: (rank.get(jobs[i][0], len(rank)), i))
    futures: list[Future[tuple[int, str]]] = [Future() for _ in jobs]
    for i in order:
        futures[i] = pool.submit(jobs[i][1])
    return _ReportsRun(row, ref, install_root, jobs, futures, pool)


def _counted(jobs: Sequence[tuple[str, list[str]]]) -> bool:
    """Whether `jobs` hold a report that is not built every time: only then
    are they said to have been built (M31-29)."""
    return any(kind not in reportmemory.ALWAYS for kind, _ in jobs)


def _kind_words(kind: str) -> str:
    """A report kind as the player reads it in a note. The stored kind
    (`char twink`) is unchanged; only what is printed is in plain words."""
    return (
        "the gear upgrades still missing"
        if kind == "char twink"
        else syncpacket.report_command(kind)
    )


def _finish_reports(run: _ReportsRun) -> tuple[list[syncpacket.SyncItem], list[str]]:
    """Wait for the character's reports and wrap each, cleaned by
    `syncpacket.make_report_item`; and why any was left out. A command that
    exits with an error still counts when it printed its report (`addons
    check` and the like exit 1 on a finding)."""
    row, ref, install_root, jobs = run.row, run.ref, run.install_root, run.jobs
    while _wait_futures(run.futures, timeout=_PROGRESS_EVERY_S).not_done:
        if run.pool.stopping():
            continue
        every = run.pool.futures.values()
        _note("Still building reports: {} of {} done...", sum(f.done() for f in every), len(every))
    outputs = [future.result() for future in run.futures]
    if run.pool.stopping():
        return [], []  # some were never run; the caller sends nothing
    if _counted(jobs):
        run.pool.ready += 1
        _note("Reports for {} are ready.", ref.name)
    # `char kept` lists an account's characters: only those opted into
    # reports go (ADR-0050 decision 6).
    opted_in = {
        (r.flavor, r.account, r.character)
        for r in sync.read_state().characters
        if "reports" in r.scopes
    }
    items: list[syncpacket.SyncItem] = []
    left: list[str] = []
    for (kind, _), (code, out) in zip(jobs, outputs, strict=True):
        try:
            body = json.loads(out)
        except ValueError:
            body = None
        if code == _REPORT_TOO_LARGE:
            left.append(f"{_kind_words(kind)} (too large)")
            continue
        if code == _REPORT_TIMED_OUT:
            left.append(f"{_kind_words(kind)} (did not finish in time)")
            continue
        if kind == "char twink" and code == EXIT_REFUSED:
            left.append(
                "the gear upgrades still missing (the game's item data is not downloaded yet; "
                "run `battlehoned char upgrades` once, then sync again)"
            )
            continue
        if not isinstance(body, dict):
            left.append(f"{_kind_words(kind)} (exit {code}, no report)")
            continue
        try:
            item = syncpacket.make_report_item(
                kind,
                ref,
                body,
                install_root=install_root,
                accounts=[row.account],
                opted_in=opted_in,
            )
            items.append(item)
            if run.pool.memory is not None:
                run.pool.memory.built(row, kind, item)
        except (ValidationError, ValueError):
            # The error names the field, never the body; say only which.
            left.append(f"{_kind_words(kind)} (a report the site does not take)")
    updates, why = _kept_updates(row, ref, install_root)
    if updates is not None:
        items.append(updates)
    if why is not None:
        left.append(why)
    notes = []
    if left:
        notes.append(f"{row.character}: these reports were not sent: {', '.join(left)}")
    return items, notes


def _sync_reports(
    row: sync.CharacterScopes,
    ref: syncpacket.CharacterRef,
    install_root: Path,
    run_report: _RunReport | None = None,
    cache: _MatchCache | None = None,
) -> tuple[list[syncpacket.SyncItem], list[str]]:
    """One character's reports, built on a pool of their own."""
    with _ReportPool(run_report, cache) as pool:
        return _finish_reports(_start_reports(row, ref, install_root, pool))


def _sync_crew(
    row: sync.CharacterScopes,
    ref: syncpacket.CharacterRef,
    lay: layout.Layout,
    install_root: Path,
    dest: str | None,
) -> tuple[list[syncpacket.SyncItem], list[str]]:
    """The crew book of the character's game account (`crewsync.build`: read
    from battlehoned's crew database through its read-only readers, which this
    does not bring up to date), each body cleaned as a report is. One
    account's book is sent once, for the first opted-in character of it
    (the others are left out and say so)."""
    from battlehoned import crewsync

    first = next(
        (
            r
            for r in sync.read_state().characters
            if "crew" in r.scopes and (r.flavor, r.account) == (row.flavor, row.account)
        ),
        None,
    )
    if first is not None and first.character != row.character:
        return [], [
            f"{row.character}: its crew book is the one of {first.character}'s account, "
            "sent once, with that character"
        ]
    unbuilt: list[str] = []
    try:
        bodies = crewsync.build(
            row.flavor,
            row.account,
            second_names=layout.has_second_names(lay),
            skipped=unbuilt,
            # Only what this computer sent to this run's site; a dry run with
            # no login has sent nothing.
            emptied=dest is not None and bool(sync.read_state().crew_sent_of(ref, dest)),
        )
    except (BattlehonedError, OSError, ValidationError, ValueError) as exc:
        return [], [f"{row.character}: its crew book was not sent: {type(exc).__name__}"]
    now = datetime.now(UTC)
    items: list[syncpacket.SyncItem] = []
    left = 0
    for kind, subject, body in bodies:
        try:
            items.append(
                syncpacket.make_crew_item(
                    kind,
                    subject,
                    ref,
                    body,
                    install_root=install_root,
                    accounts=[row.account],
                    synced_at=now,
                )
            )
        except (ValidationError, ValueError):
            left += 1
    notes = []
    left += len(unbuilt)
    if left:
        notes.append(
            f"{row.character}: {left} crew book items were not sent (not a shape the site takes)"
        )
    if not bodies:
        notes.append(
            f"{row.character}: battlehoned's crew database for this account holds no players yet; "
            "run `battlehoned crew sync`, then sync again"
        )
    return items, notes


_ItemsFound = tuple[list[syncpacket.SyncItem], list[str]]


class _Pending:
    """A character whose reports are started and not yet collected
    (`_sync_items` with a `pool`); `finish` waits for them."""

    def __init__(self, steps: Generator[None, None, _ItemsFound]) -> None:
        self._steps = steps

    def finish(self) -> _ItemsFound:
        try:
            next(self._steps)
        except StopIteration as done:
            found: _ItemsFound = done.value
            return found
        raise AssertionError("a character's steps yield once")


def _sync_items(
    row: sync.CharacterScopes,
    root: Path | None,
    cache: _MatchCache | None = None,
    run_report: _RunReport | None = None,
    *,
    dest: str | None = None,
    remarks: list[str] | None = None,
    pool: _ReportPool | None = None,
) -> _ItemsFound | _Pending:
    """What one opted-in character holds within its scopes, and why anything
    was left out. Each item names its character with its own ref. What the
    player should know about what is sent goes to `remarks`. With a `pool`
    (M26-47) it returns once the character's reports are started, as a
    `_Pending` to `finish`; with none it runs its own and returns the result."""
    if pool is None:
        with _ReportPool(run_report, cache) as own:
            made = _sync_items(row, root, cache, dest=dest, remarks=remarks, pool=own)
            return made.finish() if isinstance(made, _Pending) else made
    steps = _sync_steps(row, root, cache, pool, dest=dest, remarks=remarks)
    try:
        next(steps)
    except StopIteration as done:
        found: _ItemsFound = done.value
        return found
    return _Pending(steps)


def _sync_each(
    rows: Sequence[sync.CharacterScopes],
    root: Path | None,
    cache: _MatchCache | None = None,
    run_report: _RunReport | None = None,
    *,
    dest: str | None = None,
    remarks: list[str] | None = None,
    stopping: Callable[[], bool] = lambda: False,
    memory: reportmemory.ReportMemory | None = None,
) -> list[_ItemsFound]:
    """`_sync_items` of each row, in order, with the same result for each as
    if it were run alone. The reports of all the rows run on one pool
    (M26-47): every row is read and its reports started first, then each
    row's reports are collected in turn, so no character waits for another's
    slowest one."""
    with _ReportPool(run_report, cache, stopping, memory) as pool:
        # Once `stopping`, the list is short and the caller must not use it.
        started: list[_ItemsFound | _Pending] = []
        for row in rows:
            if stopping():
                break
            started.append(_sync_items(row, root, cache, dest=dest, remarks=remarks, pool=pool))
        found: list[_ItemsFound] = []
        for one in started:
            if stopping():
                break
            found.append(one.finish() if isinstance(one, _Pending) else one)
        if pool.started is not None and not stopping():
            _note(
                "Built the reports for {} in {}.",
                _plural(pool.ready, "character"),
                _plural(round(time.monotonic() - pool.started), "second"),
            )
        if memory is not None and memory.link_out and not stopping():
            _note(
                "A link in the game's or battlehoned's folder leads outside them, so every "
                "report is built each time."
            )
        if memory is not None and memory.skipped and not stopping():
            if pool.started is None:
                _note(
                    "Reports: nothing has changed since they were last sent, so only the health "
                    "check was built again."
                )
            else:
                _note(
                    "{} not built again: nothing they are made from has changed.",
                    _plural(memory.skipped, "report"),
                )
        return found


_KEEP_REALMS = [True]


@contextlib.contextmanager
def _realms_kept(on: bool) -> Generator[None, None, None]:
    """Whether a realm found in a log is kept in the sync state while this
    runs: not for a dry run, which changes nothing on this computer."""
    before = _KEEP_REALMS[0]
    _KEEP_REALMS[0] = on
    try:
        yield
    finally:
        _KEEP_REALMS[0] = before


def _guid_sha256(guid: str | None) -> str | None:
    return hashlib.sha256(guid.encode("utf-8")).hexdigest() if guid else None


def _kept_realm(
    lay: layout.Layout, row: sync.CharacterScopes, account: str, guid: str | None
) -> sync.KeptRealm | None:
    """The realm kept for this character from an earlier combat log, if any
    (the record's own GUID must be the same)."""
    digest = _guid_sha256(guid)
    if digest is None:
        return None
    try:
        state = sync.read_state()
    except sync.SyncError:
        return None
    return state.kept_realm(str(lay.install_root), row.flavor, account, row.character, digest)


def _keep_realm(
    lay: layout.Layout,
    row: sync.CharacterScopes,
    account: str,
    guid: str | None,
    found: _UnitFound,
    second_names: bool,
) -> None:
    """Keep the realm a log line gave (a newer log's replaces an older one's)
    in battlehoned's own sync state. Never fatal: a state that cannot be written
    only means the logs are read again next time."""
    digest = _guid_sha256(guid)
    realm = worldpvp.unit_parts(found.name, second_names=second_names).realm
    if digest is None or not realm or not _KEEP_REALMS[0]:
        return
    entry = sync.KeptRealm(
        install=str(lay.install_root),
        flavor=row.flavor,
        account=account,
        character=row.character,
        guid_sha256=digest,
        realm=realm,
        seen_ns=found.seen_ns,
    )
    with contextlib.suppress(sync.SyncError, ValueError):
        sync.update_state(lambda s: s.with_realm(entry))


def _logs_stamp(lay: layout.Layout) -> tuple[int, int]:
    """How many combat logs there are and the newest one's modification time:
    what tells a search of the older logs that a new log has appeared."""
    folder = _logs_dir(lay)
    if folder is None:
        return 0, 0
    try:
        logs = combatlog.find_logs(folder)
        newest = longpath.stat(logs[-1]).st_mtime_ns if logs else 0
    except OSError:
        return 0, 0
    return len(logs), newest


def _searched_already(
    lay: layout.Layout, row: sync.CharacterScopes, account: str, guid: str | None
) -> bool:
    """Whether the older logs were already searched for this character's realm
    and no log has appeared since: it is not read through again (a character
    whose realm is never found would cost the whole budget on every pass)."""
    digest = _guid_sha256(guid)
    if digest is None:
        return False
    try:
        state = sync.read_state()
    except sync.SyncError:
        return False
    done = state.searched_for(str(lay.install_root), row.flavor, account, row.character, digest)
    return done is not None and (done.count, done.newest_ns) == _logs_stamp(lay)


def _remember_search(
    lay: layout.Layout, row: sync.CharacterScopes, account: str, guid: str | None
) -> None:
    digest = _guid_sha256(guid)
    if digest is None or not _KEEP_REALMS[0]:
        return
    count, newest = _logs_stamp(lay)
    entry = sync.RealmSearched(
        install=str(lay.install_root),
        flavor=row.flavor,
        account=account,
        character=row.character,
        guid_sha256=digest,
        count=count,
        newest_ns=newest,
    )
    with contextlib.suppress(sync.SyncError, ValueError):
        sync.update_state(lambda s: s.with_searched(entry))


def _sync_steps(
    row: sync.CharacterScopes,
    root: Path | None,
    cache: _MatchCache | None,
    pool: _ReportPool,
    *,
    dest: str | None,
    remarks: list[str] | None,
) -> Generator[None, None, _ItemsFound]:
    """`_sync_items` in two steps: it yields once, after starting the
    character's reports and before waiting for them, and returns the items
    and notes. A character with no reports to run never yields."""
    try:
        inst, chosen, lay = _open(root, row.flavor)
        acct = _select_account(lay, row.account)
        files = [f for f in lay.saved_variables() if f.account == acct.folder and _is_lab_file(f)]
        target, _, _ = _lab_char_file(lay, acct, files, row.character)
        record = _listed(labaddon.read_char, lay, target.path)
    except (BattlehonedError, OSError) as exc:
        return [], [f"{row.character} ({row.flavor}): not read ({exc})"]
    second = layout.has_second_names(lay)
    own_name = _identity_name(record, second)
    scopes = set(row.scopes)
    items: list[syncpacket.SyncItem] = []
    notes: list[str] = []
    if "matches" in scopes:
        # Each summary keeps the ref recap made from its own match's log. It
        # is this character's only when recap counted this character's game
        # id: a name can be another character's (ADR-0050: only what the
        # player opted in is sent).
        found, why = _sync_matches(inst, chosen, lay, acct.folder, cache)
        guid = _identity_guid(record)
        if guid is None:
            notes.append(
                f"{row.character}: its matches cannot be matched to it (no GUID in the "
                "lab-addon record); log in once with the current lab-addon, then /reload"
            )
        else:
            items += [summary for owner, summary in found if owner == guid]
            if why:
                notes.append(why)
    if scopes & {"gear_talents", "binds_macros", "reports", "crew"}:
        # The snapshot's (and the reports') ref, by recap's rules: the region from Config.wtf,
        # else the crew book's; the name from the record, else the unit
        # name; the realm from the unit name the record's own GUID has in
        # the newest logs, else the record's.
        try:
            where = region.read(lay.flavor_path, root=lay.install_root).region
        except (BattlehonedError, OSError):
            where = None
        try:
            held = _live_book(lay, acct.folder).book
        except (BattlehonedError, OSError):
            held = None
        own_guid = _identity_guid(record)
        kept_realm = _kept_realm(lay, row, acct.folder, own_guid)
        searched = kept_realm is not None or _searched_already(lay, row, acct.folder, own_guid)
        found_unit = _own_unit_found(lay, own_guid, second, extended=not searched)
        if found_unit is None and not searched:
            _remember_search(lay, row, acct.folder, own_guid)
        own_unit = found_unit.name if found_unit is not None else None
        if found_unit is not None:
            _keep_realm(lay, row, acct.folder, own_guid, found_unit, second)
        made = syncpacket.character_ref(
            name=own_name,
            # A log line wins (`character_ref`); with none, the realm kept from
            # an older one, else the record's.
            realm=kept_realm.realm if kept_realm is not None else _sync_identity_realm(record),
            unit_name=own_unit,
            second_names=second,
            region=where,
            book_region=held.region if held is not None else None,
        )
        if isinstance(made, str) and "realm is not known" in made:
            # M26-38: an older record holds no realm; take it from the
            # siblings under the same realm folder when they agree.
            sib, source, refused = _sibling_realm(lay, files, target, own_guid, second)
            if sib is not None:
                retry = syncpacket.character_ref(
                    name=own_name,
                    realm=sib,
                    unit_name=own_unit,
                    second_names=second,
                    region=where,
                    book_region=held.region if held is not None else None,
                )
                if not isinstance(retry, str):
                    made = retry
                    if remarks is not None:
                        why_one = (
                            "A Forever player is on one realm type for all characters, as "
                            "battlehoned's owner states it (not checked against the game)."
                            if second
                            else "battlehoned assumes that folder is one realm."
                        )
                        remarks.append(
                            f"{row.character}: no realm in its record or the combat logs read; "
                            f'using "{sib}", taken from {source} in the same WTF folder '
                            f"({target.realm_folder}). {why_one}"
                        )
            elif refused is not None:
                made = f"{made} ({refused})"
        if isinstance(made, str):
            if scopes & {"gear_talents", "binds_macros"}:
                notes.append(f"{row.character}: its snapshot was not sent: {made}")
            if "reports" in scopes:
                notes.append(f"{row.character}: its reports were not sent: {made}")
            if "crew" in scopes:
                notes.append(f"{row.character}: its crew book was not sent: {made}")
        else:
            if scopes & {"gear_talents", "binds_macros"}:
                seconds, nanos = divmod(target.mtime_ns, 1_000_000_000)
                taken = datetime.fromtimestamp(seconds, UTC) + timedelta(microseconds=nanos // 1000)
                snap, why_list = _snapshot(record, made, taken, scopes)
                notes += why_list
                if snap is not None:
                    items.append(snap)
            if "reports" in scopes:
                started = _start_reports(row, made, Path(lay.install_root), pool)
                yield
                found_reports, why_reports = _finish_reports(started)
                items += found_reports
                notes += why_reports
            if "crew" in scopes:
                found_crew, why_crew = _sync_crew(row, made, lay, Path(lay.install_root), dest)
                items += found_crew
                notes += why_crew
    return items, notes


def _packet_lines(packets: list[syncpacket.SyncPacket]) -> None:
    """What the packets hold, as short readable lines (`_packet_readable`), not
    the raw JSON, which `battlehoned sync --dry-run --json` prints word for word."""
    total = sum(len(sync.packet_bytes(p)) for p in packets)
    _say(f"{_plural(len(packets), 'packet')}, {_setup_size_words(total)} in all:")
    for line in _packet_readable(packets):
        _say(line)
    _say_prose(
        "Everything that would be sent, word for word, is what `battlehoned sync --dry-run --json` prints."
    )
    for packet in packets:
        for item in packet.items:
            if isinstance(item, syncpacket.MatchSummary) and item.level is None:
                _say(
                    f"Level unknown: the match on {item.map_name} at "
                    f"{item.started_at.isoformat()} is sent with no level; "
                    "none was guessed."
                )


def _crew_books_in(
    packets: list[syncpacket.SyncPacket], owner_of: dict[str, str]
) -> set[tuple[str, str]]:
    """The `(flavor, account)` crew books that `packets` hold items of."""
    books: set[tuple[str, str]] = set()
    for packet in packets:
        for item in packet.items:
            if isinstance(item, syncpacket.CrewItem):
                flavor, account, _ = json.loads(owner_of[sync.item_key(item)])
                books.add((flavor, account))
    return books


def _consent_split(
    state: sync.SyncState, token: sync.DeviceToken | None, rows: list[sync.CharacterScopes]
) -> tuple[list[sync.CharacterScopes], list[str]]:
    """The rows narrowed to what a send without a showing may cover
    (`SyncState.may_send`, the one question), and the names of the characters
    with something left waiting for its yes."""
    kept: list[sync.CharacterScopes] = []
    waiting: set[str] = set()
    for r in rows:
        ok = [s for s in r.scopes if state.may_send(token, r.flavor, r.account, r.character, s)]
        if len(ok) < len(r.scopes):
            waiting.add(r.character.split("/", 1)[-1])
        if ok:
            kept.append(r.model_copy(update={"scopes": ok}))
    return kept, sorted(waiting)


def _consented(
    state: sync.SyncState,
    token: sync.DeviceToken,
    packet: syncpacket.SyncPacket,
    owner_of: dict[str, str],
) -> bool:
    """Whether every item of `packet` is covered, by `state` as it is now."""
    for item in packet.items:
        owner = owner_of.get(sync.item_key(item))
        if owner is None:
            return False
        flavor, account, character = json.loads(owner)
        if not all(
            state.may_send(token, flavor, account, character, s) for s in sync.scopes_needed(item)
        ):
            return False
    return True


def _still_opted_in(
    state: sync.SyncState, packet: syncpacket.SyncPacket, owner_of: dict[str, str]
) -> bool:
    """Whether every item of `packet` still has its character opted into the
    scopes it needs, in `state` as it is on disk now."""
    held = {
        json.dumps([r.flavor, r.account, r.character], ensure_ascii=False): set(r.scopes)
        for r in state.characters
    }
    for item in packet.items:
        owner = owner_of.get(sync.item_key(item))
        if owner is None or not sync.scopes_needed(item) <= held.get(owner, set()):
            return False
    return True


def _send_packets(
    site: sync.Site,
    token: sync.DeviceToken,
    packets: list[syncpacket.SyncPacket],
    owner_of: dict[str, str],
    *,
    due: bool,
    notes: list[str],
    stopping: Callable[[], bool] = lambda: False,
) -> list[sync.IngestResult]:
    """Send the packets the player agreed to (`sync`, `sync setup`), looking
    again before each at what changed meanwhile; log each and remember what
    was sent. `due`: this run showed or asked about the first packet."""
    results: list[sync.IngestResult] = []
    for packet in packets:
        if stopping():
            break
        # The player may have paused, or opted a character out, since this
        # run read the state (the companion runs for hours): look again.
        now_state = sync.read_state()
        if now_state.paused:
            notes.append("Sending was paused while this ran; the rest was not sent.")
            break
        unshown = _crew_books_in([packet], owner_of) - set(now_state.crew_shown)
        if not due and (not _consented(now_state, token, packet, owner_of) or unshown):
            notes.append(
                "This computer logged in again, or the crew scope was turned on (or another "
                "scope not agreed to), while this ran; the next packet must be shown first "
                "(`battlehoned sync --show`), so nothing more was sent."
            )
            break
        try:
            now_token = sync.read_device()
        except sync.SyncError:
            now_token = None
        if now_token is None or now_token.url != token.url or now_token.secret() != token.secret():
            notes.append("The login changed while this ran; nothing more was sent.")
            break
        if not _still_opted_in(now_state, packet, owner_of):
            notes.append(
                "A character was opted out of a scope while this ran; its packet was not sent."
            )
            continue
        size = len(sync.packet_bytes(packet))
        at = datetime.now(UTC).isoformat(timespec="seconds")
        try:
            got = sync.ingest(site, token, packet)
        except (
            sync.SyncAuthError,
            sync.SyncRejectedError,
            sync.SyncUnavailableError,
            sync.SyncIdentifierError,
        ) as exc:
            outcome: Literal["refused", "failed", "withheld"] = (
                "failed"
                if isinstance(exc, sync.SyncUnavailableError)
                else "withheld"
                if isinstance(exc, sync.SyncIdentifierError)
                else "refused"
            )
            refused = sync.LogEntry(
                at=at,
                host=site.host,
                outcome=outcome,
                packets=1,
                bytes=size,
                scopes=list(packet.scopes),
                detail=str(exc)[:300],
            )

            def note(disk: sync.SyncState, *, entry: sync.LogEntry = refused) -> sync.SyncState:
                return disk.with_log(entry)

            # A state that cannot be written must not hide why the send failed.
            with contextlib.suppress(sync.SyncError):
                sync.update_state(note)
            raise
        results.append(got)
        # Merge into what is on disk now, under the state lock: only what was
        # sent, its log entry and `shown` change, so a pause or an opt-out made
        # meanwhile stays.
        sent = sync.LogEntry(
            at=at,
            host=site.host,
            outcome="sent",
            packets=1,
            matches=got.matches,
            characters=got.characters,
            reports=got.reports,
            crew=got.crew,
            bytes=size,
            scopes=list(packet.scopes),
            recaps=got.recaps,
        )

        def remember(
            disk: sync.SyncState,
            *,
            packet: syncpacket.SyncPacket = packet,
            at: str = at,
            sent: sync.LogEntry = sent,
        ) -> sync.SyncState:
            try:
                kept = sync.read_device()
            except sync.SyncError:
                kept = None
            if kept is None or kept.url != token.url or kept.secret() != token.secret():
                # A login made while this was being sent: the site may now be
                # another account's, so nothing counts as sent to it or shown.
                return disk.with_log(sent)
            merged = disk
            for item in packet.items:
                # A page 1 of the crew list deletes the character's other crew
                # rows on the site: what this computer sent before is sent again.
                if (
                    isinstance(item, syncpacket.CrewItem)
                    and item.kind == "crew list"
                    and item.subject == "1"
                ):
                    merged = merged.without_crew_of(item.character, token.url)
            state = merged.with_sent(packet.items, at, token.url).with_log(sent)
            update: dict[str, object] = {"shown": disk.shown or due}
            if due:
                # Only a book whose items were in a packet shown and sent counts.
                books = set(disk.crew_shown) | _crew_books_in([packet], owner_of)
                update["crew_shown"] = sorted(books)
            return state.model_copy(update=update)

        try:
            sync.update_state(remember)
        except sync.SyncError as exc:
            raise sync.SyncError(
                f"a packet was sent to {sync.site_label(site)} but not recorded here, so the "
                f"next sync sends it again: {exc}"
            ) from None
    return results


def _sync_send(
    *,
    show: bool,
    yes: bool,
    dry_run: bool,
    root: Path | None,
    flavor: str | None,
    json_out: bool,
    matches_only: bool = False,
    skip_unshown_crew: bool = False,
    require_shown: bool = False,
    on_report: Callable[[SyncReport], None] | None = None,
    item_data_failed: dict[str, float] | None = None,
    stopping: Callable[[], bool] = lambda: False,
    report_memory: Literal["off", "record", "skip"] = "off",
) -> None:
    """`battlehoned sync`: build, show when due, ask, send, remember.

    The companion (M26-30) calls it with `on_report`, which takes the report
    instead of printing it, and `matches_only`, which narrows each
    character's scopes to match summaries for this call. `item_data_failed`
    is the companion's memory of item data downloads that failed
    (`_item_data_update`). `stopping` is the companion's too: once it says
    so (Quit, M31-26), the next safe point ends the call, with no report
    unless something was already sent.

    `report_memory` is the companion's alone (M31-29, `reportmemory`): "skip"
    leaves out each report nothing has changed for since the site accepted
    it, "record" builds them all; both remember what was sent. A command the
    player runs has "off"."""
    if flavor is not None:
        # Refused before anything else, paused or logged out too. Rows are
        # kept under the folder's own name, whatever case was typed.
        inst, _ = _discover(root)
        flavor = _select_flavor(inst, flavor).folder
    state = sync.read_state()
    if require_shown and not dry_run and not state.shown and state.consent is None:
        # Checked against the very state this run sends by: a login that
        # landed since the caller looked leaves `shown` False and no consent,
        # and `due` (which a caller that cannot show the packet answers
        # itself) never satisfies this.
        raise sync.SyncNotShownError(
            "you have not yet agreed to what this login sends; run `battlehoned setup` once, or `battlehoned sync --show`"
        )
    site: sync.Site | None = None
    token: sync.DeviceToken | None = None
    notes: list[str] = []
    told: set[str] = set()  # lines already printed, before the question

    def finish(report: SyncReport) -> None:
        if (
            not dry_run
            and not matches_only
            and site is not None
            and token is not None
            and sync.read_state().requests
        ):
            answers, more = _answer_requests(site, token, root, stopping=stopping)
            report = report.model_copy(
                update={"requests": answers, "notes": [*report.notes, *more]}
            )
        if on_report is not None:
            on_report(report)
            return
        if json_out:
            _emit(report)
            return
        if report.packets is not None and not report.sent:
            _packet_lines(report.packets)
        for line in _realm_once([x for x in [*report.skipped, *report.notes] if x not in told]):
            _say_prose(line)

    empty: dict[str, object] = {
        "new": 0,
        "unchanged": 0,
        "packets": None,
        "results": [],
        "skipped": [],
    }
    if state.paused and not dry_run:
        finish(
            SyncReport.model_validate(
                empty
                | {
                    "host": None,
                    "paused": True,
                    "dry_run": False,
                    "sent": False,
                    "notes": [
                        "Sending is paused; nothing was sent. `battlehoned sync resume` starts it again."
                    ],
                }
            )
        )
        return
    if not dry_run:
        site = _site_or_raise()
        token = sync.read_device()
        if token is None:
            raise sync.SyncNotLoggedInError(
                f"this computer is not logged in, so nothing was sent; {sync.NEW_SETUP}"
            )
    else:
        site = sync.load_site()
        try:
            token = sync.read_device()
        except sync.SyncError:
            token = None
    host = site.host if site is not None else None
    # What was sent is kept per login's site: a dry run with no login counts
    # everything as new.
    dest = token.url if token is not None else None
    rows = [r for r in state.characters if r.scopes and (flavor is None or r.flavor == flavor)]
    if require_shown and not dry_run and not state.shown:
        # Without a showing only what setup's yes named goes (the rest waits).
        rows, _waiting = _consent_split(state, token, rows)
        if not rows:
            raise sync.SyncNotShownError(
                "you have not yet agreed to what this login sends; run `battlehoned setup` once, "
                "or `battlehoned sync --show`"
            )
    if matches_only:
        rows = [r.model_copy(update={"scopes": ["matches"]}) for r in rows if "matches" in r.scopes]
    elif skip_unshown_crew:
        books = {(f, a) for f, a in state.crew_shown}
        rows = [
            r.model_copy(
                update={
                    "scopes": [s for s in r.scopes if s != "crew" or (r.flavor, r.account) in books]
                }
            )
            for r in rows
        ]
        rows = [r for r in rows if r.scopes]
    if not rows:
        finish(
            SyncReport.model_validate(
                empty
                | {
                    "host": host,
                    "paused": state.paused,
                    "dry_run": dry_run,
                    "sent": False,
                    "notes": [
                        "No character is opted into sync; nothing was sent. Opt one in with "
                        "`battlehoned sync scopes --character NAME --on matches`."
                    ],
                }
            )
        )
        return
    # Each item is checked against the scopes of the opted-in row it came
    # from: a match by the row's GUID (`_sync_items`), a snapshot by the row.
    items: list[syncpacket.SyncItem] = []
    owners: list[str] = []
    allowed: dict[str, list[syncpacket.Scope]] = {}
    skipped: list[str] = []
    cache: _MatchCache = {}
    if not dry_run and not matches_only:
        _item_data_update(root, rows, item_data_failed, stopping)
    memory: reportmemory.ReportMemory | None = None
    if report_memory != "off" and not dry_run and not matches_only and token is not None:
        login, site_url = token, token.url
        # A download still owed: the reports may lack what it brings.
        owed = any(not key.startswith(_ICONS_FAILED) for key in item_data_failed or ())
        memory = reportmemory.ReportMemory(
            dest=site_url,
            login_sha256=sync.token_digest(login),
            opted_in=[
                (r.flavor, r.account, r.character)
                for r in state.characters
                if "reports" in r.scopes
            ],
            sent=lambda: {k: v.sha256 for k, v in sync.read_state().sent.get(site_url, {}).items()},
            skip=report_memory == "skip" and not owed,
        )
    with syncpacket.cleaning_pass(), _realms_kept(not dry_run):
        each = _sync_each(
            rows, root, cache, remarks=notes, dest=dest, stopping=stopping, memory=memory
        )
        if stopping():
            return  # quitting: not every character was built, so nothing is sent
        for row, (found, why) in zip(rows, each, strict=True):
            skipped += [w for w in why if w not in skipped]
            key = json.dumps([row.flavor, row.account, row.character], ensure_ascii=False)
            allowed[key] = list(row.scopes)
            for item in found:
                if item not in items:
                    items.append(item)
                    owners.append(key)
    fresh = [(i, k) for i, k in zip(items, owners, strict=True) if state.is_new(i, dest)]
    packets = sync.packets_of([i for i, _ in fresh], allowed, owners=[k for _, k in fresh])
    base: dict[str, object] = {
        "host": host,
        "paused": state.paused,
        "dry_run": dry_run,
        "new": len(fresh),
        "unchanged": len(items) - len(fresh),
        "skipped": skipped,
    }
    if not packets:
        if memory is not None:
            memory.remember()
        notes.append("Nothing new to send.")
        finish(
            SyncReport.model_validate(
                base | {"sent": False, "packets": None, "results": [], "notes": notes}
            )
        )
        return
    if dry_run:
        notes.append("Dry run: nothing was sent.")
        finish(
            SyncReport.model_validate(
                base | {"sent": False, "packets": packets, "results": [], "notes": notes}
            )
        )
        return
    assert site is not None and token is not None
    owner_of = {sync.item_key(i): k for i, k in fresh}
    # A crew book that was never in a shown packet makes this send shown too.
    # A send of the companion's (`require_shown`) never shows a packet: what it
    # sends without `shown` is covered by setup's yes (`_consent_split`), and
    # it must not turn that yes into `shown`, which covers everything.
    due = (
        show
        or (not state.shown and not require_shown)
        or bool(_crew_books_in(packets, owner_of) - set(state.crew_shown))
    )
    if due:
        if json_out and not yes:
            raise CliError(
                "this send shows what the packet holds and asks first; run `battlehoned sync --show` "
                "without --json to see it, or add --yes",
                EXIT_USAGE,
            )
        if not json_out:
            _packet_lines(packets)
            # M26-38: what the player should know about a realm in the packet,
            # or one left out, comes before the question, and only once.
            told.update(notes, (line for line in skipped if "name different realms" in line))
            for line in [*skipped, *notes]:
                if line in told:
                    _say_prose(line)
        _confirm(_send_question(site), yes)
    results = _send_packets(site, token, packets, owner_of, due=due, notes=notes, stopping=stopping)
    if stopping() and not results:
        return
    if memory is not None and not stopping():
        memory.remember()
    matches = sum(r.matches for r in results)
    chars = sum(r.characters for r in results)
    reports = sum(r.reports for r in results)
    crew = sum(r.crew for r in results)
    sent_words = f"{matches} matches, {chars} characters"
    if reports or any(p.scopes == ["reports"] for p in packets):
        sent_words += f", {reports} reports"
    if crew or any(p.scopes == ["crew"] for p in packets):
        sent_words += f", {crew} crew book items"
    notes.append(f"Sent to {sync.site_label(site)}: {sent_words}.")
    finish(
        SyncReport.model_validate(
            base
            | {
                "sent": True,
                "packets": packets if due else None,
                "results": results,
                "notes": notes,
            }
        )
    )


# ─── applying the site's plans (M26-16) ──────────────────────────────────────

_PlanOutcome = Literal["applied", "refused", "waiting"]

_PLAN_RUNNING = (
    "the game is running, so no plan was fetched or applied: plans wait on the site until "
    "the game is closed, for up to 24 hours. Close it and run `battlehoned sync apply` again, or "
    "leave `battlehoned companion` running"
)
_PLAN_WAITING = "  Not applied, and left waiting on the site: it can be applied until it expires."
_PLAN_PAUSED = "Paused: plans wait on the site. `battlehoned sync resume` lets them apply."


def _local_time_of(when: datetime) -> str:
    return when.astimezone().strftime("%Y-%m-%d %H:%M %Z").strip()


def _run_plan(
    plan: syncplan.Plan, *, account: str | None, root: Path | None, flavor: str | None
) -> None:
    """Hand the plan to the apply path its kind has: each one shows the whole
    change and writes through `guard`, with a snapshot first and `battlehoned
    undo`. `--yes` is never given: its question is answered by the button
    pressed on the site (`_CONFIRM_AUTO`, set by `_apply_plan`)."""
    body = plan.body
    if isinstance(body, syncplan.ProposalPlan):
        _apply_proposal(
            "sync apply",
            ProposalGiven(syncplan.proposal_toml(body), None),
            account=account,
            character=body.character,
            yes=False,
            expect=None,
            root=root,
            flavor=flavor,
            json_out=False,
            notes_out=False,
        )
    elif isinstance(body, syncplan.AddonsPlan):
        _addons_set(
            body.state, body.addon, body.character, None, account, False, root, flavor, False
        )
    elif isinstance(body, syncplan.ProfilePlan):
        profile_apply(
            body.profile,
            dry_run=False,
            yes=False,
            root=root,
            into_flavor=None,
            map_account=None,
            json_out=False,
        )
    elif plan.kind in (*syncplan.INSTALL_KINDS, *syncplan.CREW_KINDS):
        _run_install_plan(body, account=account, root=root, flavor=flavor)
    else:
        _run_data_plan(body, account=account, root=root, flavor=flavor)


_PLAN_DATA_QUESTION = "Apply this plan?"
_PLAN_GITHUB_QUESTION = "Ask GitHub now?"
_PLAN_GITHUB = (
    "  This asks GitHub for the release from this computer, then shows every file it changes."
)


def _installed_addons(root: Path | None, flavor: str | None, names: list[str]) -> None:
    """Refuse a plan naming an addon folder the game folder does not have
    (compared without case, as `addons pin` and `addons install` compare)."""
    _, _, lay = _open(root, flavor)
    have = {a.name.casefold() for a in lay.addons()}
    for name in names:
        if name.casefold() not in have:
            raise CliError(
                f"no addon folder named {name} under Interface/AddOns/; nothing was asked "
                "or written",
                EXIT_USAGE,
            )


def _ask_before_github() -> None:
    """The yes before GitHub is asked (the site's button, for a plan:
    ADR-0054 counts it as the player's click); a yes is then forgotten, so
    what the command itself asks (or finds nothing to ask) decides the
    outcome."""
    _say(_PLAN_GITHUB)
    _confirm(_PLAN_GITHUB_QUESTION, False)
    answers = _CONFIRM_ANSWERS.get()
    if answers is not None:
        answers.clear()


def _run_install_plan(
    body: syncplan.PlanBody, *, account: str | None, root: Path | None, flavor: str | None
) -> None:
    """A plan that changes the install (M27-18), through its command: each
    shows its whole change and writes through the write gate, with the game
    closed, a snapshot first and `battlehoned undo`. `--yes` is never given, nor
    an option that names a path or skips a check (`--file`, `--repo`,
    `--into-root`, `--force-loader-check`). The addon kinds name only a
    folder the game folder has. The commands are imported here, not at the
    top, so `sync` keeps the command order."""
    if isinstance(body, syncplan.AddonsPinPlan):
        from battlehoned.cli._cmd_addoninstall import addons_pin

        _installed_addons(root, flavor, [body.addon])
        _confirm(_PLAN_DATA_QUESTION, False)
        addons_pin(body.addon, off=not body.pinned, root=root, flavor=flavor, json_out=False)
    elif isinstance(body, syncplan.AddonsUpdatePlan):
        from battlehoned.cli._cmd_addoninstall import addons_update

        _installed_addons(root, flavor, list(body.addons))
        # The plan holds no name twice once A to Z are folded; `addons
        # update` folds every letter, so a folder is named once here.
        named: dict[str, str] = {}
        for name in body.addons:
            named.setdefault(name.casefold(), name)
        _ask_before_github()
        addons_update(
            list(named.values()) or None,
            all_folders=body.all,
            expect=None,
            yes=False,
            root=root,
            flavor=flavor,
            json_out=False,
        )
    elif isinstance(body, syncplan.AddonsInstallPlan):
        from battlehoned.cli._cmd_addoninstall import addons_install

        _installed_addons(root, flavor, [body.addon])
        _ask_before_github()
        addons_install(
            body.addon,
            repo=None,
            tag=body.tag,
            asset=body.asset,
            file=None,
            expect=None,
            yes=False,
            root=root,
            flavor=flavor,
            json_out=False,
        )
    elif isinstance(body, syncplan.SvRemoveOrphansPlan):
        from battlehoned.cli._cmd_sv import sv_remove_orphans

        sv_remove_orphans(
            addon=body.addon,
            expect=None,
            account=account,
            character=body.character,
            yes=False,
            root=root,
            flavor=flavor,
            json_out=False,
        )
    elif isinstance(body, syncplan.CvarSetPlan):
        from battlehoned.cli._cmd_cvar import cvar_set

        cvar_set(
            body.name, body.value, expect=None, yes=False, root=root, flavor=flavor, json_out=False
        )
    elif isinstance(body, syncplan.SnapRestorePlan):
        from battlehoned.cli._cmd_restore import snap_restore

        snap_restore(
            body.snapshot,
            paths=None if body.paths is None else list(body.paths),
            dry_run=False,
            yes=False,
            root=root,
            into_flavor=None,
            into_root=None,
            map_account=None,
            json_out=False,
        )
    elif isinstance(body, syncplan.UndoPlan):
        from battlehoned.cli._cmd_restore import undo

        undo(yes=False, expect=body.expect, json_out=False)
    elif isinstance(body, syncplan.AddonLabPlan):
        from battlehoned.addoninstall import LAB_ADDON
        from battlehoned.cli._cmd_addon import addon_install, addon_remove

        run = addon_install if body.action == "install" else addon_remove
        run(LAB_ADDON, dry_run=False, yes=False, root=root, flavor=flavor, json_out=False)
    elif isinstance(body, _CREW_PLANS):
        # Every crew command writes battlehoned's crew database before its own
        # question (`crew sync` asks none for a book that is not held), so the
        # plan is asked about first.
        _confirm(_PLAN_DATA_QUESTION, False)
        _run_crew_plan(body, account=account, root=root, flavor=flavor)
    elif isinstance(body, syncplan.SvMergePlan):
        from battlehoned.cli._cmd_sv import sv_merge

        sv_merge(
            body.file,
            into=body.character,
            from_=body.source_character or body.source_snapshot,
            base=body.base,
            key=list(body.keys) or None,
            replace=body.replace,
            take=body.take,
            force_loader_check=False,
            expect=None,
            account=account,
            yes=False,
            root=root,
            flavor=flavor,
            json_out=False,
        )


_CREW_PLANS = (
    syncplan.CrewRatePlan,
    syncplan.CrewNotePlan,
    syncplan.CrewForgetPlan,
    syncplan.CrewSendPlan,
    syncplan.CrewSyncPlan,
)


def _run_crew_plan(
    body: syncplan.PlanBody, *, account: str | None, root: Path | None, flavor: str | None
) -> None:
    """A crew plan, through its command, after the plan's own question."""
    if isinstance(body, syncplan.CrewRatePlan | syncplan.CrewNotePlan | syncplan.CrewForgetPlan):
        from battlehoned.cli import _cmd_crew

        if isinstance(body, syncplan.CrewRatePlan):
            _cmd_crew.crew_rate(
                body.player,
                body.rating or "none",
                expect=None,
                account=account,
                yes=False,
                root=root,
                flavor=flavor,
                json_out=False,
            )
        elif isinstance(body, syncplan.CrewNotePlan):
            _cmd_crew.crew_note(
                body.player,
                body.text or "",
                expect=None,
                account=account,
                yes=False,
                root=root,
                flavor=flavor,
                json_out=False,
            )
        else:
            _cmd_crew.crew_forget(
                body.player,
                body.all,
                expect=None,
                account=account,
                yes=False,
                root=root,
                flavor=flavor,
                json_out=False,
            )
    elif isinstance(body, syncplan.CrewSendPlan):
        from battlehoned.cli._cmd_crewsend import crew_send

        crew_send(
            expect=None,
            account=account,
            yes=False,
            root=root,
            flavor=flavor,
            json_out=False,
            notes=False,
        )
    elif isinstance(body, syncplan.CrewSyncPlan):
        from battlehoned.cli import _cmd_crew

        _cmd_crew.crew_sync(
            adopt=False,
            expect=None,
            yes=False,
            account=account,
            root=root,
            flavor=flavor,
            json_out=False,
        )


def _run_data_plan(
    body: syncplan.PlanBody, *, account: str | None, root: Path | None, flavor: str | None
) -> None:
    """A plan that writes only battlehoned's own data folder (M27-10), through its
    command. A command that shows its plan and asks (`char note`, `char
    link`, `log practice-save`, `log practice-goal`) shows it here too; for
    the others, which save without asking when run by hand, `sync apply`
    shows the change first. Every question is answered by the site's button
    (ADR-0054); `--yes` is never given.
    The commands are imported here, not at the top, so `sync` keeps the
    command order (each import registers its commands)."""
    if isinstance(body, syncplan.NotePlan):
        from battlehoned.cli._cmd_charnote import char_note_clear, char_note_set

        if body.text is None:
            char_note_clear(body.character, account=account, root=root, flavor=flavor)
        else:
            char_note_set(body.text, body.character, account=account, root=root, flavor=flavor)
    elif isinstance(body, syncplan.LinkSetPlan | syncplan.LinkForgetPlan):
        from battlehoned.cli._cmd_charlink import char_link_forget, char_link_set

        if isinstance(body, syncplan.LinkSetPlan):
            char_link_set(body.address, body.character, account=account, root=root, flavor=flavor)
        else:
            char_link_forget(
                body.character,
                body.forget.site,
                body.forget.kind,
                account=account,
                root=root,
                flavor=flavor,
            )
    elif isinstance(body, syncplan.PracticeSavePlan):
        from battlehoned import practice
        from battlehoned.cli._cmd_practice import log_practice_save

        log_practice_save(
            body.segment,
            file=body.file,
            gap=practice.DEFAULT_GAP_SECONDS if body.gap is None else body.gap,
            since=body.since,
            until=body.until,
            label=body.label,
            root=root,
            flavor=flavor,
        )
    elif isinstance(body, syncplan.PracticeGoalPlan):
        from battlehoned.cli._cmd_practice import practice_goal_remove, practice_goal_set

        if body.target is None:
            practice_goal_remove(body.metric, spell=body.spell)
        else:
            practice_goal_set(body.metric, body.target, spell=body.spell)
    else:
        _run_asked_plan(body, account=account, root=root, flavor=flavor)


def _run_asked_plan(
    body: syncplan.PlanBody, *, account: str | None, root: Path | None, flavor: str | None
) -> None:
    """The data-folder plans whose command does not ask: the change is shown
    (`summary` already named it), with what it holds, then the plan's own
    question (answered by the site's button) comes before the write."""
    if isinstance(body, syncplan.TalentsSavePlan):
        for node in body.nodes:
            entry = f", entry {node.entry}" if node.entry is not None else ""
            _say(f"  node {node.node}: rank {node.rank}{entry}")
    elif isinstance(body, syncplan.LooksSavePlan):
        for option, choice in body.choices.items():
            _say(f"  option {option}: choice {choice}")
    elif isinstance(body, syncplan.ShareSavePlan):
        digest = hashlib.sha256(body.text.encode("utf-8")).hexdigest()
        _say(f"  It starts {body.text[:40]}, and its SHA-256 is {digest}.")
    _confirm(_PLAN_DATA_QUESTION, False)
    if isinstance(body, syncplan.TalentsSavePlan):
        from battlehoned.cli._cmd_talents import talents_save

        talents_save(
            body.name,
            body.tree,
            rank=[f"{n.node}={n.rank}" for n in body.nodes],
            entry=[f"{n.node}={n.entry}" for n in body.nodes if n.entry is not None],
            replace=body.replace,
            root=root,
            flavor=flavor,
        )
    elif isinstance(body, syncplan.LooksSavePlan):
        from battlehoned.cli._cmd_looks import looks_save

        looks_save(
            body.name,
            str(body.race_id),
            str(body.body_type),
            choice=[f"{option}={choice}" for option, choice in body.choices.items()],
            class_=None if body.class_id is None else str(body.class_id),
            replace=body.replace,
            root=root,
            flavor=flavor,
        )
    elif isinstance(body, syncplan.ProfileSavePlan):
        from battlehoned.cli._cmd_profile import profile_save

        profile_save(body.profile, preset=list(body.presets), root=root, flavor=flavor)
    elif isinstance(body, syncplan.SnapCreatePlan):
        from battlehoned.cli._cmd_snap import snap_create

        snap_create(body.message, screenshots=body.screenshots, root=root, flavor=flavor)
    elif isinstance(body, syncplan.MarketSyncPlan):
        from battlehoned.cli._cmd_market import market_sync

        market_sync(root=root, flavor=flavor, account=account)
    elif isinstance(body, syncplan.ShareSavePlan):
        from battlehoned.cli._cmd_share import share_save

        share_save(body.text)


def _journal(store: snapshot.SnapshotStore) -> tuple[guard.HistoryRecord, ...] | None:
    try:
        return guard.history(store=store.path)
    except guard.GuardError:
        return None


def _plan_yes(question: str) -> None:
    """Said in place of a question a plan's command asks: the button the
    player pressed on the site is the yes (ADR-0054). The tests replace it
    to act while a question would wait; nothing else does."""
    _note("{} yes, as you asked on the site.", question)


def _apply_plan(
    plan: syncplan.Plan,
    store: snapshot.SnapshotStore,
    *,
    account: str | None,
    root: Path | None,
    flavor: str | None,
) -> tuple[_PlanOutcome, str | None]:
    """Apply one plan through its apply path, with no question asked here,
    and say what came of it, with the snapshot the write gate took first
    when it wrote into the install: `applied` when a write it made was
    committed (or it ran through with nothing to write, the files already
    saying what it asks); `waiting` when it expired just before its write
    (the site marks it expired), or the write gate refused it because the
    game is running (or cannot be told), which only the game closing
    changes; `refused` otherwise: it failed for a reason of its own, or its
    write was rolled back."""
    answers: list[bool | None] = []
    failures: list[BaseException] = []
    before = _journal(store)

    def still_open() -> str | None:
        # Checked after the yes, just before the write gate opens.
        if syncplan.expired(plan):
            return _PLAN_EXPIRED_DURING
        return None

    reset = _CONFIRM_ANSWERS.set(answers)
    reset_recheck = _CONFIRM_RECHECK.set(still_open)
    # Looked up at each call, so a test's replacement is the one called.
    reset_auto = _CONFIRM_AUTO.set(lambda question: _plan_yes(question))
    reset_failures = _FAILURES.set(failures)
    failed = False
    try:
        _handled(_run_plan)(plan, account=account, root=root, flavor=flavor)
    except typer.Exit:
        failed = True
    finally:
        _FAILURES.reset(reset_failures)
        _CONFIRM_AUTO.reset(reset_auto)
        _CONFIRM_RECHECK.reset(reset_recheck)
        _CONFIRM_ANSWERS.reset(reset)
    if None in answers:
        return "waiting", None
    game_running = any(isinstance(e, guard.ClientRunningError) for e in failures)
    # Every kind is checked against the journal, the crew kinds too: `crew
    # send`, `crew rate|note|forget` write the lab-addon's SavedVariables
    # through the write gate as well as battlehoned's crew database, so a plan
    # whose write was committed is applied, with its snapshot, even when
    # what came after it (the crew database) failed. A data-folder kind
    # journals nothing, and is decided by whether it failed.
    after = _journal(store)
    if before is not None and after is not None:
        known = {r.id for r in before}
        # A write that rolled back is journaled too (`rolled_back`,
        # `rollback_incomplete`): only a committed record is a plan applied.
        committed = [r for r in after if r.id not in known and r.state == "committed"]
        if committed:
            return "applied", committed[-1].snapshot_id
    if failed:
        # Only the write gate's refusal for the running game waits for it
        # to close; any other failure is the plan's own, and final.
        return ("waiting" if game_running else "refused"), None
    return "applied", None


_PLAN_EXPIRED_DURING = (
    "The plan expired just before it was written, so nothing was written. Queue it again "
    "on the site to apply it."
)
_PLAN_UNKNOWN_CLIENT = (
    "battlehoned could not tell whether the game is running, so no plan was fetched or applied: "
    "plans are applied only when the game is known to be closed"
)


def _plans_blocked(inst: install.Install) -> str | None:
    """Why no plan can run now, or None: the client must be known to be
    closed in every flavor folder of the install, the one a profile was
    saved from included. A plan waits on the site meanwhile."""
    states = [_client_running(inst, f) for f in inst.flavors]
    if any(s is True for s in states):
        return _PLAN_RUNNING
    if any(s is None for s in states):
        return _PLAN_UNKNOWN_CLIENT
    return None


def _refuse_unless_closed(inst: install.Install) -> None:
    why = _plans_blocked(inst)
    if why is not None:
        raise CliError(why, EXIT_REFUSED)


def _tell_site(site: sync.Site, token: sync.DeviceToken, row: sync.PlanDone) -> None:
    """Tell the site what came of a plan, once: kept as told when the site
    took it, or no longer holds it claimed by this computer (it expired, or
    was deleted there); kept untold, and told at the next fetch, when the
    site could not be reached. A refused device token is raised: the site no
    longer takes this computer, so nothing more is applied."""
    if row.step == "applying" or row.marked:
        return
    try:
        sync.mark_plan(site, token, row.id, row.step, snapshot=row.snapshot)
    except sync.SyncAuthError:
        raise
    except sync.SyncRejectedError:
        pass
    except sync.SyncError as exc:
        _note("The site was not told the plan was {}: {}", row.step, str(exc))
        return
    told = row.model_copy(update={"marked": True})
    sync.update_state(lambda s: s.with_plan(told))


def _settle(
    site: sync.Site,
    token: sync.DeviceToken,
    plan_id: str,
    outcome: Literal["applying", "applied", "refused"],
    snap: str | None = None,
) -> None:
    """Keep what came of a plan here (so it never runs again), then tell
    the site."""
    row = sync.PlanDone(
        id=plan_id,
        step=outcome,
        at=datetime.now(UTC).isoformat(timespec="seconds"),
        snapshot=snap,
    )
    sync.update_state(lambda s: s.with_plan(row))
    _tell_site(site, token, row)


def _give_back(site: sync.Site, token: sync.DeviceToken, plan_id: str) -> None:
    """Give a claimed plan back to the site, to wait there for any of the
    player's computers; a site that cannot be reached keeps it claimed by
    this computer until it expires."""
    try:
        sync.release_plan(site, token, plan_id)
    except sync.SyncAuthError:
        raise
    except sync.SyncError as exc:
        _note("The plan was not given back to the site: {}", str(exc))


_PLAN_LOGGED_OUT = (
    "this computer was logged out while plans were applied, so the rest were not applied; "
    "they wait on the site"
)
_PLAN_BUSY = (
    "Another battlehoned on this computer (the companion, or another `battlehoned sync apply`) is "
    "applying plans now; nothing was fetched."
)


def _still_logged_in(token: sync.DeviceToken) -> None:
    """Refuse to go on when this computer's login changed since the plans
    were fetched (`sync logout`, or a new `sync login`)."""
    now = sync.read_device()
    if now is None or (now.url, now.secret()) != (token.url, token.secret()):
        raise sync.SyncNotLoggedInError(_PLAN_LOGGED_OUT)


class _PlanTally:
    """What one fetch of plans came to."""

    def __init__(self) -> None:
        self.busy = False
        self.fetched = 0
        self.applied = 0
        self.refused = 0
        self.waiting = 0


def _take_plans(
    site: sync.Site,
    token: sync.DeviceToken,
    *,
    account: str | None,
    root: Path | None,
    flavor: str | None,
    seen: set[str],
    gate: Callable[[syncplan.Plan], bool] | None = None,
    tally: _PlanTally | None = None,
    stopping: Callable[[], bool] = lambda: False,
) -> _PlanTally:
    """Fetch the pending plans and apply each one, no question asked (the
    button pressed on the site is the yes, ADR-0054); the caller has checked
    the login, Pause and that the game is closed.

    Only one battlehoned process on this computer takes plans at a time
    (`sync.plans_lock`; another finds it `busy`). Each plan is first claimed
    on the site, so only one of the player's computers applies it; a plan
    another computer claimed is skipped. Every applied or refused plan is
    printed and told to the site once, with its snapshot when it wrote into
    the install, and kept here so it never runs again (an outcome the site
    was not told is told at the next fetch). A plan that must wait (the
    write gate refused it because the game is running, or this computer's
    clock or battlehoned version) is given back. One left waiting for the clock or
    version, or past its expiry, is printed once per id in `seen` (the
    companion keeps one set for its whole run). Pause taken while this runs
    holds the rest; a logout, or the site refusing this computer's token,
    stops it. The companion passes a `gate`: a plan for a character the
    player's yes does not cover waits on the site (M30-02). A caller's own
    `tally` still counts what was applied when a later plan raises (M31-11)."""
    tally = _PlanTally() if tally is None else tally
    with sync.plans_lock() as held:
        if not held:
            tally.busy = True
            return tally
        for row in sync.read_state().plans:
            if stopping():
                return tally
            _tell_site(site, token, row)
        if stopping():
            return tally
        entries = sync.pending_plans(site, token)[: syncplan.MAX_PLANS]
        tally.fetched = len(entries)
        store = snapshot.SnapshotStore()
        total = len(entries)
        for number, entry in enumerate(entries, 1):
            if stopping():  # between plans only: one that began is finished
                tally.waiting += total - number + 1
                break
            state = sync.read_state()
            if state.paused:
                tally.waiting += total - number + 1
                _say(_PLAN_PAUSED)
                break
            _still_logged_in(token)
            _take_one(
                site,
                token,
                entry,
                f"Plan {number} of {total}",
                store,
                tally,
                account=account,
                root=root,
                flavor=flavor,
                seen=seen,
                gate=gate,
            )
    return tally


_PLAN_PLACEHOLDER = "this text holds a placeholder the site shows instead of a private detail"


def _holds_placeholder(value: object) -> bool:
    """Whether any text in a plan's body holds one of the placeholders a
    synced report shows in place of a private detail (`<ACCOUNT>`,
    `<EMAIL>`, ...). A change the site built from such a report would write
    the placeholder into the player's files, and plans apply unasked
    (ADR-0054), so such a plan is refused."""
    if isinstance(value, str):
        return any(p in value for p in redact.PLACEHOLDERS)
    if isinstance(value, dict):
        return any(_holds_placeholder(k) or _holds_placeholder(v) for k, v in value.items())
    if isinstance(value, list | tuple):
        return any(_holds_placeholder(v) for v in value)
    return False


def _take_one(
    site: sync.Site,
    token: sync.DeviceToken,
    entry: object,
    name: str,
    store: snapshot.SnapshotStore,
    tally: _PlanTally,
    *,
    account: str | None,
    root: Path | None,
    flavor: str | None,
    seen: set[str],
    gate: Callable[[syncplan.Plan], bool] | None = None,
) -> None:
    """Claim, check, apply and report one listed plan (`_take_plans`)."""
    plan_id = syncplan.plan_id_of(entry)
    if plan_id is None:
        # Not one the site can claim or be told about: refused here alone.
        tally.refused += 1
        _say("")
        _say(
            f"{name}: refused, because its id is not one battlehoned reads. Nothing of it was applied."
        )
        return
    if sync.read_state().plan_done(plan_id) is not None:
        return
    claimed = sync.claim_plan(site, token, plan_id)
    if claimed is None:
        return  # another of the player's computers has it, or it is gone
    try:
        if syncplan.plan_id_of(claimed) != plan_id:
            raise syncplan.PlanError("the site's claimed plan is another plan")
        plan = syncplan.parse_plan(claimed)
        if _holds_placeholder(plan.body.model_dump(mode="json")):
            raise syncplan.PlanError(_PLAN_PLACEHOLDER)
    except syncplan.PlanError as exc:
        if exc.waiting:
            # This computer's clock or battlehoned version: it waits.
            tally.waiting += 1
            _give_back(site, token, plan_id)
            if plan_id not in seen:
                seen.add(plan_id)
                _say("")
                _say(f"{name}: not applied, because {exc}.")
                _say(_PLAN_WAITING)
            return
        tally.refused += 1
        _say("")
        _say(f"{name}: refused, because {exc}. Nothing of it was applied.")
        _settle(site, token, plan_id, "refused")
        return
    if syncplan.expired(plan):
        # By this computer's clock; the site marks it expired itself. Given
        # back, so it is counted as waiting there, not as refused here: the
        # companion would otherwise report it refused at every pass.
        tally.waiting += 1
        _give_back(site, token, plan.id)
        if plan.id not in seen:
            seen.add(plan.id)
            _say("")
            _say(
                f"{name}: refused, because it expired at {_local_time_of(plan.expires_at)}. "
                "Nothing of it was applied; queue it again on the site to apply it."
            )
        return
    if gate is not None and not gate(plan):
        # The player's yes does not cover this character: it waits on the site.
        tally.waiting += 1
        _give_back(site, token, plan.id)
        if plan.id not in seen:
            seen.add(plan.id)
            _say("")
            _say(
                f"{name}: not applied. It is for a character your yes in `battlehoned setup` does "
                "not cover; run `battlehoned setup` or `battlehoned sync --show`, or `battlehoned sync apply`."
            )
        return
    _say("")
    _say(
        f"{name}, queued on {sync.site_label(site)} at {_local_time_of(plan.created_at)}: "
        f"{syncplan.summary(plan)}."
    )
    # Kept before it runs, so no later fetch runs it again, after a crash too.
    _settle(site, token, plan.id, "applying")
    outcome, snap = _apply_plan(plan, store, account=account, root=root, flavor=flavor)
    if outcome == "waiting":
        sync.update_state(lambda s: s.without_plan(plan.id))
        _give_back(site, token, plan.id)
        tally.waiting += 1
        _say(_PLAN_WAITING)
        return
    if outcome == "applied":
        tally.applied += 1
        if snap is not None:
            _say(f"  Applied. A snapshot ({snap}) was taken first: `battlehoned undo` reverses it.")
        else:
            _say("  Applied.")
    else:
        tally.refused += 1
        _say("  Refused: nothing of it was applied. The site is told; queue it again to retry.")
    _settle(site, token, plan.id, outcome, snap)


@sync_app.command("apply", short_help="Apply the plans queued on the site now.")
@_handled
def sync_apply(
    account: AccountOpt = None,
    root: RootOpt = None,
    flavor: FlavorOpt = None,
) -> None:
    """Fetch the plans you queued on the site with Apply on my PC and apply
    them now, without asking: the button you pressed on the site is your
    yes. `battlehoned companion` does the same by itself as soon as it can. It
    asks the site with outgoing requests only; nothing on this computer
    listens for the site.

    Each plan shows its whole change, as the local command for it does
    (`binds coach --apply` for key bindings and macros, `addons
    enable|disable`, `profile apply`), and writes through the write gate:
    the game must be known to be closed in every game folder of the install
    (otherwise nothing is fetched, and the plans wait on the site), a
    snapshot is taken first, and `battlehoned undo` reverses it. A plan past its
    24 hours, or one battlehoned cannot read, is refused. The site is told each
    plan was applied, with its snapshot, or refused; a refused plan is not
    tried again, and no plan is applied twice: each is claimed first, so
    one another of your computers took is left to it, and only one battlehoned
    on this computer takes plans at a time. While sending is paused
    (`battlehoned sync pause`) plans wait on the site.

    Other plans change only battlehoned's own data folder, never the game
    folder: a character's note or saved address, a practice session or
    goal, a saved talent plan or look, a saved profile, a snapshot, your
    price history from Auctionator, a saved share string. Each runs the
    command that does it here (`char note`, `char link`, `log
    practice-save`, `log practice-goal`, `talents save`, `looks save`,
    `profile save`, `snap create`, `market sync`, `share save`); these have
    no snapshot and no undo.

    The rest change the game folder through the command that does it here,
    the same way: `addons pin`, `addons update`, `addons install` (of an
    addon folder you have; GitHub is asked from this computer),
    `sv remove-orphans`, `cvar set`, `snap restore` (paths inside the game
    folder only), `undo`, `addon install|remove lab`, `sv merge`, and the
    crew book's `crew rate`, `crew note`, `crew forget` and `crew send`
    (`crew sync` changes only battlehoned's own crew database).

    --account and --flavor choose where key binding, macro and addon plans
    are applied; a profile plan goes back to the game folder and accounts it
    was saved from, as `profile apply` does without --into-flavor."""
    site = _site_or_raise()
    token = sync.read_device()
    if token is None:
        raise sync.SyncNotLoggedInError(
            f"this computer is not logged in, so no plan was fetched; {sync.NEW_SETUP}"
        )
    if sync.read_state().paused:
        _say(_PLAN_PAUSED)
        return
    inst, _ = _discover(root)
    if _given_flavor(flavor) is not None:
        # A folder the install does not have is refused before any fetch.
        _select_flavor(inst, flavor)
    _refuse_unless_closed(inst)
    tally = _take_plans(site, token, account=account, root=root, flavor=flavor, seen=set())
    if tally.busy:
        _say(_PLAN_BUSY)
        return
    if not tally.fetched:
        _say(f"No plans are waiting on {sync.site_label(site)}.")
        return
    _say("")
    _say(f"Plans: {tally.applied} applied, {tally.refused} refused, {tally.waiting} left waiting.")


# ─── one-step setup (M26-43) ─────────────────────────────────────────────────

# What `sync setup` opts a character into. `binds_macros` (the counts alone)
# is left out, but `reports` itself carries key bindings and macro text, and
# the PvP history report carries opponent names from the crew database (no
# rating or note): the consent words in `sync_setup` say so. The crew scope is
# never set here: it is an explicit, separate opt-in.
_SETUP_SCOPES: tuple[syncpacket.Scope, ...] = ("matches", "gear_talents", "reports")

_SETUP_CONSENT = (
    "This is what would be sent for these characters:",
    "Match summaries: your figures, the result, who killed you and your record against each "
    "opponent and class.",
    "Gear and talents.",
    "Reports about your characters and your game folder. They include your key bindings, the "
    "full text of your macros, your addon list with its crash and error logs, your PvP history "
    "with opponents' names (also from your crew records), advice about your character, practice "
    "results, market prices, settings, profiles, backups, a health check, and which battlehoned "
    "tools your Claude Code used.",
    "Your deaths in your newest combat log: the time and length of each fight, what you cast "
    "and tried with the game's reasons, the debuffs on you, and what killed you (a creature's "
    "name, or only that it was a player).",
    "It is private to your account. Account names and folder paths are removed. Your crew "
    "ratings and notes are not sent.",
)

_ACCOUNT_OF_LOGIN = "the account this computer is logged in to"
"""Whose account setup names when no setup line was used in this run (M30-24)."""


class _SetupCharacter:
    """One character folder `sync setup` found: its place, what its
    lab-addon record says about it, or None when it has no record yet."""

    def __init__(
        self,
        flavor: str,
        account: str,
        key: str,
        name: str,
        level: int | None,
        class_name: str | None,
        has_record: bool,
    ) -> None:
        self.flavor = flavor
        self.account = account
        self.key = key
        self.name = name
        self.level = level
        self.class_name = class_name
        self.has_record = has_record

    def describe(self, *, later: bool = False) -> str:
        if not self.has_record:
            if later:
                return f"{self.name}: not played with the Battlehoned addon yet, so it is sent after you do"
            return f"{self.name}: no record yet (log in on it, then log out once)"
        bits = []
        if self.level is not None:
            bits.append(f"level {self.level}")
        if self.class_name:
            bits.append(self.class_name.replace("_", " ").title())
        return f"{self.name}" + (f": {', '.join(bits)}" if bits else "")


def _setup_characters(
    root: Path | None, flavor: str | None, account: str | None
) -> list[_SetupCharacter]:
    """Every character folder of the install (of the flavor and account
    named, else all), with its lab-addon record's name, level and class.
    Discovery only: nothing is hard-coded about a flavor (L6)."""
    inst, _ = _discover(root)
    flavors = [_select_flavor(inst, flavor)] if flavor is not None else list(inst.flavors)
    found: list[_SetupCharacter] = []
    for chosen in flavors:
        lay = layout.Layout.for_flavor(chosen, inst.root)
        second = layout.has_second_names(lay)
        accounts = lay.wtf_walk().accounts
        if account is not None:
            accounts = tuple(a for a in accounts if a.folder.casefold() == account.casefold())
        for acct in accounts:
            files = [
                f
                for f in lay.saved_variables()
                if f.account == acct.folder and _is_lab_file(f) and f.scope == "character"
            ]
            for realm in acct.realms:
                for char in realm.characters:
                    key = f"{char.realm_folder}/{char.folder}"
                    mine = [
                        f
                        for f in files
                        if (f.realm_folder, f.character_folder) == (char.realm_folder, char.folder)
                    ]
                    name, level, class_name, has_record = char.folder, None, None, False
                    if mine:
                        try:
                            target = _chosen_lab_file(mine)
                            record = _listed(labaddon.read_char, lay, target.path)
                        except (BattlehonedError, OSError):
                            pass
                        else:
                            has_record = True
                            name = _identity_name(record, second) or char.folder
                            level = dressing.level_of(record)
                            class_name = labaddon.identity_of(record).class_file
                    found.append(
                        _SetupCharacter(
                            chosen.folder, acct.folder, key, name, level, class_name, has_record
                        )
                    )
    return found


def _setup_line_site(line: sync.SetupLine) -> sync.Site:
    """The site a setup line names, saved nowhere. Refused when an environment
    variable would send later syncs somewhere else."""
    env_url = os.environ.get(sync.ENV_URL, "").strip()
    env_key = os.environ.get(sync.ENV_KEY, "").strip()
    if (env_url and sync.check_url(env_url) != line.url) or (env_key and env_key != line.key):
        raise CliError(
            f"{sync.ENV_URL} or {sync.ENV_KEY} is set on this computer and differs from the "
            "setup line, so nothing was sent; unset them and run the line again",
            EXIT_USAGE,
        )
    # A kept site battlehoned cannot read stops here, before the code is used.
    sync.read_site_file()
    return sync.Site(url=line.url, key=line.key, url_from="config", key_from="config")


def _setup_ask_site(site: sync.Site, web: str | None) -> None:
    """A pasted line can name any site, so it is named and agreed to before
    anything goes to it, the login code included (ADR-0050, 2026-12-15)."""
    official = _is_official_site(site, web)
    name = (
        (urllib.parse.urlsplit(sync.OFFICIAL_WEB).hostname or site.host) if official else site.host
    )
    if official:
        _say(f"This line connects this computer to {name}.")
        _say(f"Where the site keeps its data: {site.host}")
    else:
        _say(f"This line connects this computer to: {site.host} (where that site keeps its data)")
        if web is not None:
            _say(f'"Open the site" will open: {web}')
    kept = sync.read_site_file().url
    if kept is not None and kept != site.url:
        old = kept.removeprefix("https://")
        _say_prose(
            f"It replaces {old}, the site this computer uses now. The characters you already "
            f"opted in would be offered to {site.host}."
        )
    if official:
        _say_prose(
            "Use only a line you made yourself, on your own My account page. A line from someone "
            "else would connect this computer to their account."
        )
        _say_prose(
            "This is the official site. A connected site receives what you choose to send, and "
            "changes queued on it are applied to your game on this computer without asking again."
        )
    else:
        _say_prose(
            f"{site.host} is not the official site. Say yes only if you copied the line from a site "
            "you trust yourself: a connected site receives what you choose to send, and changes "
            "queued on it are applied to your game on this computer without asking again."
        )
    question = _connect_question(site, web)
    if not _setup_ask(question, default=official):
        _say("Nothing was saved and nothing was sent.")
        _say_prose(
            "To start again, run the setup command from My account on the site again, or run "
            "`battlehoned sync setup` and paste its line when it asks. The line works until you "
            "say yes to it, or for a day."
        )
        raise typer.Exit(1)


def _connect_question(site: sync.Site, web: str | None) -> str:
    """The question about connecting. The setup page quotes it
    (`lab/core/tests/test_setup_page_words.py`)."""
    if _is_official_site(site, web):
        host = urllib.parse.urlsplit(sync.OFFICIAL_WEB).hostname or site.host
        return f"Connect this computer to {host}?"
    return f"Connect to {site.host}?"


def _send_question(site: sync.Site) -> str:
    """The question that really sends, after the short list."""
    return f"Send this to {sync.site_label(site)}?"


def _allow_question(site: sync.Site) -> str:
    """The question for characters not played yet: what may go once they are."""
    return f"Allow battlehoned to send these to {sync.site_label(site)} once you have played?"


def _is_official_site(site: sync.Site, web: str | None) -> bool:
    """Whether a pasted line is for our own site: the official database, and
    no web address but the official one (or the one it had before its domain).
    Only then is yes the answer Enter gives; a line for any other address is
    what a stranger would hand over, so there Enter is no."""
    if site.host != sync.OFFICIAL_HOST:
        return False
    if web is None:
        return True
    host = (urllib.parse.urlsplit(web).hostname or "").lower()
    return host in {urllib.parse.urlsplit(sync.OFFICIAL_WEB).hostname, *sync.OLD_WEB_HOSTS}


def _setup_ask(question: str, *, default: bool) -> bool:
    """A yes or no at the terminal, saying what Enter does; no answer (end of
    input) is a no."""
    try:
        return typer.confirm(
            _enter_words(question, default), default=default, show_default=False, err=True
        )
    except typer.Abort:
        _note("")
        return False


def _setup_size_words(size: int) -> str:
    if size < 1024:
        return f"{size} bytes"
    if size < 1024 * 1024:
        return f"{size / 1024:.0f} KB"
    return f"{size / (1024 * 1024):.1f} MB"


def _packet_summary(packets: list[syncpacket.SyncPacket]) -> list[str]:
    """A short readable list of what the packets hold, one line per
    character: its gear and talents, its match summaries and its reports,
    with counts and sizes. `_packet_readable` lists more; `battlehoned sync --dry-run --json`
    prints the whole packets word for word."""
    per: dict[str, dict[str, int]] = {}
    names: dict[str, str] = {}
    for packet in packets:
        for item in packet.items:
            key = sync.character_key(item.character)
            names.setdefault(key, item.character.name)
            row = per.setdefault(
                key, {"gear": 0, "talents": 0, "binds": 0, "matches": 0, "reports": 0, "bytes": 0}
            )
            row["bytes"] += len(json.dumps(item.model_dump(mode="json"), ensure_ascii=False))
            if isinstance(item, syncpacket.MatchSummary):
                row["matches"] += 1
            elif isinstance(item, syncpacket.ReportItem):
                row["reports"] += 1
            elif isinstance(item, syncpacket.CrewItem):
                continue  # `sync setup`, the one caller, never builds one
            else:
                row["gear"] += len(item.gear or [])
                row["talents"] += 1 if item.talents else 0
                row["binds"] += 1 if item.binds is not None else 0
    lines = []
    for key, row in per.items():
        parts = []
        if row["gear"]:
            parts.append(f"gear ({_plural(row['gear'], 'item')})")
        if row["talents"]:
            parts.append("talents")
        if row["binds"]:
            parts.append("key bindings and macro counts")
        if row["matches"]:
            parts.append(
                f"{row['matches']} match {'summary' if row['matches'] == 1 else 'summaries'}"
            )
        if row["reports"]:
            parts.append(_plural(row["reports"], "report"))
        lines.append(f"{names[key]}: {', '.join(parts)} ({_setup_size_words(row['bytes'])})")
    return lines


_READABLE_MATCHES = 15


def _packet_readable(packets: list[syncpacket.SyncPacket]) -> list[str]:
    """What the packets hold, in short readable lines (`battlehoned setup` shows
    this instead of the raw JSON, which `battlehoned sync --dry-run --json` still
    prints): per character its level and class, its gear, talents and key
    binding counts, each match on a line (the first few), and the reports by
    name. The crew book is never part of a setup packet."""
    gear: dict[str, list[str]] = {}
    snapshots: dict[str, str] = {}
    matches: dict[str, list[str]] = {}
    reports: dict[str, list[str]] = {}
    crew: dict[str, dict[str, int]] = {}
    for packet in packets:
        for item in packet.items:
            who = item.character.name
            if isinstance(item, syncpacket.CrewItem):
                book = crew.setdefault(who, {"players": 0, "noted": 0, "matches": 0})
                if item.kind == "crew list":
                    people = item.body.get("players") or []
                    if item.subject == "1":
                        book["players"] = int(item.body.get("total") or 0)
                    book["noted"] += sum(1 for p in people if p.get("note") or p.get("rating"))
                elif item.kind == "crew matches":
                    book["matches"] = int(item.body.get("total") or 0)
            elif isinstance(item, syncpacket.MatchSummary):
                when = item.started_at.strftime("%Y-%m-%d %H:%M")
                matches.setdefault(who, []).append(
                    f"{item.map_name}, {item.result}, {when} ({item.status})"
                )
            elif isinstance(item, syncpacket.ReportItem):
                reports.setdefault(who, []).append(item.kind)
            else:
                bits = []
                if item.level is not None:
                    bits.append(f"level {item.level}")
                if item.class_name:
                    bits.append(item.class_name.replace("_", " ").title())
                snapshots[who] = ", ".join(bits)
                gear[who] = [
                    f"{g.slot} {g.item_id}" + (f" (enchant {g.enchant_id})" if g.enchant_id else "")
                    for g in (item.gear or [])
                ]
                if item.talents:
                    gear[who].append("talents: one saved talent string")
                if item.binds is not None:
                    gear[who].append(
                        f"{item.binds.binds} key bindings, "
                        f"{item.binds.account_macros + item.binds.character_macros} macros (counts only)"
                    )
    lines: list[str] = []
    for who in sorted({*snapshots, *matches, *reports, *crew}):
        lines.append(f"{who}{': ' + snapshots[who] if snapshots.get(who) else ''}")
        if gear.get(who):
            lines.append("  gear and talents: " + "; ".join(gear[who]))
        shown = matches.get(who, [])
        for one in shown[:_READABLE_MATCHES]:
            lines.append(f"  match: {one}")
        if len(shown) > _READABLE_MATCHES:
            lines.append(f"  and {len(shown) - _READABLE_MATCHES} more matches")
        if reports.get(who):
            kinds = sorted({_kind_words(k) for k in reports[who]})
            lines.append(f"  {_plural(len(kinds), 'report')}: " + ", ".join(kinds))
        if who in crew:
            book = crew[who]
            lines.append(
                f"  crew book: {_plural(book['players'], 'player')} "
                f"({book['noted']} with a note or a rating), {book['matches']} "
                f"{'match' if book['matches'] == 1 else 'matches'}. "
                "It holds other players' names and stays private to your account."
            )
    return lines


_REALM_NOTE = re.compile(r"^(.+?): its (?:snapshot|reports|crew book) (?:was|were) not sent")


def _realm_once(lines: Sequence[str]) -> list[str]:
    """The notes with every "the character's realm is not known" line replaced
    by one sentence for all the characters, with what to do (M30-02)."""
    kept: list[str] = []
    names: list[str] = []
    seen = False
    for line in lines:
        if "realm is not known" not in line:
            kept.append(line)
            continue
        seen = True
        match = _REALM_NOTE.match(line)
        if match and match.group(1) not in names:
            names.append(match.group(1))
    if seen:
        who = ", ".join(names) if names else "a character"
        kept.append(
            f"The realm is not known yet for {who}, so what they hold was not sent. "
            "Fight anything for a minute with the Battlehoned addon on, log out, then run this again."
        )
    return kept


@sync_app.command("setup", short_help="Set up syncing in one go, with plain questions.")
@_handled
def sync_setup(
    code: Annotated[
        str | None,
        typer.Argument(
            metavar="[LINE]",
            help="The setup line the site shows (wls1....). Without it, it is asked for, "
            "hidden, so it stays out of your shell history.",
        ),
    ] = None,
    account: AccountOpt = None,
    root: RootOpt = None,
    flavor: FlavorOpt = None,
) -> None:
    """Log this computer in, choose the characters to sync and send the
    first batch, asking in plain words at each step. With the setup line from
    My account on the site, it first names the site and asks: nothing is sent
    to it or saved until you say yes, and then its address and publishable key
    are kept. Unless this computer is already logged in to the site (a line
    given on the command line is always used), it asks for the line, hidden:
    paste it there. It lists your characters, asks once whether to send their
    gear, talents, reports and match summaries to the account this computer is
    logged in to (the one that made the setup line, when you give one), then
    shows a short summary of what would be sent (a longer list is one answer
    away, and `battlehoned sync --dry-run --json` prints everything that would
    be sent) and asks again before anything leaves this computer. The crew book is never part of
    it. Run it again later to add new characters. Nothing is written into
    your game folder.
    """
    _sync_setup_run(code, account, root, flavor)


@dataclass(frozen=True)
class SetupResult:
    """What a `_sync_setup_run` left to say: whether sending is paused, the
    characters with no lab-addon record yet, the ones whose realm is not known
    yet, and whether anything was sent."""

    paused: bool
    waiting: int
    no_realm: int
    sent: bool
    declined: bool = False
    """The player said no at the last question, so nothing was sent."""
    none_found: bool = False
    """No character folder was found at all, so nobody was asked anything."""


class _SendDeclinedError(Exception):
    """The player said no to "Send this?" in a run that goes on (`battlehoned setup`)."""


def _waiting_count(waiting: Sequence[_SetupCharacter]) -> int:
    """The characters with no record yet that are opted into sync now: one the
    player said no to is not waiting for anything."""
    state = sync.read_state()
    return sum(state.scopes_for(c.flavor, c.account, c.key) is not None for c in waiting)


def _sync_setup_run(
    code: str | None,
    account: str | None,
    root: Path | None,
    flavor: str | None,
    *,
    include_waiting: bool = False,
    go_on_if_declined: bool = False,
) -> SetupResult:
    """`sync setup`'s steps; `battlehoned setup` runs them too. With
    `include_waiting`, a character with no lab-addon record yet is opted in
    as well (its data goes after it is next played); `sync setup` leaves it
    for a later run."""
    # The line holds the code: neither is ever printed or put in a message.
    setup_line = (
        sync.parse_setup_line(code) if code is not None and sync.is_setup_line(code) else None
    )
    if flavor is not None:
        # Rows are kept under the folder's own name, whatever case was typed.
        inst, _ = _discover(root)
        flavor = _select_flavor(inst, flavor).folder
    try:
        token = sync.read_device()
    except sync.SyncError:
        token = None
    found_site = sync.load_site() if setup_line is None else None
    # A line or code given is always used (a revoked device, another account).
    # The kept token is replaced only once the site accepts it.
    logged_in = (
        code is None
        and token is not None
        and found_site is not None
        and token.url == found_site.url
    )
    if code is None and not logged_in:
        try:
            code = typer.prompt(
                "Paste the setup line from My account on the site (nothing you type shows)",
                hide_input=True,
                err=True,
            )
        except typer.Abort:
            raise CliError(
                "nothing was given, so nothing was set up; copy the setup command from "
                "My account on the site",
                EXIT_USAGE,
            ) from None
        if sync.is_setup_line(code):
            setup_line = sync.parse_setup_line(code)
    if setup_line is not None:
        site = _setup_line_site(setup_line)
        _setup_ask_site(site, setup_line.web)
        code = setup_line.code
    elif found_site is None:
        raise sync.SyncNotConfiguredError(
            "no site is set, so nothing was sent; copy the whole setup command from My account "
            "on the site and run it"
        )
    else:
        site = found_site
    if logged_in:
        _say(f"This computer is already logged in to {sync.site_label(site)}.")
    else:
        assert code is not None
        sync.check_code(code)
        # A refused code stays a refusal: the kept token may be another
        # account's on the same project, so nothing goes on with it.
        try:
            had_requests = sync.read_state().requests
        except sync.SyncError:
            had_requests = False
        replaces_login = token is not None and token.url == site.url
        _log_in(site, code)
        if setup_line is not None:
            sync.save_site(setup_line.url, setup_line.key, setup_line.web)
        token = sync.read_device()
        _say(f"Logged in to {sync.site_label(site)}.")
        if replaces_login:
            _say_prose(
                "This computer's earlier connection may still be listed on the site. To remove "
                "it, open Sync and setup there and press Remove next to it under Your computers."
            )
        if had_requests:
            _say_prose(
                "A new login switches the site's read requests off. `battlehoned sync requests on` "
                "turns them on again."
            )
    assert token is not None
    # Whose account: a line used in this run is what the player has at hand;
    # without one there is no "this setup line" to point at (M30-24).
    whose = "the account that made this setup line" if setup_line is not None else _ACCOUNT_OF_LOGIN
    found = _setup_characters(root, flavor, account)
    state = sync.read_state()
    known = {(r.flavor, r.account, r.character) for r in state.characters}
    # A character that already has a row (even with no scope) was decided
    # before: setup offers only the new ones.
    listed = False  # whether what each kind of data holds was printed in this run
    fresh = [
        c
        for c in found
        if (c.has_record or include_waiting) and (c.flavor, c.account, c.key) not in known
    ]
    waiting = [c for c in found if not c.has_record]
    for c in waiting if not include_waiting else []:
        _say(c.describe())
    if not fresh:
        _say(
            "No new character to add."
            if found
            else "No character was found yet. That is normal right after the Battlehoned addon was "
            "installed: it records a character only when you play it. Next, start the game, log in on "
            "a character, play for a few minutes, log out, then run this again."
        )
    else:
        _say("Characters found:")
        for c in fresh:
            _say(f"  {c.describe(later=include_waiting)}")
        for line in _SETUP_CONSENT:
            _say_prose(line)
        listed = True
        if _setup_ask(
            f"Send these characters' gear, talents, reports and match summaries to {whose}?",
            default=True,
        ):
            stamp = datetime.now(UTC).isoformat(timespec="seconds")
            added = 0

            # The answer may have taken a while: a pause, an opt-out or a new
            # login made meanwhile is kept, not overwritten.
            def opt_fresh(state: sync.SyncState) -> sync.SyncState:
                nonlocal added
                for c in fresh:
                    if state.scopes_for(c.flavor, c.account, c.key) is not None:
                        continue
                    added += 1
                    state = state.with_scopes(
                        sync.CharacterScopes(
                            flavor=c.flavor,
                            account=c.account,
                            character=c.key,
                            scopes=[s for s in sync.SCOPES if s in _SETUP_SCOPES],
                            set_at=stamp,
                        )
                    )
                return state

            sync.update_state(opt_fresh)
            _say(f"Done: {added} character{'s' if added != 1 else ''} opted in.")
        else:
            _say("Nothing was changed for those characters. Run this again to choose.")
    crew_on = [
        r
        for r in sync.read_state().characters
        if "crew" in r.scopes and (flavor is None or r.flavor == flavor)
    ]
    for r in crew_on:
        _say_prose(
            f"{r.character.split('/', 1)[-1]}: its crew book is switched on from before. Setup "
            "never sends it: it waits for its own yes. Run `battlehoned sync --show` to see it and "
            f"send it, or `battlehoned sync scopes --character {r.character} --off crew` to turn it "
            "off."
        )
    if sync.read_state().paused:
        _say("Sending is paused; nothing was sent. `battlehoned sync resume` starts it again.")
        return SetupResult(
            paused=True,
            waiting=_waiting_count(waiting),
            no_realm=0,
            sent=False,
            none_found=not found,
        )
    try:
        no_realm, sent = _setup_first_send(
            site,
            token,
            root,
            flavor,
            setup_flow=include_waiting,
            listed=listed,
            whose=whose,
            go_on_if_declined=go_on_if_declined,
        )
    except _SendDeclinedError:
        return SetupResult(
            paused=False, waiting=_waiting_count(waiting), no_realm=0, sent=False, declined=True
        )
    return SetupResult(
        paused=False,
        waiting=_waiting_count(waiting),
        no_realm=no_realm,
        sent=sent,
        none_found=not found,
    )


def _setup_tables_wanted() -> tuple[str, ...]:
    """The game tables a report a sync builds needs and the report itself
    never downloads: `char twink`'s (the only report run with `--cached-only`),
    the ones `battlehoned char upgrades` itself downloads, its race table
    included (the side a character is on, M30-22)."""
    from battlehoned import twink

    return (*twink.TABLES, twink.RACE_TABLE)


def _setup_tables_more() -> tuple[str, ...]:
    """The tables the talent tree and the names of classes, specializations
    and professions are read from (M31-19): what `talents char --fetch` and
    `names fetch` download, less those already wanted for the items."""
    from battlehoned import gamedata, talents

    wanted = _setup_tables_wanted()
    more = (*talents.TABLES, talents.NAME_TABLE, *gamedata.NAME_TABLES)
    return tuple(dict.fromkeys(t for t in more if t not in wanted))


def _setup_missing(root: Path | None, flavor: str | None) -> dict[str, list[str]]:
    """The tables not cached yet, by game version, from the cache alone (no
    request): `char twink` and the like leave a panel empty without them."""
    from battlehoned import gamedata

    try:
        inst, _ = _discover(root)
    except (BattlehonedError, OSError):
        return {}
    chosen = [_select_flavor(inst, flavor)] if flavor is not None else list(inst.flavors)
    out: dict[str, list[str]] = {}
    for f in chosen:
        if f.version is None or f.version in out:
            continue
        try:
            missing = gamedata.missing_tables(
                (*_setup_tables_wanted(), *_setup_tables_more()), f.version
            )
        except (ValueError, OSError):
            continue
        if missing:
            out[f.version] = missing
    return out


@contextlib.contextmanager
def _still_downloading(missing: dict[str, list[str]]) -> Generator[None, None, None]:
    """A line every `_PROGRESS_EVERY_S` while the tables of `missing` are
    being downloaded, so a slow download does not look stuck."""
    from battlehoned import gamedata

    over = threading.Event()

    def beat() -> None:
        while not over.wait(_PROGRESS_EVERY_S):
            left = sum(len(gamedata.missing_tables(n, v)) for v, n in missing.items())
            total = sum(map(len, missing.values()))
            _note("Still downloading the game data: {} of {} tables done...", total - left, total)

    thread = threading.Thread(target=beat, daemon=True)
    thread.start()
    try:
        yield
    finally:
        over.set()
        thread.join()


def _setup_download(
    missing: dict[str, list[str]],
    *,
    optional: bool = False,
    until: float | None = None,
    stopped: list[str] | None = None,
    stopping: Callable[[], bool] | None = None,
) -> list[str]:
    """Download the missing tables with the game-data client's one fetch path
    (wago.tools, each table once, never replacing one); why any failed. With
    `optional` (the icon tables) each gets one attempt, with no backoff, as
    `char upgrades` gives them. Nothing goes on past `until` (monotonic). Why
    the source cannot be had (no connection, too slow) is added to `stopped`,
    and no table is tried after that. Once `stopping` says so (the companion
    is quitting), no further table is asked for and no backoff is waited out."""
    from battlehoned.cli._cmd_char import _ICON_CONNECT_S, _ICON_DEADLINE_S
    from battlehoned.cli._cmd_doctor import _open_gamedata
    from battlehoned.cli._cmd_names import _fetch_tables

    stopped = [] if stopped is None else stopped
    unpublished: dict[str, str] = {}
    failed: list[str] = []
    with (
        _open_gamedata() as data,
        data.single_attempt(connect=_ICON_CONNECT_S, deadline=_ICON_DEADLINE_S)
        if optional
        else contextlib.nullcontext(),
        data.finish_by(until) if until is not None else contextlib.nullcontext(),
        data.stop_when(stopping) if stopping is not None else contextlib.nullcontext(),
        _still_downloading(missing),
    ):
        for version, names in missing.items():
            rows, _ = _fetch_tables(data, tuple(names), version, stopped, unpublished)
            failed += [
                f"{t.table} ({t.detail or t.status})"
                for t in rows
                if t.status not in ("cached", "fetched")
            ]
    return failed


def _item_data_behind(
    root: Path | None, rows: Sequence[sync.CharacterScopes]
) -> dict[str, tuple[list[str], list[str], list[str]]]:
    """What to fetch by itself, by version: the wanted item tables, the talent
    and name tables, and the item icon tables (`char upgrades`' own list)
    missing for the installed version of a game folder a character with reports
    is in, once the player has downloaded the item tables for any version (their
    choice). A player who never did gets nothing here. No request."""
    from battlehoned import gamedata, pictures, twink

    if not gamedata.cached_any(twink.TABLES):
        return {}
    wanted = _setup_tables_wanted()
    out: dict[str, tuple[list[str], list[str], list[str]]] = {}
    for folder in sorted({r.flavor for r in rows if "reports" in r.scopes}):
        try:
            inst, _ = _discover(root)
            version = _select_flavor(inst, folder).version
            if version is None:
                continue
            tables = gamedata.missing_tables(wanted, version)
            more = gamedata.missing_tables(_setup_tables_more(), version)
            icons = gamedata.missing_tables(
                [t for t in pictures.ITEM_ICON_TABLES if t not in wanted], version
            )
        except (BattlehonedError, OSError, ValueError):
            continue  # a game folder that is gone, or a version that cannot be told
        if tables or more or icons:
            out[version] = (tables, more, icons)
    return out


# The companion's memory of an icon table that could not be had: it is not asked
# for again within the wait, and is never a reason to try by itself.
_ICONS_FAILED = "icons:"
# And of talent and name tables that could not be had: tried again as the item
# tables are (M31-19).
_MORE_FAILED = "more:"
# And when a later try last found the game running: not a failure.
_GAME_SEEN = "game:"
# And that a download was skipped for a running game (M30-28): not a failure
# either. It is tried once the game is closed.
_OWED = "owed:"


def _game_closed(root: Path | None) -> bool:
    """Whether the game is known not to run, in any game folder."""
    try:
        inst, _ = _discover(root)
        return all(_client_running(inst, f) is False for f in inst.flavors)
    except (BattlehonedError, OSError):
        return False


def _item_data_update(
    root: Path | None,
    rows: Sequence[sync.CharacterScopes],
    failed: dict[str, float] | None,
    stopping: Callable[[], bool] = lambda: False,
) -> bool:
    """Fetch what a game update or a new battlehoned left missing
    (`_item_data_behind`), with setup's download. `failed` is the companion's:
    it then waits for the game to close, remembering that it is owed
    (`_item_data_retry` tries it then), and does not ask again within
    `_ITEM_DATA_WAIT_S` of a failure. None is `battlehoned sync` run by hand,
    which fetches at once, the game open or not. Nothing while sending is
    paused. Whether item tables arrived. Never raises: a download must not
    stop a sync."""

    def waiting(key: str) -> bool:
        return (
            failed is not None
            and key in failed
            and time.monotonic() - failed[key] < _ITEM_DATA_WAIT_S
        )

    try:
        if sync.read_state().paused:
            return False
        due = {
            version: (
                [] if waiting(version) else tables,
                [] if waiting(version) or waiting(_MORE_FAILED + version) else more,
                [] if waiting(version) or waiting(_ICONS_FAILED + version) else icons,
            )
            for version, (tables, more, icons) in _item_data_behind(root, rows).items()
        }
        due = {version: parts for version, parts in due.items() if any(parts)}
        if not due:
            return False
        if failed is not None:
            if not _game_closed(root):
                if _OWED not in failed:  # said once for as long as it waits
                    _note(
                        "The missing game data is downloaded once every version of the game is "
                        "closed."
                    )
                failed[_OWED] = failed[_GAME_SEEN] = time.monotonic()
                return False
            failed.pop(_OWED, None)
    except Exception:  # not worth a failed sync; the report says what is missing
        return False
    done = False
    until = None if failed is None else time.monotonic() + _ITEM_DATA_BUDGET_S
    stopped: list[str] = []  # no connection, or too slow: nothing more this pass
    for version, (tables, more, icons) in due.items():
        if stopping():
            break
        if stopped:
            if failed is not None:
                if tables or not more:
                    failed[version] = time.monotonic()
                if more:
                    failed[_MORE_FAILED + version] = time.monotonic()
                if icons:
                    failed[_ICONS_FAILED + version] = time.monotonic()
            continue
        try:
            if sync.read_state().paused:  # paused while an earlier one was fetched
                break
        except sync.SyncError:
            break
        _note(
            "Downloading the game data for game version {} from wago.tools (it can take a few "
            "minutes)...",
            version,
        )
        # The item tables first, the pictures' last: neither is held back by
        # what comes after it.
        items_failed = False
        for names, key in (
            (tables, version),
            (more, _MORE_FAILED + version),
            (icons, _ICONS_FAILED + version),
        ):
            optional = key.startswith(_ICONS_FAILED)
            if not names or (optional and items_failed):
                continue
            if stopped:  # the source went while the talent tables were fetched
                if failed is not None:
                    failed[key] = time.monotonic()
                continue
            if stopping():
                return done
            if key.startswith(_MORE_FAILED):
                _tell_talent_data()
            try:
                why = _setup_download(
                    {version: names},
                    optional=optional,
                    until=until,
                    stopped=stopped,
                    stopping=stopping,
                )
            except Exception as exc:  # the other reports must still go
                why = [type(exc).__name__]
            if stopping():
                return done  # cut short on purpose: not a failure to report
            if failed is not None:
                failed.pop(key, None)
                if why:
                    failed[key] = time.monotonic()
            # Talent and name tables that arrived beside one that failed make
            # the reports due too; the failure still waits its hour.
            if key.startswith(_MORE_FAILED) and _any_arrived(names, version):
                done = True
            if not why:
                done = done or not optional
            elif optional:
                _note("Some item pictures could not be downloaded ({}).", why[0])
            elif key == version:
                _note(
                    "The item data could not be downloaded ({}). The gear upgrades wait for it; "
                    "everything else goes on.",
                    why[0],
                )
                items_failed = True
                if stopped:
                    break  # the source is down: the rest can wait
            else:
                _note(
                    "The talent data and names could not be downloaded ({}). The talent tree and "
                    "profession names on the site wait for them; everything else goes on.",
                    why[0],
                )
    return done


def _any_arrived(names: Sequence[str], version: str) -> bool:
    """Whether any of the tables `names`, missing before this try, is cached now."""
    from battlehoned import gamedata

    try:
        return len(gamedata.missing_tables(names, version)) < len(names)
    except (ValueError, OSError):
        return False


def _tell_talent_data() -> None:
    """Say once, ever, that talent data and names are downloaded too: a player
    who agreed to the item data before M31-19 was not asked about them."""
    from battlehoned import gamedata

    try:
        if gamedata.talent_data_told():
            return
        _note("Also downloading talent data and names, so the site can show them")
        gamedata.note_talent_data_told()
    except (gamedata.GameDataError, OSError):
        return  # said again next time rather than a failed sync


def _item_data_retry(
    root: Path | None,
    flavor: str | None,
    failed: dict[str, float],
    stopping: Callable[[], bool] = lambda: False,
) -> bool:
    """The companion's later try of an item table download that failed, once
    its wait is over, or that was skipped for a running game (M30-28);
    whether it worked, so the reports are due again."""
    now = time.monotonic()
    if _GAME_SEEN in failed and now - failed[_GAME_SEEN] < _ITEM_DATA_LOOK_S:
        return False
    tables = [key for key in failed if ":" not in key or key.startswith(_MORE_FAILED)]
    if _OWED not in failed and not any(now - failed[key] >= _ITEM_DATA_WAIT_S for key in tables):
        return False
    state = sync.read_state()
    if state.paused:
        return False
    rows = [r for r in state.characters if flavor is None or r.flavor == flavor]
    behind = _item_data_behind(root, rows)
    for key in tables:
        version = key.removeprefix(_MORE_FAILED)
        if version not in behind or not behind[version][0 if key == version else 1]:
            del failed[key]  # fetched by hand meanwhile, or no longer wanted
    if not behind:
        failed.pop(_OWED, None)
    if _OWED not in failed and not any(key in failed for key in tables):
        return False
    if not _game_closed(root):
        failed[_GAME_SEEN] = now  # nothing is said while it waits
        return False
    failed.pop(_GAME_SEEN, None)
    failed.pop(_OWED, None)  # tried once; a failure has its own wait
    return _item_data_update(root, rows, failed, stopping)


def _setup_game_tables(root: Path | None, flavor: str | None) -> None:
    """Before the first send, offer to download the game tables the reports
    and the site's pages need. Declining sends without the reports that need them; a yes is what
    lets a later game update fetch them again (`_item_data_update`). A player
    who has downloaded the item tables before is not asked: the sync brings
    them, and is said so, when it sends reports of a version that lacks them."""
    from battlehoned import gamedata, twink

    missing = _setup_missing(root, flavor)
    if not missing:
        return
    if gamedata.cached_any(twink.TABLES):
        folders = {
            r.flavor for r in _setup_rows(sync.read_state(), flavor) if "reports" in r.scopes
        }
        if any(_setup_missing(root, folder) for folder in sorted(folders)):
            _say("")
            _say_prose(
                "The game's data for this game version comes with the next `battlehoned sync` "
                "(the companion gets it while the game is closed); `battlehoned sync pause` holds "
                "it."
            )
        return
    _say("")
    _say_prose(
        "To show your talents, professions and the gear upgrades you still miss on the site, "
        "battlehoned needs the game's data: items, talents, and the names of classes and "
        "professions. It is downloaded from wago.tools (which is sent the game version, nothing "
        "about you), and again after a game update; it takes about 18 MB of disk space for each "
        "game version, in battlehoned's data folder (it can take a few minutes)."
    )
    if not _setup_ask("Download it now?", default=True):
        _say_prose(
            "Skipped. Talent trees, profession names and the gear upgrades you still miss stay "
            "empty on the site. `battlehoned char upgrades --character NAME` downloads the item "
            "data later; then run `battlehoned sync`, which downloads the rest."
        )
        return
    with contextlib.suppress(gamedata.GameDataError, OSError):
        gamedata.note_talent_data_told()  # the question named them
    failed = _setup_download(missing)
    if failed:
        _say_prose(
            "Some of it could not be downloaded: "
            + ", ".join(failed)
            + ". It goes on without it; `battlehoned char upgrades --character NAME` downloads the "
            "item data later, and `battlehoned sync` the rest."
        )
    else:
        _say("Downloaded.")


def _setup_rows(state: sync.SyncState, flavor: str | None) -> list[sync.CharacterScopes]:
    """The opted-in characters (of the flavor named, else all), with only the
    scopes setup's question names (`_SETUP_SCOPES`): never the crew book, which
    `battlehoned sync` shows in full before it first goes, and never another scope
    set earlier, such as key bindings and macros."""
    rows = [
        r.model_copy(update={"scopes": [s for s in r.scopes if s in _SETUP_SCOPES]})
        for r in state.characters
        if flavor is None or r.flavor == flavor
    ]
    return [r for r in rows if r.scopes]


def _example_packet_lines() -> list[str]:
    """A packet of one made-up character, built through the real models so it
    has the real shape and cannot drift from it."""
    me = syncpacket.CharacterRef(name="Yourcharacter", realm="Yourrealm", region="us")
    snapshot = syncpacket.CharacterSnapshot(
        character=me,
        taken_at=datetime(2026, 1, 1, tzinfo=UTC),
        level=20,
        class_name="WARLOCK",
        gear=[
            syncpacket.GearItem(slot="head", item_id=12345),
            syncpacket.GearItem(slot="neck", item_id=12346, enchant_id=1),
        ],
        talents="ExampleTalentString",
    )
    packet = syncpacket.SyncPacket(
        client_version="0.0.0", scopes=["gear_talents"], items=[snapshot]
    )
    return json.dumps(packet.model_dump(mode="json", exclude_none=True), indent=2).splitlines()


def _record_consent(token: sync.DeviceToken, rows: list[sync.CharacterScopes]) -> bool:
    """Keep setup's yes, for the characters and scopes the question named
    (never `shown`, which is `battlehoned sync`'s), only if the kept device token is
    still the one this run started with (a login made while the question
    waited is not agreed to). Whether it was kept."""
    entries = [
        sync.ConsentRow(
            flavor=r.flavor,
            account=r.account,
            character=r.character,
            scopes=[s for s in r.scopes if s in _SETUP_SCOPES],
        )
        for r in rows
    ]
    at = datetime.now(UTC).isoformat(timespec="seconds")
    kept: list[bool] = []

    def put(state: sync.SyncState) -> sync.SyncState:
        try:
            now = sync.read_device()
        except sync.SyncError:
            now = None
        if now is None or (now.url, now.secret()) != (token.url, token.secret()):
            return state
        kept.append(True)
        return state.with_consent(token, entries, at)

    sync.update_state(put)
    return bool(kept)


def _setup_consent_for_later(
    site: sync.Site,
    token: sync.DeviceToken,
    rows: list[sync.CharacterScopes],
    *,
    listed: bool,
    whose: str = _ACCOUNT_OF_LOGIN,
) -> bool:
    """`battlehoned setup` with nothing to send yet (no character has been played
    with the lab-addon, or no realm is known): say what will go, for whom, to
    which site, and ask once (default No). A yes covers the characters and
    scopes named, `battlehoned setup` only, never the crew book (the owner's decision
    of 2026-12-21, ADR-0050's amendment of that date), and is kept apart from
    `shown`, tied to this login; a no changes nothing. `listed`: what each
    kind of data holds was already printed in this run."""
    names = sorted({r.character.split("/", 1)[-1] for r in rows})
    scopes = {s for r in rows for s in r.scopes}
    parts = []
    if "matches" in scopes:
        parts.append("match summaries")
    if "gear_talents" in scopes:
        parts.append("gear and talents")
    if "reports" in scopes:
        parts.append("reports about the character and the game folder")
    _say("")
    if not listed:
        for line in _SETUP_CONSENT:
            _say_prose(line)
        _say("")
    _say_prose(
        f"Nothing is ready to send yet: {_plural(len(names), 'character')} still to play "
        f"({', '.join(names)}). That is normal right after the Battlehoned addon was installed: a "
        "character has nothing to send until you have played it with the addon on. Next, play it "
        "for a few minutes, fight something, and log out. Then battlehoned can send "
        f"{', '.join(parts)} for them to {whose}."
    )
    _say_prose(
        "Match summaries go by themselves while the companion runs. Gear, talents and reports "
        "go by themselves too, once you have logged out and closed the game."
    )
    if _setup_ask("Look at an example of what would be sent first?", default=False):
        _say("An example with made-up values, one character's gear and talents:")
        for line in _example_packet_lines():
            _say(line)
        _say_prose("Match summaries and reports are sent in the same way, each in its own message.")
    if not _setup_ask(_allow_question(site), default=False):
        _say_prose("Nothing was changed. Run battlehoned setup again after you have played.")
        return False
    if not _record_consent(token, rows):
        _say_prose(
            "This computer was logged in again while you were asked, so that yes does not "
            "count for the new login. Run battlehoned setup again."
        )
        return False
    return True


def _setup_first_send(
    site: sync.Site,
    token: sync.DeviceToken,
    root: Path | None,
    flavor: str | None,
    *,
    setup_flow: bool = False,
    listed: bool = False,
    whose: str = _ACCOUNT_OF_LOGIN,
    go_on_if_declined: bool = False,
) -> tuple[int, bool]:
    """Build what is new for every opted-in character, summarise it, offer
    the short list, ask, send (the steps of `_sync_send`, built on the same
    public functions). Nothing is built twice. Returns how many characters
    were left out for want of a realm, and whether anything was sent."""
    # Nothing to send means no download to ask about.
    if not _setup_rows(sync.read_state(), flavor):
        _say("No character is opted into sync, so nothing was sent.")
        return 0, False
    _setup_game_tables(root, flavor)
    # Read after the question above, so what changed while it waited counts.
    state = sync.read_state()
    if state.paused:
        _say("Sending is paused; nothing was sent. `battlehoned sync resume` starts it again.")
        return 0, False
    rows = _setup_rows(state, flavor)
    if not rows:
        _say("No character is opted into sync, so nothing was sent.")
        return 0, False
    _note("Reading your characters; this can take a few minutes.")
    items: list[syncpacket.SyncItem] = []
    owners: list[str] = []
    allowed: dict[str, list[syncpacket.Scope]] = {}
    skipped: list[str] = []
    remarks: list[str] = []
    cache: _MatchCache = {}
    for row, (found, why) in zip(
        rows, _sync_each(rows, root, cache, remarks=remarks, dest=token.url), strict=True
    ):
        skipped += [w for w in why if w not in skipped]
        key = json.dumps([row.flavor, row.account, row.character], ensure_ascii=False)
        allowed[key] = list(row.scopes)
        for item in found:
            if item not in items:
                items.append(item)
                owners.append(key)
    fresh = [(i, k) for i, k in zip(items, owners, strict=True) if state.is_new(i, token.url)]
    packets = sync.packets_of([i for i, _ in fresh], allowed, owners=[k for _, k in fresh])
    # M26-38: a borrowed realm is said here, before either question.
    for line in _realm_once([*skipped, *remarks]):
        # `battlehoned setup` opts in characters that have no record yet: its "not
        # read" line is internal, and the closing words say what to do.
        if setup_flow and "not read (" in line:
            continue
        _say_prose(line)
    # Characters, not lines: one character may have two notes.
    no_realm = len(
        {
            line.split(":", 1)[0]
            for line in skipped
            if "realm is not known" in line
            and ("snapshot was not sent" in line or "reports were not sent" in line)
        }
    )
    if not packets:
        if setup_flow and not state.shown:
            # Nothing to summarise yet, so the consent is asked about what
            # will go once the characters have been played.
            return no_realm, _setup_consent_for_later(site, token, rows, listed=listed, whose=whose)
        if not setup_flow:
            _say("Nothing new to send.")
        return no_realm, False
    _say("")
    _say("Ready to send to " + sync.site_label(site) + ":")
    for line in _packet_summary(packets):
        _say(f"  {line}")
    # The short list is always shown, so one question is enough (owner,
    # 2026-12-22): a yes to it, which follows the summary and the list, marks the
    # first send shown (ADR-0050 amendments of 2026-12-15 and 2026-12-22).
    _say("The short list of everything:")
    for line in _packet_readable(packets):
        _say(line)
    _say_prose(
        "Everything that would be sent, word for word, is what `battlehoned sync --dry-run --json` "
        "prints."
    )
    if go_on_if_declined:
        if not _setup_ask(_send_question(site), default=False):
            raise _SendDeclinedError
    else:
        _confirm(_send_question(site), False, enter_hint=True)
    # The yes covers these characters and scopes for this login (kept apart
    # from `shown`, which the 2026-12-15 amendment's summary yes also sets).
    _record_consent(token, rows)
    notes: list[str] = []
    owner_of = {sync.item_key(i): k for i, k in fresh}
    results = _send_packets(site, token, packets, owner_of, due=not state.shown, notes=notes)
    for line in notes:
        _say_prose(line)
    _say(
        f"Sent to {sync.site_label(site)}: {sum(r.matches for r in results)} matches, "
        f"{sum(r.characters for r in results)} characters, "
        f"{sum(r.reports for r in results)} reports."
    )
    where = sync.web_address(site) or "the site"
    _say(
        f"Open {where} and look under My account to see it. `battlehoned sync log` lists what was sent."
    )
    return no_realm, True
