"""`battlehoned move` (M30-14): the one-time move from the project's old name.

`battlehoned.move` plans and does it, and says why each step may be cut short;
this module looks for the game, shows the plan, asks once and says what
happened. The login entry is replaced here, through `companion login on`'s own
checks.
"""

import json
import os
import sys
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Annotated

import typer
from pydantic import ValidationError

from battlehoned import companionlock, install, keptroot, loginitem, move, names, sync
from battlehoned.cli._cmd_addon import DryRunOpt
from battlehoned.cli._cmd_companion import _login_on_checked
from battlehoned.cli._cmd_mcp import MCP_ADD_LINE
from battlehoned.cli._common import (
    EXIT_REFUSED,
    EXIT_USAGE,
    CliError,
    RootOpt,
    YesOpt,
    _bytes,
    _client_running,
    _confirm,
    _discover,
    _handled,
    _plural,
    _say,
    _say_err,
    _say_prose,
    app,
)
from battlehoned.errors import BattlehonedError
from battlehoned.snapshot import user_data_dir

_MAX_CLAUDE_BYTES = 64 << 20


# ─── finding the game ────────────────────────────────────────────────────────


def _old_kept_root() -> Path | None:
    """The game folder the old settings kept, when the new ones keep none and
    it still holds a game. The move is about to copy that setting."""
    path = move.old_settings_dir() / keptroot.kept_path().parent.name / keptroot.kept_path().name
    try:
        if keptroot.read() is not None:
            return None
        data = sync._read_private(path, owner_only=False)
        kept = Path(keptroot.KeptRoot.model_validate_json(data).root) if data else None
    except (sync.SyncError, OSError, ValidationError):
        return None
    return kept if kept is not None and (kept / ".build.info").is_file() else None


def _find_game(root: Path | None) -> install.Install:
    """The install. An old variable that names another folder is not followed,
    and not passed over either: the player says which folder is meant."""
    if root is not None or os.environ.get(install.ENV_ROOT, "").strip():
        return _discover(root)[0]
    old_name = names.OLD_ENV_PREFIX + install.ENV_ROOT.partition("_")[2]
    old = os.environ.get(old_name, "").strip()
    found: install.Install | None = None
    problem: BattlehonedError | None = None
    try:
        found = _discover(_old_kept_root())[0]
    except BattlehonedError as exc:
        problem = exc
    if old and (found is None or not _same_folder(found.root, Path(old))):
        raise CliError(
            f"{old_name} names {old} as the game folder, and battlehoned does not read that "
            f"variable any more. Run `battlehoned move --root` with the folder you mean. Nothing "
            "was changed.",
            EXIT_USAGE,
        )
    if found is None:
        assert problem is not None
        raise problem
    return found


def _same_folder(a: Path, b: Path) -> bool:
    try:
        return a.samefile(b)
    except OSError:
        return False


# ─── what the player changes by hand ─────────────────────────────────────────


def _claude_entries() -> list[str]:
    """Where Claude's own settings list the old tool, by place. Reads the names
    of the entries and nothing else of them; a file that cannot be read has
    none."""
    home = Path.home()
    desktop = {
        "darwin": home / "Library" / "Application Support" / "Claude",
        "win32": Path(os.environ.get("APPDATA") or home / "AppData" / "Roaming") / "Claude",
    }.get(sys.platform, home / ".config" / "Claude")
    found: list[str] = []
    for path in (home / ".claude.json", desktop / "claude_desktop_config.json"):
        try:
            if path.stat().st_size > _MAX_CLAUDE_BYTES:
                continue
            settings = json.loads(path.read_bytes())
        except (OSError, ValueError, RecursionError):
            continue
        if not isinstance(settings, dict):
            continue
        projects = settings.get("projects")
        places = [(str(path), settings)]
        if isinstance(projects, dict):
            places += [(f"{path}, for the project {p}", v) for p, v in projects.items()]
        for where, held in places:
            servers = held.get("mcpServers") if isinstance(held, dict) else None
            if isinstance(servers, dict) and names.OLD_MCP_SERVER in servers:
                found.append(where)
    return found


def _by_hand() -> None:
    """Name the old variables, a login entry that is not the old companion's,
    and Claude entries. Values are never shown: one of
    them may be a key."""
    old = sorted(v for v in os.environ if v.upper().startswith(names.OLD_ENV_PREFIX))
    if old:
        _say("")
        _say("Change these environment variables yourself, where you set them:")
        for name in old:
            new = install.ENV_ROOT.partition("_")[0] + "_" + name[len(names.OLD_ENV_PREFIX) :]
            _say(f"  {name}  is now  {new}")
    places = _claude_entries()
    if loginitem.old_entry() == "other":
        _say("")
        _say("A start-at-login entry has the old companion's name but does not start it, or could")
        _say("not be read, so it was left alone. Look at it, and remove it if you do not need it:")
        _say(f"  {loginitem.old_entry_place()}")
    if places:
        _say("")
        _say(f"Claude still starts the old tool, as {names.OLD_MCP_SERVER}, in:")
        for place in places:
            _say(f"  {place}")
        _say("In Claude Code, change it with these two commands (for a project, in its folder):")
        _say(f"  claude mcp remove {names.OLD_MCP_SERVER}")
        _say(f"  {MCP_ADD_LINE}")


