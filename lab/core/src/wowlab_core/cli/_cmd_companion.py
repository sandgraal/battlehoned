"""`wowlab companion` (M26-30, ADR-0050 decisions 2, 6 and 9): the background
companion's headless loop.

It watches the combat logs of the characters opted into sync and runs
`wowlab sync`'s own send for match summaries when they change: a provisional
pass while a match is being logged and a final one once the log has been quiet
(`wowlab_core.companion` holds the timing). The scopes, the sync log, the
redaction, the site-only token and Pause (`wowlab sync pause`) are the
CLI's, unchanged. It makes outgoing requests only, to the site, and never
opens a socket to listen. It writes only its own sync state in wowlab's data folder, and nothing in an install.
Starting at login is not here: it waits on the launcher's shape (ADR-0030).

The first send still shows the whole packet and asks, in `wowlab sync`:
the companion refuses to start sending until that has happened once. The
tray icon is not here (it needs a decision, ADR-0030): the loop is a console
program until it lands.
"""

from __future__ import annotations

import webbrowser
from pathlib import Path

from wowlab_core import companion, sync
from wowlab_core.cli._cmd_log import _logs_dir
from wowlab_core.cli._cmd_sync import _sync_send
from wowlab_core.cli._common import (
    CliError,
    FlavorOpt,
    RootOpt,
    _client_running,
    _handled,
    _is_lab_file,
    _note,
    _open,
    app,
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


_NOT_SHOWN = (
    "Stopped: the first packet of this login has not been shown; run "
    "`wowlab sync --show`, then start the companion again."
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


def _one_pass(root: Path | None, flavor: str | None) -> companion.PassResult:
    reports: list[object] = []
    # The login may have been renewed while this runs: `sync login` makes the
    # next send show its whole packet, and only `wowlab sync` shows it.
    if not sync.read_state().shown:
        return companion.PassResult(message=_NOT_SHOWN, stop=True)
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
    except sync.SyncUnavailableError as exc:
        return companion.PassResult(
            message="The site could not be reached ({}).", values=(exc,), retry=True
        )
    except (sync.SyncError, WowlabError, OSError) as exc:
        return companion.PassResult(message="Nothing was sent: {}", values=(exc,), retry=True)
    report = reports[-1] if reports else None
    if bool(getattr(report, "sent", False)):
        matches = sum(r.matches for r in getattr(report, "results", []))
        return companion.PassResult(
            sent=True, message="Sent {} match summaries.", values=(matches,)
        )
    return companion.PassResult()


@app.command("companion", short_help="Send each match as it ends (background loop).")
@_handled
def companion_run(
    root: RootOpt = None,
    flavor: FlavorOpt = None,
) -> None:
    """Watch the combat logs of the characters opted into match sync and send
    each match: a provisional summary soon after its log changes, the final
    one when the log has been quiet. Same scopes, log and pause as `wowlab
    sync`; outgoing requests to the site only, no listening port. Stop it
    with Control-C. The first packet must have been shown once by `wowlab
    sync`."""
    state = sync.read_state()
    if not state.shown:
        raise CliError(
            "the first packet has not been shown yet: run `wowlab sync --show` once, then "
            "start the companion"
        )
    site = sync.load_site()
    if site is None:
        raise sync.SyncNotConfiguredError("no site is set; see `wowlab sync config`")

    def set_paused(paused: bool) -> None:
        sync.save_state(sync.read_state().model_copy(update={"paused": paused}))

    loop = companion.Companion(
        watched=lambda: _watch(root, flavor),
        sync_pass=lambda: _one_pass(root, flavor),
        paused=lambda: sync.read_state().paused,
        set_paused=set_paused,
        say=_note,
        open_site=lambda: _visit(f"https://{site.host}"),
    )
    _note("Watching the combat logs; sending to {}. Control-C stops it.", site.host)
    loop.run()
