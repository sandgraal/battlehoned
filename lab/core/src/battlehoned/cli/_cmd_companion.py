"""`battlehoned companion` (M26-30, ADR-0050 decisions 2, 6 and 9, ADR-0054): the
background companion's headless loop.

It watches the combat logs of the characters opted into sync and runs
`battlehoned sync`'s own send for match summaries when they change: a provisional
pass while a match is being logged and a final one once the log has been quiet
(`battlehoned.companion` holds the timing). The scopes, the sync log, the
redaction, the site-only token and Pause (`battlehoned sync pause`) are the
CLI's, unchanged. It makes outgoing requests only and never opens a socket
to listen: to the site, and, after a game update, to wago.tools for the item
data, talent data and names of a player who has downloaded the item data
before (M30-23, M31-19, through `battlehoned
sync`'s own `_item_data_update`; never while the game runs).

It also applies the plans queued on the site as soon as it can (ADR-0054),
through `battlehoned sync apply`'s own path (`_take_plans`): no question is
asked, so it runs the same with no terminal (a login item). Every install
change goes through the write gate, with the game closed, a snapshot first
and `battlehoned undo`; once a plan is applied, everything opted into is sent
again in the same pass (M31-11); while the game runs, or the companion is paused, plans
wait on the site, and they still expire there after 24 hours.

`battlehoned companion login on|off|show` (M26-41, ADR-0053) is the opt-in entry
that starts `battlehoned companion --tray` at login (`battlehoned.loginitem`).
Nothing adds it but `login on`. A run that cannot start, or stops by itself,
keeps the reason for `login show`.

The first send still lists what the packet holds and asks, in `battlehoned sync`:
the companion refuses to start sending until that has happened once.
`--tray` puts the loop's four controls in a tray or menu-bar icon
(`battlehoned.tray`, ADR-0053; the optional extra `battlehoned[tray]`); without
it this is a console program.
`battlehoned companion` with no command after it (the group's own callback) runs
the loop.
"""

from __future__ import annotations

import os
import webbrowser
from collections.abc import Callable
from datetime import datetime
from pathlib import Path
from typing import Annotated, Any

import typer

from battlehoned import (
    companion,
    companionlock,
    install,
    layout,
    loginitem,
    process,
    sync,
    syncplan,
    tray,
)
from battlehoned.cli._cmd_log import _logs_dir
from battlehoned.cli._cmd_sync import (
    _answer_requests,
    _item_data_retry,
    _plans_blocked,
    _PlanTally,
    _sync_send,
    _take_plans,
)
from battlehoned.cli._common import (
    AccountOpt,
    CliError,
    FlavorOpt,
    RootOpt,
    _client_running,
    _discover,
    _given_flavor,
    _handled,
    _is_lab_file,
    _listed_by,
    _note,
    _open,
    _select_flavor,
    companion_app,
    companion_login_app,
)
from battlehoned.errors import BattlehonedError


def _visit(url: str) -> None:
    webbrowser.open_new_tab(url)


class _LookOpened:
    """The installs, saved-data listings and running programs of one look at
    the game, each taken once: the companion looks every 2 seconds, and each
    opted-in character, and each of the look's two checks (`_watch`,
    `_saved_watch`), used to take them again. Never kept for another look
    (M31-29), and never the write gate's or a plan's: they look for themselves."""

    def __init__(self, root: Path | None) -> None:
        self.root = root
        self._got: dict[str, Any] = {}
        self._listed: dict[str, Any] = {}
        self._running: dict[str, bool | None] = {}
        self._processes = process.listed_once()

    def __call__(self, flavor: str) -> tuple[install.Install, install.Flavor, layout.Layout]:
        if flavor not in self._got:
            try:
                self._got[flavor] = _open(self.root, flavor)
            except (BattlehonedError, OSError) as exc:
                self._got[flavor] = exc
        got = self._got[flavor]
        if isinstance(got, BaseException):
            raise got
        return got  # type: ignore[no-any-return]

    def running(self, flavor: str) -> bool | None:
        if flavor not in self._running:
            inst, chosen, _lay = self(flavor)
            with _listed_by(self._processes):
                self._running[flavor] = _client_running(inst, chosen)
        return self._running[flavor]

    def saved(self, flavor: str) -> list[layout.SavedVariablesFile]:
        if flavor not in self._listed:
            try:
                self._listed[flavor] = list(self(flavor)[2].saved_variables())
            except (BattlehonedError, OSError) as exc:
                self._listed[flavor] = exc
        got = self._listed[flavor]
        if isinstance(got, BaseException):
            raise got
        return got  # type: ignore[no-any-return]