# ─── the plan ────────────────────────────────────────────────────────────────


def _login_pending() -> bool:
    return (user_data_dir() / move.LOGIN_NOTE).is_file()


def _holds_login(folder: move.FolderMove) -> bool:
    device = sync.device_path()
    if not device.is_relative_to(folder.target):
        return False
    return os.path.lexists(folder.source / device.relative_to(folder.target))


def _tell_changed(folders: Sequence[move.FolderMove]) -> None:
    """An old folder that was used again after it was moved: said, with the
    way to copy it again, and never with the advice to delete it."""
    for f in folders:
        if not f.changed:
            continue
        aside = f.target.with_name(f.target.name + "-before")
        _say("")
        _say_prose(
            f"The old folder ({f.source}) has changed since it was moved, so the old tool was "
            "probably used again. What it wrote since is not in the new folder. Do not delete "
            f"the old folder. To copy it again: rename {f.target} to {aside.name}, then run "
            "`battlehoned move --data-only`. What battlehoned has kept in it since the move, "
            "with the record `battlehoned undo` needs, is then only in the renamed folder.",
            keep=[str(f.source), str(f.target)],
        )


def _show(folders: Sequence[move.FolderMove], games: Sequence[move.GameMove], login: bool) -> None:
    _say("This moves battlehoned's data from its old name to the new one.")
    copies = [f for f in folders if f.state == "copy"]
    if copies:
        _say("")
        _say("Your login, crew book, snapshots and settings are copied and checked:")
        for f in copies:
            _say(f"  from  {f.source}")
            _say(f"  to    {f.target}  ({_plural(f.files, 'file')}, {_bytes(f.size)})")
    for g in games:
        _say("")
        _say(f"In the game folder {g.flavor.path}:")
        if move.cut_short(g.flavor) is not None:
            _say("  An earlier move was cut short here. What it changed is put back first,")
            _say("  then all of it is done again.")
        for r in g.records:
            if r.new not in g.writes:
                continue
            how = "write" if r.how == "write" else "add to"
            _say(f"  {how}  {r.new}  (the records in {names.OLD_LAB.file})")
        for path in g.choices:
            _say(f"  add to  {path}  (the addon on or off, as you had it)")
        addon = [p for p in g.writes if p.startswith("Interface/")]
        if addon:
            _say(f"  install  the {names.LAB.addon} addon  ({_plural(len(addon), 'file')})")
        if g.folders:
            _say(f"  remove  {g.folders[-1]}  ({_plural(len(g.deletes), 'file')})")
        for link in g.unseen:
            _say(f"  not looked into: {link} is a link, which battlehoned never follows")
    if login:
        _say("")
        _say("The old entry that starts the companion at login is replaced by the new one.")
    _say("")
    stays = [str(f.source) for f in copies]
    if any(g.writes or g.folders for g in games):
        stays.append(f"every {names.OLD_LAB.file}")
        _say_prose(
            "The game folder is changed through battlehoned's safe writer, which saves a copy "
            "first. `battlehoned undo` puts it back."
        )
    if stays:
        _say_prose(f"These stay as they are: {' and '.join(stays)}.", keep=stays)
    for f in copies:
        if _holds_login(f):
            _say_prose(
                f"The old folder ({f.source}) keeps a copy of your site login, so after this there "
                "are two. The old copy goes on working until you delete that folder or "
                "disconnect this computer on the site. Logging out of one copy does not end the "
                "other.",
                keep=[str(f.source)],
            )


def _stop_first(inst: install.Install, flavors: Sequence[install.Flavor]) -> None:
    """Refuse while something would write to what is being moved. Nothing is
    ever stopped for the player."""
    old = move.old_companion()
    if old is not None:
        raise CliError(f"{old}, then run this again. Nothing was changed.", EXIT_REFUSED)
    if companionlock.running():
        raise CliError(
            "the companion is running. Quit it from its icon, then run this again. Nothing was "
            "changed.",
            EXIT_REFUSED,
        )
    if any(_client_running(inst, f) is not False for f in flavors):
        raise CliError(
            "the game is open, or battlehoned cannot tell. Close it, then run this again. "
            "Nothing was changed.",
            EXIT_REFUSED,
        )


