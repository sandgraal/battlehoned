"""`wowlab companion` (M26-30, ADR-0050 decisions 2, 6 and 9, ADR-0054): the
background companion's headless loop.

It watches the combat logs of the characters opted into sync and runs
`wowlab sync`'s own send for match summaries when they change: a provisional
pass while a match is being logged and a final one once the log has been quiet
(`wowlab_core.companion` holds the timing). The scopes, the sync log, the
redaction, the site-only token and Pause (`wowlab sync pause`) are the
CLI's, unchanged. It makes outgoing requests only, to the site, and never
opens a socket to listen.

It also applies the plans queued on the site as soon as it can (ADR-0054),
through `wowlab sync apply`'s own path (`_take_plans`): no question is
asked, so it runs the same with no terminal (a login item). Every install
change goes through the write gate, with the game closed, a snapshot first
and `wowlab undo`; while the game runs, or the companion is paused, plans
wait on the site, and they still expire there after 24 hours.

`wowlab companion login on|off|show` (M26-41, ADR-0053) is the opt-in entry
that starts `wowlab companion --tray` at login (`wowlab_core.loginitem`).
Nothing adds it but `login on`. A run that cannot start, or stops by itself,
keeps the reason for `login show`.

The first send still lists what the packet holds and asks, in `wowlab sync`:
the companion refuses to start sending until that has happened once.
`--tray` puts the loop's four controls in a tray or menu-bar icon
(`wowlab_core.tray`, ADR-0053; the optional extra `wowlab[tray]`); without
it this is a console program.
`wowlab companion` with no command after it (the group's own callback) runs
the loop.
"""

from __future__ import annotations

import os
import webbrowser
from pathlib import Path
from typing import Annotated

import typer

from wowlab_core import companion, companionlock, loginitem, sync, syncplan, tray
from wowlab_core.cli._cmd_log import _logs_dir
from wowlab_core.cli._cmd_sync import _plans_blocked, _sync_send, _take_plans
from wowlab_core.cli._common import (
    AccountOpt,
    CliError,
    FlavorOpt,
    RootOpt,
    _client_running,
    _discover,
    _given_flavor,
    _handled,
    _is_lab_file,
    _note,
    _open,
    _select_flavor,
    companion_app,
    companion_login_app,
)
from wowlab_core.errors import WowlabError


def _visit(url: str) -> None:
    webbrowser.open_new_tab(url)


def _folders(root: Path | None, flavor: str | None) -> list[Path]:
    out: list[Path] = []
    for row in sync.read_state().characters:
        if not row.scopes or "matches" not in row.scopes:
            continue
        if flavor is not None and row.flavor != flavor:
            continue
        try:
            _, _, lay = _open(root, row.flavor)
            folder = _logs_dir(lay)
        except (WowlabError, OSError):
            continue
        if folder is not None and folder not in out:
            out.append(folder)
    return out


_UPDATED = "wowlab was updated. Start the companion again."
_NOT_SHOWN = (
    "Stopped: you have not yet agreed to what this login sends, so wowlab shows it to you "
    "first. Run `wowlab setup` once (or `wowlab sync --show`), then start the companion again."
)
_UNREACHABLE = (
    "The site could not be reached ({}). wowlab tries again by itself. If it keeps saying this, "
    "check this computer's internet connection; if the address could not be found, the site's "
    "address may be wrong: copy a new setup command from My matches on the site and run it."
)


