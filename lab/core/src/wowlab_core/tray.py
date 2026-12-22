"""The companion's tray or menu-bar icon (M26-40, ADR-0053): a front end
over `Companion.controls()` and nothing else.

Four entries: Pause or Resume, Sync now, Open the site (only when the web
address is known), Quit. The loop, its
consent gates and its requests are `wowlab_core.companion`'s and the CLI's;
this module opens no socket, makes no request and reads and writes no file.

The library (`pystray`, with `Pillow` for the icon image) is the optional
extra `wowlab[tray]`, imported only by `load`. macOS and Windows.

Threads. macOS draws only from the main thread, so the icon's event loop
runs there, the companion loop runs on a worker, and every change to the
icon is posted back to the main thread. Windows delivers Control-C only to a
main thread that is running Python, so there the icon runs on its own thread
and the companion loop stays on the main one.
"""

from __future__ import annotations

import importlib
import signal
import sys
import threading
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from wowlab_core.companion import Companion
from wowlab_core.errors import WowlabError

TITLE = "wowlab companion"
# Seconds Windows gets to show the icon before the start counts as failed.
READY_WAIT = 10.0
INSTALL_HINT = (
    "the tray icon needs the optional extra wowlab[tray]: install it with "
    '`uv tool install --python 3.12 "wowlab[tray]"`, '
    "or run `wowlab companion` without --tray"
)
_PLATFORMS = ("darwin", "win32")


class TrayUnavailableError(WowlabError):
    """No tray icon here: the wrong system, or the extra is not installed."""


@dataclass(frozen=True)
class Libraries:
    """The imported tray libraries. `post` and `mach_signals` are macOS only:
    run a call on the main thread, and handle a signal inside its loop."""

    pystray: Any
    image: Any
    draw: Any
    post: Callable[..., None] | None = None
    mach_signals: Any = None


def _platform() -> str:
    return sys.platform


def supported() -> bool:
    """Whether this system can show a tray icon at all (macOS and Windows)."""
    return _platform() in _PLATFORMS


def load() -> Libraries:
    """Import the tray libraries, or say why there is no tray."""
    platform = _platform()
    if platform not in _PLATFORMS:
        raise TrayUnavailableError(
            "the tray icon is for macOS and Windows; run `wowlab companion` without --tray"
        )
    try:
        pystray = importlib.import_module("pystray")
        image = importlib.import_module("PIL.Image")
        draw = importlib.import_module("PIL.ImageDraw")
        if platform != "darwin":
            return Libraries(pystray, image, draw)
        return Libraries(
            pystray,
            image,
            draw,
            post=importlib.import_module("PyObjCTools.AppHelper").callAfter,
            mach_signals=importlib.import_module("PyObjCTools.MachSignals"),
        )
    except ImportError as exc:
        raise TrayUnavailableError(INSTALL_HINT) from exc


def _picture(libs: Libraries) -> Any:
    """The icon, drawn here: a gold disc with a W. No shipped or game art."""
    picture = libs.image.new("RGBA", (64, 64), (0, 0, 0, 0))
    pen = libs.draw.Draw(picture)
    pen.ellipse((2, 2, 61, 61), fill=(201, 162, 39, 255))
    pen.line([(14, 20), (23, 45), (32, 27), (41, 45), (50, 20)], fill=(24, 20, 12, 255), width=6)
    return picture


def run(loop: Companion, libs: Libraries) -> None:
    """Show the icon and run `loop` until Quit, Control-C or the loop's own
    stop. The icon is gone when this returns."""
    controls = loop.controls()
    shown: list[bool] = []  # the state the menu's first entry was last drawn for

    def paused_label(_item: object) -> str:
        shown[:] = [loop.paused()]
        return "Resume" if shown[0] else "Pause"

    def does(action: Callable[[], None]) -> Callable[[object, object], None]:
        def clicked(_icon: object, _item: object) -> None:
            try:
                action()
            except (OSError, ValueError, WowlabError) as exc:
                loop.say("The tray could not do that: {}", exc)

        return clicked

    def pause_or_resume() -> None:
        # What the entry said when it was clicked, not what the state is now:
        # "Pause" never resumes after `wowlab sync pause` in a terminal.
        (controls.resume if shown == [True] else controls.pause)()

    status_shown: list[str] = []

    def status_label(_item: object) -> str:
        status_shown[:] = [loop.status() if loop.status is not None else ""]
        return status_shown[0]

    pystray = libs.pystray
    icon = pystray.Icon(
        "wowlab",
        _picture(libs),
        TITLE,
        pystray.Menu(
            *([] if loop.status is None else [pystray.MenuItem(status_label, None, enabled=False)]),
            pystray.MenuItem(paused_label, does(pause_or_resume)),
            pystray.MenuItem("Sync now", does(controls.sync_now)),
            *(
                []
                if controls.open_site is None
                else [pystray.MenuItem("Open the site", does(controls.open_site))]
            ),
            pystray.MenuItem("Quit", does(controls.quit)),
        ),
    )

    sleep = loop.sleep

    def redraw_then_sleep(seconds: float) -> None:
        # Pause may have changed in a terminal; the menu is not rebuilt when
        # it is opened.
        stale = loop.status is not None and status_shown != [loop.status()]
        if shown != [loop.paused()] or stale:
            if libs.post is None:
                icon.update_menu()
            else:
                libs.post(icon.update_menu)
        sleep(seconds)

    loop.sleep = redraw_then_sleep
    if libs.post is None:
        _run_beside(loop, icon)
    else:
        _run_under(loop, icon, libs.post, libs.mach_signals)


def _run_beside(loop: Companion, icon: Any) -> None:
    """Windows: the icon on its own thread, the loop on this one."""
    ready = threading.Event()

    def show(_icon: object) -> None:
        icon.visible = True
        ready.set()

    icon.run_detached(setup=show)
    try:
        if not ready.wait(READY_WAIT):
            raise TrayUnavailableError("the tray icon did not appear; run without --tray")
        loop.run()
    finally:
        icon.stop()


def _run_under(loop: Companion, icon: Any, post: Callable[..., None], mach_signals: Any) -> None:
    """macOS: the icon's event loop on this (main) thread, the loop beside it."""
    failed: list[BaseException] = []
    armed = threading.Event()  # our Control-C handler is in place

    def show() -> None:
        # pystray's own Control-C handler ends the process at once, which
        # would cut a pass off; end the loop after it instead.
        mach_signals.signal(signal.SIGINT, lambda *_: loop.quit())
        try:
            icon.visible = True
        except Exception as exc:  # the main loop would only log it
            failed.append(exc)
            loop.quit()
        armed.set()

    def work(_icon: object) -> None:
        post(show)
        try:
            # No pass starts while pystray's handler is still the one in place.
            while not armed.wait(0.1):
                if loop.stopped:
                    return
            loop.run()
        except BaseException as exc:  # raised again on the main thread
            failed.append(exc)
        finally:
            post(icon.stop)

    try:
        icon.run(setup=work)
    finally:
        ended = loop.stopped
        loop.quit()
    if failed:
        raise failed[0]
    if not ended:
        # pystray logs an error in the macOS event loop and returns.
        raise TrayUnavailableError("the tray icon stopped unexpectedly; run without --tray")
