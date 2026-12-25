"""`battlehoned setup` (M30-02): one command for the whole setup.

It runs four steps in order and each only when needed: find the game, put
the Battlehoned addon in it, connect to the site with its setup line, choose the
characters and send the first batch (one step), and offer the companion now and at
login. It writes nothing itself: the addon goes in through
`addoninstall.install` (the write gate), the connection and the first send are
`sync setup`'s own steps (`_sync_setup_run`), the login entry is
`companion login on`'s (`_login_on_checked`). Every question those steps ask
is still asked. Run it again at any time: a step already done says so.

The folder a player types when the game is not found cannot be kept: battlehoned
has no place for an install folder (`--root` and `$BATTLEHONED_WOW_ROOT` are the
only ways to name one), and this command invents none.
"""

import os
import shlex
import subprocess
import sys
from pathlib import Path
from typing import Annotated

import typer

from battlehoned import (
    addoninstall,
    companionlock,
    guard,
    install,
    keptroot,
    loginitem,
    sync,
    tray,
)
from battlehoned.cli._cmd_addon import _show_install_plan
from battlehoned.cli._cmd_companion import _agreed, _login_on_checked
from battlehoned.cli._cmd_sync import SetupResult, _setup_ask, _sync_setup_run
from battlehoned.cli._common import (
    EXIT_USAGE,
    AccountOpt,
    CliError,
    FlavorOpt,
    RootOpt,
    _client_running,
    _discover,
    _given_flavor,
    _handled,
    _powershell_join,
    _safe,
    _say,
    _say_prose,
    _select_flavor,
    _shell,
    app,
)
from battlehoned.errors import BattlehonedError
from battlehoned.snapshot import make_private_dirs, user_data_dir

_TRAY_COMMAND = 'uv tool install --python 3.12 "battlehoned[tray]"'


def _same(a: Path | None, b: Path | None) -> bool:
    """Whether two paths are the same folder: `samefile` (another letter case on
    a volume that folds it, a link), else the spelling."""
    if a is None or b is None:
        return False
    try:
        return a.samefile(b)
    except OSError:
        return os.path.normcase(str(a.absolute())) == os.path.normcase(str(b.absolute()))


def _login_folder_words(chosen: Path) -> str:
    """What the companion started at login will find by itself, in a sentence
    that starts with a space, or nothing when it is the chosen folder."""
    found = install.found_by_itself()
    if _same(found, chosen):
        return ""
    if found is None:
        return " At login the companion will not find your game."
    return f" At login the companion will use {found}."


def _keep_folder(inst: install.Install) -> bool:
    """After setup, discovery with no `--root` and no `$BATTLEHONED_WOW_ROOT` must find
    the folder setup just used (M30-09), the companion started at login
    included. Asks what discovery would find by itself: the kept folder stands
    before the usual places, so a kept folder that is another one is dropped when
    the usual search finds the chosen folder, and replaced by it when it does not;
    with nothing kept, the chosen folder is kept only when the usual places would
    not find it. One sentence says what was kept, replaced or forgotten. Whether
    battlehoned will find the folder by itself from now on."""
    chosen = inst.root
    try:
        kept = keptroot.read()
    except (sync.SyncError, OSError):
        kept = None
    if _same(kept, chosen):
        return True
    usual = install.found_by_itself(use_kept=False)
    argv = ["battlehoned", "setup", "--root", str(chosen)]
    again = _powershell_join(argv) if _shell() == "powershell" else shlex.join(argv)
    if _same(usual, chosen):
        if kept is None:
            return True  # the usual places find it: nothing is kept, nothing is said
        try:
            keptroot.forget()
        except (sync.SyncError, OSError) as exc:
            if _same(install.found_by_itself(), chosen):
                # The kept folder no longer holds a game, so discovery skips it.
                _say_prose(
                    f"battlehoned could not forget the folder it kept before ({exc}), but {kept} no "
                    f"longer holds a game, so battlehoned ignores it and finds {chosen} by itself.",
                    keep=[str(kept), str(chosen)],
                )
                return True
            _say_prose(
                f"battlehoned could not forget the folder it kept before ({exc}), so battlehoned and the "
                f"companion at login still use {kept}. Next time run {again}.",
                keep=[str(kept), again],
            )
            return False
        _say_prose(
            f"battlehoned forgot the folder it kept before, {kept}: {chosen} is in a usual place, so "
            "battlehoned finds it by itself.",
            keep=[str(kept), str(chosen)],
        )
        return True
    try:
        keptroot.save(chosen)
    except (sync.SyncError, OSError) as exc:
        login = _login_folder_words(chosen)
        _say_prose(
            f"battlehoned could not keep this folder for next time ({exc}).{login} Next time run "
            f"{again}.",
            keep=[again],
        )
        return False
    replaces = f" It replaces {kept}." if kept is not None else ""
    why = (
        "Your game is not in a usual place"
        if usual is None
        else f"battlehoned would find another game folder by itself ({usual})"
    )
    _say_prose(
        f"{why}, so battlehoned keeps its folder, {chosen}, in its own settings (nothing is written "
        f"in the game). Every battlehoned command and the companion find it from now on.{replaces} "
        f"Run {again} to change it.",
        keep=[str(chosen), str(kept) if kept else None, str(usual) if usual else None, again],
    )
    return True