def _plan_games(inst: install.Install) -> list[move.GameMove]:
    """What changes in each flavor. Every file that stops the move, in every
    flavor, is said in one run."""
    games: list[move.GameMove] = []
    stops: list[str] = []
    for flavor in inst.flavors:
        try:
            game = move.plan_game(flavor, inst.root)
        except move.MoveStoppedError as exc:
            stops += [f"{flavor.folder}: {p}" for p in exc.problems]
            continue
        if not game.empty:
            games.append(game)
    if stops:
        for stop in stops:
            _say_err(f"- {stop}")
        raise CliError(
            f"the move stops at {_plural(len(stops), 'place')} in the game folder, listed above "
            "with what to do. Close the game, put each one right, then run this again. Nothing "
            "was changed."
        )
    return games


# ─── the command ─────────────────────────────────────────────────────────────


def _replace_login(tell: Callable[[str], None]) -> bool:
    """Step 3 of `battlehoned.move`: the old entry goes before the new one comes.
    Whether the new one is in."""
    note = user_data_dir() / move.LOGIN_NOTE
    sync._write_private(note, b"the start-at-login entry is being replaced\n")
    if loginitem.remove_old_entry():
        tell("Removed the old start-at-login entry.")
    try:
        _login_on_checked()
    except (BattlehonedError, OSError) as exc:
        _say_prose(
            f"The new start-at-login entry was not added: {exc}. When that is put right, run "
            "`battlehoned move` again, or `battlehoned companion login on`."
        )
        return False
    sync._remove_private(note)
    tell("Added the new start-at-login entry. It starts the companion at your next login.")
    return True


@app.command("move", short_help="Bring your data over from the old name, once (asks first).")
@_handled
def move_command(
    dry_run: DryRunOpt = False,
    yes: YesOpt = False,
    game_only: Annotated[
        bool,
        typer.Option(
            "--game-only",
            help="Leave the data and settings folders alone; move the addon, its records and "
            "the start at login.",
        ),
    ] = False,
    data_only: Annotated[
        bool,
        typer.Option(
            "--data-only",
            help="Copy the data and settings folders and nothing else, to copy them again after "
            "the old tool was used once more.",
        ),
    ] = False,
    root: RootOpt = None,
) -> None:
    """Bring over what battlehoned kept under its old name, up to v0.7.0. Run it
    once, with the game closed. It shows what it will do and asks once.

    It copies the old data and settings folders (your site login, crew book,
    snapshots, the record of changes) to the new ones, checks every copy, and
    leaves the old folders as they are. It never writes over newer data. In
    every game version it finds, it writes the addon's records to the file the
    new addon reads, installs the new addon and removes the old one, through
    the write gate: a snapshot is taken first and `battlehoned undo` puts it back.
    It replaces the old start-at-login entry, and names what is left for you to
    change by hand.

    If it is interrupted, run it again: it goes on from there. Once all is
    moved, running it again changes nothing.
    """
    if game_only and data_only:
        raise CliError("give --game-only or --data-only, not both", EXIT_USAGE)
    inst = _find_game(root)
    folders = [] if game_only else move.plan_folders()
    games = [] if data_only else _plan_games(inst)
    login = not data_only and (loginitem.old_entry() == "companion" or _login_pending())
    copies = [f for f in folders if f.state == "copy"]
    if not copies and not games and not login:
        if any(f.state == "done" for f in folders):
            _say("Everything is moved already. Nothing was changed.")
        else:
            _say("There is nothing under the old name to move. Nothing was changed.")
        _tell_changed(folders)
        _by_hand()
        return
    flavors = [g.flavor for g in games] or list(inst.flavors)
    _stop_first(inst, flavors)
    for game in games:
        move.game_dry_run(game)
    _show(folders, games, login)
    if dry_run:
        _tell_changed(folders)
        _by_hand()
        _say("")
        _say("Dry run: nothing was changed.")
        return
    _confirm("Move it?", yes)
    _stop_first(inst, flavors)
    for folder in copies:
        _say(f"Copying {folder.source}. This can take a few minutes.")
        move.copy_folder(folder)
        _say(f"Copied and checked: {folder.target}")
    for planned in games:
        again = move.take_back(planned.flavor)
        game = move.plan_game(planned.flavor, inst.root) if again else planned
        move.game_run(game, tell=_say)
        _say(f"Moved the addon and its records in {game.flavor.folder}.")
    done = _replace_login(_say) if login else True
    _say("")
    _say("Done." if done else "Done, but for the start at login.")
    if games:
        times = f", once for each of the {len(games)} game versions" if len(games) > 1 else ""
        _say_prose(
            f"`battlehoned undo` puts the game folder back as it was{times}; that also removes "
            "what the new addon has recorded since. Next, start the "
            f"game and check that {names.LAB.addon} is ticked in the AddOns list at character "
            "select."
        )
    if copies:
        kept = [str(f.source) for f in copies]
        _say_prose(
            f"The old folder ({' and '.join(kept)}) still holds your site login, your crew book "
            "and the names in it. `battlehoned crew forget` does not reach it. Delete it yourself "
            "once everything works.",
            keep=kept,
        )
    _tell_changed(folders)
    _by_hand()