def _folders(
    root: Path | None, flavor: str | None, opened: _LookOpened | None = None
) -> list[Path]:
    opened = opened or _LookOpened(root)
    out: list[Path] = []
    for row in sync.read_state().characters:
        if not row.scopes or "matches" not in row.scopes:
            continue
        if flavor is not None and row.flavor != flavor:
            continue
        try:
            _, _, lay = opened(row.flavor)
            folder = _logs_dir(lay)
        except (BattlehonedError, OSError):
            continue
        if folder is not None and folder not in out:
            out.append(folder)
    return out


_UPDATED = "battlehoned was updated. Start the companion again."
_NOT_SHOWN = (
    "This computer is connected, but this login has not been agreed to yet (it was just "
    "connected again, or setup was not finished). Finish the setup to go on sending: run "
    "`battlehoned setup` (or `battlehoned sync --show`) once and say yes. Nothing is sent until then; "
    "the companion goes on by itself after that."
)
_UNREACHABLE = (
    "The site could not be reached ({}). battlehoned tries again by itself. If it keeps saying this, "
    "check this computer's internet connection; if the address could not be found, the site's "
    "address may be wrong: copy a new setup command from My account on the site and run it."
)


def _watch(
    root: Path | None, flavor: str | None, opened: _LookOpened | None = None
) -> companion.Fingerprint:
    """What a pass reads, as one fingerprint: the combat logs, whether the
    client runs (recap finalizes a match when it closes), and the lab-addon's
    SavedVariables of each watched character (the scoreboard and the level
    are saved at logout or `/reload`, with no combat-log change)."""
    extra: list[tuple[str, int, int]] = []
    seen: set[str] = set()
    opened = opened or _LookOpened(root)
    for row in sync.read_state().characters:
        if "matches" not in row.scopes or (flavor is not None and row.flavor != flavor):
            continue
        try:
            opened(row.flavor)
        except (BattlehonedError, OSError):
            continue
        if row.flavor not in seen:
            seen.add(row.flavor)
            running = opened.running(row.flavor)
            extra.append((f"client:{row.flavor}", {True: 1, False: 0, None: 2}[running], 0))
        try:
            for f in opened.saved(row.flavor):
                if f.account == row.account and _is_lab_file(f):
                    extra.append((str(f.path), f.size, f.mtime_ns))
        except (BattlehonedError, OSError):
            continue
    return tuple(sorted({*companion.fingerprint(_folders(root, flavor, opened)), *extra}))


def _agreed() -> bool:
    """Whether this login has been agreed to for anything: the first packet was
    shown by `battlehoned sync`, or setup's yes covers something (`SyncState.any_consent`)."""
    try:
        token = sync.read_device()
    except sync.SyncError:
        token = None
    return sync.read_state().any_consent(token)


def _one_pass(
    root: Path | None, flavor: str | None, stopping: Callable[[], bool] = lambda: False
) -> companion.PassResult:
    reports: list[object] = []
    # The login may have been renewed while this runs: `sync login` makes the
    # next send show its packet, and only `battlehoned sync` shows it.
    try:
        if not _agreed():
            return companion.PassResult(message=_NOT_SHOWN, idle=True)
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
            stopping=stopping,
        )
    except sync.SyncNotShownError:
        return companion.PassResult(message=_NOT_SHOWN, idle=True)
    except (sync.SyncNotLoggedInError, sync.SyncAuthError) as exc:
        return companion.PassResult(message="Stopped: {}", values=(exc,), stop=True)
    except sync.SyncStateUnreadableError:
        return companion.PassResult(message=_UPDATED, stop=True)
    except sync.SyncUnavailableError as exc:
        return companion.PassResult(message=_UNREACHABLE, values=(exc,), retry=True)
    except (sync.SyncError, BattlehonedError, OSError) as exc:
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


_SAVED_SCOPES = frozenset({"gear_talents", "binds_macros", "reports", "crew"})