def _holds_a_secret(text: str) -> bool:
    """Whether `text` holds a setup line or a login code, bare, in quotes or as
    the whole command (`battlehoned setup wls1.…`): never quoted back."""
    flat = text.strip().strip("\"'` ").strip()
    return "wls1." in flat or "wli_" in flat or sync.is_setup_line(flat)


def _setup_find_game(root: Path | None) -> tuple[install.Install, bool]:
    """The install, and whether battlehoned will find it by itself next time. When
    none is found, ask for its folder in plain words (at a terminal). A folder
    outside the usual places that proved to be a game is kept."""
    if root is not None and _holds_a_secret(str(root)):
        raise CliError(
            "--root wants the folder that holds the game, not the setup line; run battlehoned setup "
            "LINE, and give --root a folder",
            EXIT_USAGE,
        )
    try:
        inst, _ = _discover(root)
    except BattlehonedError as exc:
        if root is not None:
            raise
        _say_prose("battlehoned could not find your World of Warcraft folder.")
        first = exc
    else:
        return inst, _keep_folder(inst)
    answer = ""
    for _ in range(3):
        try:
            answer = typer.prompt(
                "Type the folder that holds the game (the one with .build.info in it)", err=True
            )
        except typer.Abort:
            raise CliError(
                "the game was not found, so nothing was set up; run battlehoned setup --root FOLDER, "
                "naming the folder that holds the game",
                EXIT_USAGE,
            ) from first
        if _holds_a_secret(answer):
            # Never quoted back: it holds the one-time login code.
            _say_prose(
                "That is the setup line from the site, not a folder. It is already used "
                "or waits for the next question. Type the folder that holds the game."
            )
            answer = ""
            continue
        break
    if not answer:
        raise CliError(
            "no game folder was given, so nothing was set up; run battlehoned setup --root FOLDER, "
            "naming the folder that holds the game",
            EXIT_USAGE,
        ) from first
    typed = Path(answer.strip().strip("\"'")).expanduser()
    try:
        inst, _ = _discover(typed)
    except BattlehonedError as exc:
        raise CliError(
            f"that folder does not hold the game ({exc}); nothing was set up. Check the folder "
            "and run battlehoned setup again",
            EXIT_USAGE,
        ) from exc
    _say("Found it.")
    return inst, _keep_folder(inst)


def _setup_choose_flavor(inst: install.Install, flavor: str | None) -> install.Flavor:
    """The game version to set up. When several are installed (retail beside
    another is normal) and none was named, ask in plain words which; never
    rebuild the command line, which may hold the setup line."""
    if flavor is not None or _given_flavor(None) is not None or len(inst.flavors) < 2:
        return _select_flavor(inst, flavor)
    _say("More than one game version is installed here:")
    for number, one in enumerate(inst.flavors, 1):
        _say(f"  {number}. {_safe(one.folder)}")
    _say("battlehoned sets up one at a time. Run battlehoned setup again for another.")
    for _ in range(3):
        try:
            answer = typer.prompt("Which one? Type its number or its name", err=True).strip()
        except typer.Abort:
            break
        by_number = [f for n, f in enumerate(inst.flavors, 1) if answer == str(n)]
        by_name = [f for f in inst.flavors if f.folder.casefold() == answer.casefold()]
        if by_number or by_name:
            return (by_number or by_name)[0]
        _say("That is not one of them.")
    raise CliError(
        "several game versions are installed, so nothing was set up; run battlehoned setup again "
        "with --flavor and the name of one of them",
        EXIT_USAGE,
    )