def _watch(root: Path | None, flavor: str | None) -> companion.Fingerprint:
    """What a pass reads, as one fingerprint: the combat logs, whether the
    client runs (recap finalizes a match when it closes), and the lab-addon's
    SavedVariables of each watched character (the scoreboard and the level
    are saved at logout or `/reload`, with no combat-log change)."""
    extra: list[tuple[str, int, int]] = []
    seen: set[str] = set()
    for row in sync.read_state().characters:
        if "matches" not in row.scopes or (flavor is not None and row.flavor != flavor):
            continue
        try:
            inst, chosen, lay = _open(root, row.flavor)
        except (WowlabError, OSError):
            continue
        if row.flavor not in seen:
            seen.add(row.flavor)
            running = _client_running(inst, chosen)
            extra.append((f"client:{row.flavor}", {True: 1, False: 0, None: 2}[running], 0))
        try:
            for f in lay.saved_variables():
                if f.account == row.account and _is_lab_file(f):
                    extra.append((str(f.path), f.size, f.mtime_ns))
        except (WowlabError, OSError):
            continue
    return tuple(sorted({*companion.fingerprint(_folders(root, flavor)), *extra}))


def _agreed() -> bool:
    """Whether this login has been agreed to for anything: the first packet was
    shown by `wowlab sync`, or setup's yes covers something (`SyncState.any_consent`)."""
    try:
        token = sync.read_device()
    except sync.SyncError:
        token = None
    return sync.read_state().any_consent(token)


def _one_pass(root: Path | None, flavor: str | None) -> companion.PassResult:
    reports: list[object] = []
    # The login may have been renewed while this runs: `sync login` makes the
    # next send show its packet, and only `wowlab sync` shows it.
    try:
        if not _agreed():
            return companion.PassResult(message=_NOT_SHOWN, stop=True)
    except sync.SyncStateUnreadableError:
        return companion.PassResult(message=_UPDATED, stop=True)
    try:
        _sync_send(
            show=False,
            yes=True,
            dry_run=False,
            root=root,
            flavor=flavor,
            json_out=True,
            matches_only=True,
            require_shown=True,
            on_report=reports.append,
        )
    except sync.SyncNotShownError:
        return companion.PassResult(message=_NOT_SHOWN, stop=True)
    except (sync.SyncNotLoggedInError, sync.SyncAuthError) as exc:
        return companion.PassResult(message="Stopped: {}", values=(exc,), stop=True)
    except sync.SyncStateUnreadableError:
        return companion.PassResult(message=_UPDATED, stop=True)
    except sync.SyncUnavailableError as exc:
        return companion.PassResult(message=_UNREACHABLE, values=(exc,), retry=True)
    except (sync.SyncError, WowlabError, OSError) as exc:
        return companion.PassResult(message="Nothing was sent: {}", values=(exc,), retry=True)
    report = reports[-1] if reports else None
    if bool(getattr(report, "sent", False)):
        matches = sum(r.matches for r in getattr(report, "results", []))
        return companion.PassResult(
            sent=True, message="Sent {} match summaries.", values=(matches,)
        )
    return companion.PassResult()


def _plan_gate(plan: syncplan.Plan) -> bool:
    """Whether the player's yes covers the character a plan is for. A plan for
    none is covered by the login's yes. A login whose first packet was shown
    (`shown`, every v0.7.0 player) covers every character, as it always did; one
    that only has setup's yes covers the characters that yes named
    (`SyncState.may_send`)."""
    character = getattr(plan.body, "character", None)
    if character is None:
        return True
    try:
        token = sync.read_device()
    except sync.SyncError:
        return False
    state = sync.read_state()
    if state.shown:
        return True
    consent = state.consent
    return consent is not None and any(
        state.may_send(token, r.flavor, r.account, r.character, scope)
        for r in consent.rows
        if r.character == character
        for scope in r.scopes
    )