def _saved_watch(
    root: Path | None, flavor: str | None, opened: _LookOpened | None = None
) -> tuple[companion.Fingerprint, bool | None]:
    """The lab-addon's SavedVariables of every character opted into a scope
    beyond match summaries (name, size, modification time), and whether the
    game runs: True if any of those flavors runs, None if that cannot be told
    (a game folder that cannot be opened, or nothing could be looked at), else
    False. Metadata only (L1). A character whose record does not exist yet
    adds its file to the fingerprint when it appears."""
    seen: dict[str, bool | None] = {}
    files: set[tuple[str, int, int]] = set()
    wanted = 0
    opened = opened or _LookOpened(root)
    for row in sync.read_state().characters:
        if not _SAVED_SCOPES & set(row.scopes) or (flavor is not None and row.flavor != flavor):
            continue
        wanted += 1
        try:
            _inst, chosen, _lay = opened(row.flavor)
        except (BattlehonedError, OSError):
            # The game folder could not be opened: whether the game runs is
            # not known, and not known counts as running.
            seen[row.flavor] = None
            continue
        if row.flavor not in seen:
            seen[row.flavor] = opened.running(row.flavor)
        if "reports" in row.scopes:
            # A game update makes the full pass due: it brings the item data
            # up to date (M30-23).
            files.add((f"version:{row.flavor}:{chosen.version}", 0, 0))
        try:
            for f in opened.saved(row.flavor):
                if f.account == row.account and _is_lab_file(f):
                    files.add((str(f.path), f.size, f.mtime_ns))
        except (BattlehonedError, OSError):
            continue
    running: bool | None = False
    if wanted and not seen:
        running = None  # nothing could be looked at
    for value in seen.values():
        if value is True:
            running = True
            break
        if value is None:
            running = None
    return tuple(sorted(files)), running


def _crew_waiting(flavor: str | None) -> list[str]:
    """The characters whose crew book is switched on but has not had its own
    yes (`battlehoned sync --show` gives it)."""
    state = sync.read_state()
    shown = {(f, a) for f, a in state.crew_shown}
    return sorted(
        {
            r.character.split("/", 1)[-1]
            for r in state.characters
            if "crew" in r.scopes
            and (flavor is None or r.flavor == flavor)
            and (r.flavor, r.account) not in shown
        }
    )


def _full_pass(
    root: Path | None,
    flavor: str | None,
    told: set[str] | None = None,
    item_data: dict[str, float] | None = None,
    stopping: Callable[[], bool] = lambda: False,
    rebuild: bool = True,
) -> companion.PassResult:
    """`battlehoned sync`'s send for every scope the player opted into (M30-10),
    through the same code: only opted-in scopes and characters, the sync log,
    redaction, pause and the first-packet rule. The crew book goes only once
    `battlehoned sync` has shown it. A report that fails is a note, not an error,
    and read requests are answered when the player turned them on. Without
    `rebuild`, a report nothing has changed for is not built again (M31-29)."""
    reports: list[object] = []
    try:
        if not _agreed():
            return companion.PassResult(message=_NOT_SHOWN, idle=True)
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
            skip_unshown_crew=True,
            require_shown=True,
            on_report=reports.append,
            # A dict, never None: the companion waits for the game to close.
            item_data_failed={} if item_data is None else item_data,
            stopping=stopping,
            report_memory="record" if rebuild else "skip",
        )
    except sync.SyncNotShownError:
        return companion.PassResult(message=_NOT_SHOWN, idle=True)
    except (sync.SyncNotLoggedInError, sync.SyncAuthError) as exc:
        return companion.PassResult(message="Stopped: {}", values=(exc,), stop=True)
    except sync.SyncUnavailableError as exc:
        return companion.PassResult(
            message="The site could not be reached ({}).", values=(exc,), retry=True
        )
    except (sync.SyncError, BattlehonedError, OSError) as exc:
        return companion.PassResult(message="Nothing was sent: {}", values=(exc,), retry=True)
    held = ""
    waiting = _crew_waiting(flavor)
    if waiting and told is not None and "crew" not in told:
        told.add("crew")
        held = (
            f" The crew book of {', '.join(waiting)} waits for its own yes: run `battlehoned sync "
            "--show` to see it and send it."
        )
    report = reports[-1] if reports else None
    if report is None or not bool(getattr(report, "sent", False)):
        if held:
            return companion.PassResult(message="{}", values=(held.strip(),))
        return companion.PassResult()
    results = getattr(report, "results", [])
    skipped = len(getattr(report, "skipped", []))
    left = (
        f" {skipped} could not be sent; `battlehoned sync --dry-run` says why." if skipped else ""
    )
    return companion.PassResult(
        sent=True,
        message="Sent {} characters, {} reports and {} match summaries.{}{}",
        values=(
            sum(r.characters for r in results),
            sum(r.reports for r in results),
            sum(r.matches for r in results),
            left,
            held,
        ),
    )