def _setup_addon(inst: install.Install, chosen: install.Flavor) -> bool:
    """Put the Battlehoned addon into the game, or say it is there. False when the
    game is open and the addon has to go in, so nothing else should start."""
    plan = addoninstall.plan_install(chosen)
    if not plan.plan:
        _say("The Battlehoned addon is already installed and up to date.")
        return True
    if _client_running(inst, chosen) is not False:
        _say_prose(
            "The game is open, or battlehoned cannot tell. Close the game, then run the same "
            "command again. Nothing was changed."
        )
        return False
    _say_prose(
        "Next, battlehoned copies its addon into your game folder. This is exactly what changes:"
    )
    _show_install_plan(_say, chosen, plan)
    _say_prose(
        "It is copied through battlehoned's safe writer, which saves a copy of what was there "
        "first. `battlehoned undo` puts it back."
    )
    if not _setup_ask("Install the Battlehoned addon?", default=True):
        _say("Skipped. `battlehoned addon install lab` installs it later.")
        return True
    try:
        addoninstall.install(plan, chosen)
    except guard.ClientRunningError:
        _say_prose("The game is open. Close it, then run the same command again.")
        return False
    _say("Installed the Battlehoned addon.")
    if addoninstall.LOAD_NOTE in plan.notes:
        _say_prose(addoninstall.LOAD_NOTE)
    return True


def _start_companion(command: list[str], game: Path) -> None:
    """Start the companion now, apart from this terminal, with the game
    folder this run found."""
    env = dict(os.environ)
    env[install.ENV_ROOT] = str(game)
    # Its streams are the null device, so what it prints would be lost: it logs
    # to companion.log all the same (`loginitem.use_log_when_no_console`, M30-11).
    env[loginitem.ENV_LOG] = "1"
    extra: dict[str, object] = {}
    if sys.platform == "win32":
        # No window (CREATE_NO_WINDOW, 0x08000000), and not this terminal's
        # console: closing the terminal does not end it. Its own process group
        # (CREATE_NEW_PROCESS_GROUP, 0x200): a Ctrl-C here does not reach it.
        # The command is `pythonw.exe` (`loginitem.command`), which has no
        # console at all. DETACHED_PROCESS is not used: a console program
        # started detached, and the venv's `python.exe` is one that starts the
        # real interpreter, opens a new visible console (seen on the Windows
        # runner, M30-11).
        extra["creationflags"] = 0x08000000 | 0x200
    else:
        extra["start_new_session"] = True
    # Its working folder is battlehoned's own data folder, not this terminal's (on
    # Windows a program holds its working folder open: the game folder, say).
    work = user_data_dir()
    make_private_dirs(work)
    subprocess.Popen(
        command,
        cwd=work,
        env=env,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        shell=False,
        **extra,  # type: ignore[call-overload]
    )