def _plans_pass(
    root: Path | None, flavor: str | None, seen: set[str], account: str | None = None
) -> companion.PassResult:
    """Fetch the site's plans and apply each one, as `wowlab sync apply`
    does, unless sending is paused or the game is not known to be closed
    (they wait on the site). `seen` is the run's own: a plan left waiting is
    printed once."""
    if sync.read_state().paused:
        return companion.PassResult()
    site = sync.load_site()
    token = sync.read_device()
    if site is None or token is None:
        # Signed out: the loop stops, agreed to or not.
        return companion.PassResult(
            message=f"Stopped: this computer is not logged in; {sync.NEW_SETUP}.",
            stop=True,
        )
    if not _agreed():
        return companion.PassResult()  # nothing happens before this login is agreed to
    try:
        inst, _ = _discover(root)
        if _given_flavor(flavor) is not None:
            _select_flavor(inst, flavor)
        if _plans_blocked(inst) is not None:
            return companion.PassResult()
        tally = _take_plans(
            site, token, account=account, root=root, flavor=flavor, seen=seen, gate=_plan_gate
        )
    except (sync.SyncNotLoggedInError, sync.SyncAuthError) as exc:
        return companion.PassResult(message="Stopped: {}", values=(exc,), stop=True)
    except sync.SyncUnavailableError as exc:
        return companion.PassResult(message=_UNREACHABLE, values=(exc,), retry=True)
    except (sync.SyncError, WowlabError, OSError) as exc:
        return companion.PassResult(message="No plan was applied: {}", values=(exc,), retry=True)
    if tally.applied or tally.refused:
        return companion.PassResult(
            message="Plans from the site: {} applied, {} refused.",
            values=(tally.applied, tally.refused),
        )
    return companion.PassResult()


@companion_app.callback()
def companion_main(
    ctx: typer.Context,
    account: AccountOpt = None,
    root: RootOpt = None,
    flavor: FlavorOpt = None,
    tray_icon: Annotated[
        bool,
        typer.Option(
            "--tray",
            help="Show a tray or menu-bar icon with Pause or Resume, Sync now, Open the site "
            "and Quit (macOS and Windows; needs the optional extra wowlab[tray]).",
        ),
    ] = False,
) -> None:
    """Watch the combat logs of the characters opted into match sync and send
    each match: a provisional summary soon after its log changes, the final
    one when the log has been quiet. Same scopes, log and pause as `wowlab
    sync`; outgoing requests to the site only, no listening port. Stop it
    with Control-C. The first packet must have been shown once by `wowlab
    sync`.

    It also applies the plans you queue on the site (Apply on my PC) as
    soon as the game is closed, without asking: the button you pressed
    there is your yes. Each one runs as `wowlab sync apply` runs it, through
    the write gate with a snapshot first, so `wowlab undo` reverses it; it
    is printed, and the site is told it was applied or refused. While the
    game runs, or sending is paused, plans wait on the site, for up to 24
    hours. --account and --flavor choose where plans apply, as for `wowlab
    sync apply`; --flavor also limits the logs watched to one game folder.

    It does not start at login unless you run `wowlab companion login on`.
    With a command after it, run that command."""
    if ctx.invoked_subcommand is not None:
        return
    _handled(_companion_serve)(account=account, root=root, flavor=flavor, tray_icon=tray_icon)


def _companion_serve(
    account: str | None, root: Path | None, flavor: str | None, tray_icon: bool
) -> None:
    """Run the loop; keep why it stopped when it did not stop on request, as
    a run started at login has no terminal to say it in."""
    try:
        with companionlock.hold():
            try:
                _companion_loop(account, root, flavor, tray_icon)
            except sync.SyncStateUnreadableError:
                # A state this wowlab cannot read (written by a newer one): stop with a
                # plain line, not a traceback every pass.
                loginitem.note_stop(_UPDATED)
                _note(_UPDATED)
            except Exception as exc:
                loginitem.note_stop(str(exc))
                raise
    except companionlock.AlreadyRunningError:
        # Not a failure (M30-09): the first one goes on, this one has nothing to do.
        _note("The companion is already running.")


def _noted(result: companion.PassResult) -> companion.PassResult:
    if result.stop and result.message:
        loginitem.note_stop(result.message.format(*result.values))
    return result