def _requests_pass(
    root: Path | None, stopping: Callable[[], bool] = lambda: False
) -> companion.PassResult:
    """Answer the site's pending read requests, when the player turned them
    on (`battlehoned sync requests on`) and sending is not paused."""
    state = sync.read_state()
    if state.paused or not state.requests or not _agreed():
        return companion.PassResult()
    site = sync.load_site()
    token = sync.read_device()
    if site is None or token is None:
        return companion.PassResult()
    try:
        answers, _ = _answer_requests(site, token, root, stopping=stopping)
    except (sync.SyncError, BattlehonedError, OSError) as exc:
        return companion.PassResult(
            message="Read requests were not answered: {}", values=(exc,), retry=True
        )
    done = sum(a.outcome == "answered" for a in answers)
    if done:
        return companion.PassResult(
            sent=True, message="Answered {} read requests from the site.", values=(done,)
        )
    return companion.PassResult()


def _status_line() -> str:
    """What the tray shows: when something was last sent."""
    try:
        sent = [e for e in sync.read_state().log if e.outcome == "sent"]
    except sync.SyncError:
        return "Nothing sent yet"
    if not sent:
        return "Nothing sent yet"
    try:
        when = datetime.fromisoformat(sent[-1].at).astimezone().strftime("%Y-%m-%d %H:%M")
    except ValueError:
        return "Last sent: earlier"
    return f"Last sent: {when}"