def _setup_companion(result: SetupResult, inst: install.Install) -> None:
    """Offer the companion now and at login."""
    _say("")
    if result.none_found:
        _say_prose(
            "There is no character to send yet. Play one for a few minutes, log out, close the game, "
            "and run `battlehoned setup` again: it goes on from here."
        )
        return
    if sync.read_device() is None or not _agreed():
        _say_prose(
            "You did not say yes to sending yet, so the companion has nothing to do. Run "
            "battlehoned setup again when you want to be asked once more."
        )
        return
    if not tray.supported():
        _say_prose(
            "The companion's icon is for macOS and Windows. `battlehoned companion` runs it in this "
            "terminal."
        )
        return
    try:
        tray.load()
    except tray.TrayUnavailableError:
        _say_prose(
            "The companion needs one more piece to show its icon. Add it with this one "
            f"command, then run battlehoned setup again: {_TRAY_COMMAND}",
            keep=[_TRAY_COMMAND],
        )
        return
    _say_prose(
        "The companion sends your match recaps by itself while you play, and your gear, talents "
        "and reports after you log out and close the game. It runs in the menu bar or the "
        "tray, and you can pause it there. One thing it does while the game runs: if you turn on "
        "the site's read requests (`battlehoned sync requests on`), it answers them then. They only "
        "read."
    )
    if loginitem.current() is not None:
        _say("It already starts when you log in to this computer.")
    elif _setup_ask("Start the companion each time you log in to this computer?", default=True):
        try:
            _login_on_checked()
        except (CliError, BattlehonedError, OSError) as exc:
            _say_prose(f"It was not set up to start at login: {exc}")
        else:
            # Which folder it finds at login was said when the folder was kept (or
            # could not be); nothing more is claimed here.
            _say("Done. It starts the next time you log in.")
    if companionlock.running():
        if companionlock.quitting():
            _say(companionlock.STILL_QUITTING)
        else:
            _say("The companion is already running.")
    elif _setup_ask("Start the companion now?", default=True):
        try:
            _start_companion(loginitem.command(), inst.root)
        except (BattlehonedError, OSError) as exc:
            _say_prose(f"It could not be started: {exc}. `battlehoned companion --tray` starts it.")
        else:
            _say("Started. Look for its icon.")
    if result.waiting or result.no_realm:
        _say("")
        _say_prose(
            "One thing is left: play each new character for a few minutes with the Battlehoned addon on, "
            "fight something, then log out. battlehoned then learns its realm, and the companion "
            "sends everything you chose by itself once the game is closed."
        )


@app.command(short_help="Set up everything in one go: the game, the addon, the site.")
@_handled
def setup(
    code: Annotated[
        str | None,
        typer.Argument(
            metavar="[LINE]",
            help="The setup line the site shows (wls1....). Without it, it is asked for, "
            "hidden, so it stays out of your shell history; if this computer is already "
            "connected, that step is skipped.",
        ),
    ] = None,
    account: AccountOpt = None,
    root: RootOpt = None,
    flavor: FlavorOpt = None,
) -> None:
    """Do the whole setup with plain questions: find the game, put the
    Battlehoned addon in it, connect this computer to the site with the setup line,
    choose your characters and send the first batch, then offer to start the
    companion now and at login. Each step runs only when it is needed, so run
    it again at any time and it goes on from where it stopped.

    The questions are the ones `battlehoned addon install lab` and `battlehoned sync
    setup` ask: the game must be closed to install the addon, the addon is
    saved first and `battlehoned undo` puts it back, the site is named and agreed
    to before anything goes to it, and nothing about a character is sent
    without your yes. A character you have not yet played with the Battlehoned
    addon on is opted in too, and its data goes after you play it once and log
    out. A game folder outside the usual places, once found, is kept in
    battlehoned's own settings (never in the game), so every command and the
    companion find it later; `--root` changes it. A second companion exits
    at once, so starting it twice is safe. The login entry needs the optional extra battlehoned[tray]; without it
    the one command that adds it is printed. The crew book is never part of
    it.
    """
    _say("Step 1 of 4: the game")
    inst, _found = _setup_find_game(root)
    chosen = _setup_choose_flavor(inst, flavor)
    _say(f"Found the game at {_safe(str(chosen.path))}.")
    _say("")
    _say("Step 2 of 4: the Battlehoned addon")
    if not _setup_addon(inst, chosen):
        raise typer.Exit(1)
    _say("")
    _say("Step 3 of 4: connect to the site, choose your characters, first send")
    try:
        result = _sync_setup_run(
            code, account, inst.root, chosen.folder, include_waiting=True, go_on_if_declined=True
        )
    except sync.SyncUnavailableError as exc:
        _say_prose(
            f"The site could not be reached ({exc}). Nothing was sent. Check this computer's "
            "internet connection and run battlehoned setup again. If it says the address could not "
            "be found, copy a new setup command from My account on the site."
        )
        raise typer.Exit(1) from exc
    if result.declined:
        _say_prose(
            "Nothing was sent. Run battlehoned setup again and it goes on from here: it will not ask "
            "about the site or the addon again."
        )
        if not sync.read_state().shown:
            return  # the companion starts once the first send has been agreed to
    _say("")
    _say("Step 4 of 4: the companion")
    _setup_companion(result, inst)