def _companion_loop(
    account: str | None, root: Path | None, flavor: str | None, tray_icon: bool
) -> None:
    libraries = tray.load() if tray_icon else None
    if not _agreed():
        raise CliError(
            "this login has not been agreed to yet: run `wowlab setup` once (or `wowlab sync "
            "--show`), then start the companion"
        )
    site = sync.load_site()
    if site is None:
        raise sync.SyncNotConfiguredError("no site is set; see `wowlab sync config`")

    if flavor is not None:
        # Rows are kept under the folder's own name, whatever case was typed.
        inst, _ = _discover(root)
        flavor = _select_flavor(inst, flavor).folder

    def set_paused(paused: bool) -> None:
        sync.update_state(lambda s: s.model_copy(update={"paused": paused}))

    web = sync.web_address(site)
    seen: set[str] = set()
    loop = companion.Companion(
        watched=lambda: _watch(root, flavor),
        sync_pass=lambda: _noted(_one_pass(root, flavor)),
        plans_pass=lambda: _noted(_plans_pass(root, flavor, seen, account)),
        paused=lambda: sync.read_state().paused,
        set_paused=set_paused,
        say=_note,
        open_site=None if web is None else lambda: _visit(web),
    )
    if web is None and libraries is not None:
        _note(
            "The site's web address is not known on this computer, so the icon has no Open the "
            "site. A new setup command from My matches gives it."
        )
    _note(
        "Watching the combat logs and the plans you queue; syncing with {}. Control-C stops it.",
        sync.site_label(site),
    )
    loginitem.clear_stop()
    if libraries is None:
        loop.run()
    else:
        tray.run(loop, libraries)


def _login_on_checked() -> list[str]:
    """What `companion login on` does, and what `wowlab setup` does at its
    last step: the checks the run at login will need, then the entry."""
    tray.load()
    if sync.load_site() is None or sync.read_device() is None:
        raise CliError("this computer is not logged in; run `wowlab sync login` first")
    if not _agreed():
        raise CliError("this login has not been agreed to yet: run `wowlab setup` once first")
    return loginitem.turn_on()


@companion_login_app.command("on", short_help="Start the companion, with its icon, at login.")
@_handled
def companion_login_on() -> None:
    """Start `wowlab companion --tray` each time you log in to this computer:
    on macOS one property list in ~/Library/LaunchAgents, on Windows one
    value under your account's Run registry key. It starts at your next
    login, not now, and needs what that run needs today: the optional extra
    wowlab[tray], a site login and the first packet shown once by `wowlab
    sync`. It takes no --root: the run looks for the game in the folder
    `wowlab setup` kept, else the usual places. On Windows a console window stays open beside the icon, and
    closing it stops the companion. `wowlab companion login off` removes
    the entry."""
    command = _login_on_checked()
    _note("Start at login is on. At your next login this runs: {}", " ".join(command))
    if os.environ.get("WOWLAB_WOW_ROOT"):
        _note(
            "WOWLAB_WOW_ROOT is set in this terminal; a program started at login may not see "
            "it, and then only the folder `wowlab setup` kept and the usual install locations are "
            "searched."
        )


@companion_login_app.command("off", short_help="Do not start the companion at login.")
@_handled
def companion_login_off() -> None:
    """Remove the start-at-login entry. A companion already running keeps
    running until you quit it."""
    if loginitem.turn_off():
        _note("Start at login is off.")
    else:
        _note("Start at login was already off.")


@companion_login_app.command("show", short_help="Whether the companion starts at login.")
@_handled
def companion_login_show() -> None:
    """Say whether start at login is on and what it runs, and why the
    companion last stopped by itself, if it did: a run started at login has
    no terminal to say it in."""
    command = loginitem.current()
    if command is None:
        _note("Start at login: off.")
    else:
        _note("Start at login: on. It runs: {}", command)
    reason = loginitem.last_stop()
    if reason is not None:
        _note("The companion last stopped by itself, {}", reason)