def _plans_pass(
    root: Path | None,
    flavor: str | None,
    seen: set[str],
    account: str | None = None,
    stopping: Callable[[], bool] = lambda: False,
) -> companion.PassResult:
    """Fetch the site's plans and apply each one, as `battlehoned sync apply`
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
    tally = _PlanTally()

    def result(**kw: Any) -> companion.PassResult:
        # What was applied before a later step failed is still sent (M31-11).
        return companion.PassResult(applied=tally.applied > 0, **kw)

    try:
        inst, _ = _discover(root)
        if _given_flavor(flavor) is not None:
            _select_flavor(inst, flavor)
        if _plans_blocked(inst) is not None:
            return companion.PassResult()
        _take_plans(
            site,
            token,
            account=account,
            root=root,
            flavor=flavor,
            seen=seen,
            gate=_plan_gate,
            tally=tally,
            stopping=stopping,
        )
    except (sync.SyncNotLoggedInError, sync.SyncAuthError) as exc:
        return result(message="Stopped: {}", values=(exc,), stop=True)
    except sync.SyncUnavailableError as exc:
        return result(message=_UNREACHABLE, values=(exc,), retry=True)
    except (sync.SyncError, BattlehonedError, OSError) as exc:
        failed = "Plans stopped part way: {}" if tally.applied else "No plan was applied: {}"
        return result(message=failed, values=(exc,), retry=True)
    if tally.applied or tally.refused:
        return result(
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
            "and Quit (macOS and Windows; needs the optional extra battlehoned[tray]).",
        ),
    ] = False,
) -> None:
    """Watch the combat logs of the characters opted into match sync and send
    each match: a provisional summary soon after its log changes, the final
    one when the log has been quiet. Same scopes, log and pause as `battlehoned
    sync`; outgoing requests to the site (and, after a game update, to
    wago.tools), no listening port. Stop it
    with Control-C. The first packet must have been shown once by `battlehoned
    sync`.

    It also applies the plans you queue on the site (Apply on my PC) as
    soon as the game is closed, without asking: the button you pressed
    there is your yes. Each one runs as `battlehoned sync apply` runs it, through
    the write gate with a snapshot first, so `battlehoned undo` reverses it; it
    is printed, and the site is told it was applied or refused. While the
    game runs, or sending is paused, plans wait on the site, for up to 24
    hours. --account and --flavor choose where plans apply, as for `battlehoned
    sync apply`; --flavor also limits the logs watched to one game folder.

    After a game update it downloads the item data, the talent data and the
    names of classes and professions again from wago.tools and builds the
    reports with them, if you have downloaded the item data before; only while
    the game is not running. It also fetches a table of them that is missing.

    It does not start at login unless you run `battlehoned companion login on`.
    With a command after it, run that command."""
    if ctx.invoked_subcommand is not None:
        return
    loginitem.use_log_when_no_console()  # a login run has no console (M30-11)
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
                # A state this battlehoned cannot read (written by a newer one): stop with a
                # plain line, not a traceback every pass.
                loginitem.note_stop(_UPDATED)
                _note(_UPDATED)
            except Exception as exc:
                loginitem.note_stop(str(exc))
                raise
    except companionlock.AlreadyRunningError:
        # Not a failure (M30-09): the first one goes on, this one has nothing to do.
        if companionlock.quitting():
            _note("{}", companionlock.STILL_QUITTING)
        else:
            _note("The companion is already running.")


def _noted(result: companion.PassResult) -> companion.PassResult:
    if result.stop and result.message:
        loginitem.note_stop(result.message.format(*result.values))
    return result


def _companion_loop(
    account: str | None, root: Path | None, flavor: str | None, tray_icon: bool
) -> None:
    libraries = tray.load() if tray_icon else None
    site = sync.load_site()
    if site is None:
        raise sync.SyncNotConfiguredError("no site is set; see `battlehoned sync config`")

    if flavor is not None:
        # Rows are kept under the folder's own name, whatever case was typed.
        inst, _ = _discover(root)
        flavor = _select_flavor(inst, flavor).folder

    def set_paused(paused: bool) -> None:
        sync.update_state(lambda s: s.model_copy(update={"paused": paused}))

    web = sync.web_address(site)
    seen: set[str] = set()
    told_crew: set[str] = set()
    item_data: dict[str, float] = {}  # version -> when its download failed

    look = [_LookOpened(root)]  # the current look's, shared by its two checks

    def new_look() -> None:
        look[0] = _LookOpened(root)

    def stopping() -> bool:
        return loop.stopped  # the player asked to quit, or a pass ended the loop

    loop = companion.Companion(
        watched=lambda: _watch(root, flavor, look[0]),
        new_look=new_look,
        sync_pass=lambda: _noted(_one_pass(root, flavor, stopping)),
        plans_pass=lambda: _noted(_plans_pass(root, flavor, seen, account, stopping)),
        saved_watched=lambda: _saved_watch(root, flavor, look[0]),
        full_pass=lambda: _noted(
            _full_pass(root, flavor, told_crew, item_data, stopping, rebuild=False)
        ),
        full_pass_asked=lambda: _noted(_full_pass(root, flavor, told_crew, item_data, stopping)),
        full_retry=lambda: _item_data_retry(root, flavor, item_data, stopping),
        requests_pass=lambda: _noted(_requests_pass(root, stopping)),
        on_quit=companionlock.mark_quitting,
        status=_status_line,
        paused=lambda: sync.read_state().paused,
        set_paused=set_paused,
        say=_note,
        open_site=None if web is None else lambda: _visit(web),
    )
    if web is None and libraries is not None:
        _note(
            "The site's web address is not known on this computer, so the icon has no Open the "
            "site. A new setup command from My account gives it."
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
    """What `companion login on` does, and what `battlehoned setup` does at its
    last step: the checks the run at login will need, then the entry."""
    tray.load()
    if sync.load_site() is None or sync.read_device() is None:
        raise CliError("this computer is not logged in; run `battlehoned sync login` first")
    if not _agreed():
        raise CliError("this login has not been agreed to yet: run `battlehoned setup` once first")
    return loginitem.turn_on()


@companion_login_app.command("on", short_help="Start the companion, with its icon, at login.")
@_handled
def companion_login_on() -> None:
    """Start `battlehoned companion --tray` each time you log in to this computer:
    on macOS one property list in ~/Library/LaunchAgents, on Windows one
    value under your account's Run registry key. It starts at your next
    login, not now, and needs what that run needs today: the optional extra
    battlehoned[tray], a site login and the first packet shown once by `battlehoned
    sync`. It takes no --root: the run looks for the game in the folder
    `battlehoned setup` kept, else the usual places. On Windows it runs without a
    console window; what it would print goes to companion.log in battlehoned's
    data folder, and `battlehoned companion login show` says why it last stopped.
    `battlehoned companion login off` removes the entry."""
    command = _login_on_checked()
    _note("Start at login is on. At your next login this runs: {}", " ".join(command))
    if os.environ.get("BATTLEHONED_WOW_ROOT"):
        _note(
            "BATTLEHONED_WOW_ROOT is set in this terminal; a program started at login may not see "
            "it, and then only the folder `battlehoned setup` kept and the usual install locations are "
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
