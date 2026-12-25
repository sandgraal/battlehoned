# ruff: noqa: F811
"""The companion's tray icon (M26-40, ADR-0053): `battlehoned.tray` and
`battlehoned companion --tray`, with the tray library faked (CI cannot show a tray)
and the site a mocked transport.

Constructed: the fake library keeps what was put on the icon and runs the
macOS or Windows threading the module asks of it; a script clicks the menu."""

from __future__ import annotations

import ast
import queue
import signal
import socket
import sys
import threading
import types
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from test_cli_sync import (  # noqa: F401  (the autouse fixtures and helpers)
    Site,
    constructed_match,
    ingests,
    login,
    matches,
    opt_in,
    root,
    run,
    site,
    user_data,
)
from test_companion import run_companion

from battlehoned import companion, sync, tray

pytestmark = pytest.mark.filterwarnings("ignore")

PLATFORMS = ["darwin", "win32"]


class Item:
    def __init__(self, text: Any, action: Callable[[Any, Any], None]) -> None:
        self._text = text
        self.action = action

    @property
    def text(self) -> str:
        return str(self._text(self) if callable(self._text) else self._text)


class Icon:
    """What `tray` uses of `pystray.Icon`. `script` plays the player: it runs
    on its own thread once the icon shows, and clicks entries."""

    last: Icon | None = None
    script: Callable[[Icon], None]
    before_loop: Callable[[], object]

    def __init__(self, name: str, image: Any, title: str, menu: tuple[Item, ...]) -> None:
        Icon.last = self
        self.title, self.items = title, menu
        self.drawn: list[str] = []
        self.stopped = False
        self.shown = False
        self.main: queue.Queue[Callable[[], None] | None] = queue.Queue()
        self.threads: list[threading.Thread] = []
        self.failures: list[BaseException] = []

    @property
    def visible(self) -> bool:
        return self.shown

    @visible.setter
    def visible(self, value: bool) -> None:
        assert value
        self.update_menu()
        self.shown = True
        self._start(self._play)

    def _play(self) -> None:
        try:
            Icon.script(self)
        except BaseException as exc:
            self.failures.append(exc)
            self.click("Quit")

    def _start(self, target: Callable[..., None], *args: Any) -> None:
        thread = threading.Thread(target=target, args=args, daemon=True)
        self.threads.append(thread)
        thread.start()

    def update_menu(self) -> None:
        self.drawn = [i.text for i in self.items]

    def click(self, label: str) -> None:
        [item] = [i for i, text in zip(self.items, self.drawn, strict=True) if text == label]
        item.action(self, item)
        self.update_menu()

    def run(self, setup: Callable[[Icon], None]) -> None:  # macOS
        self._start(setup, self)
        Icon.before_loop()
        while (call := self.main.get(timeout=20)) is not None:
            call()

    def run_detached(self, setup: Callable[[Icon], None]) -> None:  # Windows
        self._start(setup, self)

    def stop(self) -> None:
        self.stopped = True
        self.main.put(None)


class Mach:
    def __init__(self) -> None:
        self.handlers: dict[int, Callable[..., None]] = {}

    def signal(self, number: int, handler: Callable[..., None]) -> None:
        self.handlers[number] = handler


class Pen:
    def __init__(self, _image: Any) -> None:
        pass

    def ellipse(self, *_a: Any, **_k: Any) -> None:
        pass

    def line(self, *_a: Any, **_k: Any) -> None:
        pass


def _module(monkeypatch: pytest.MonkeyPatch, name: str, **members: Any) -> None:
    mod = types.ModuleType(name)
    mod.__dict__.update(members)
    monkeypatch.setitem(sys.modules, name, mod)


def _post(call: Callable[[], None]) -> None:
    assert Icon.last is not None
    Icon.last.main.put(call)


@pytest.fixture(params=PLATFORMS)
def fake(request: pytest.FixtureRequest, monkeypatch: pytest.MonkeyPatch) -> Mach:
    mach = Mach()
    monkeypatch.setattr(tray, "_platform", lambda: request.param)
    _module(monkeypatch, "pystray", Icon=Icon, Menu=lambda *items: items, MenuItem=Item)
    _module(monkeypatch, "PIL")
    _module(monkeypatch, "PIL.Image", new=lambda *_a: object())
    _module(monkeypatch, "PIL.ImageDraw", Draw=Pen)
    _module(monkeypatch, "PyObjCTools")
    _module(monkeypatch, "PyObjCTools.AppHelper", callAfter=_post)
    _module(monkeypatch, "PyObjCTools.MachSignals", signal=mach.signal)
    Icon.last = None
    Icon.before_loop = lambda: None
    Icon.script = lambda icon: icon.click("Quit")
    return mach


def until(condition: Callable[[], object]) -> None:
    pause = threading.Event()
    for _ in range(2000):
        if condition():
            return
        pause.wait(0.005)
    raise AssertionError("never happened")


class Loop:
    """A real `Companion` over fakes, with its passes and words recorded."""

    def __init__(self) -> None:
        self.state = {"paused": False}
        self.passes: list[str] = []
        self.said: list[str] = []
        self.opened: list[str] = []
        self.companion = companion.Companion(
            watched=lambda: (("log", 1, 1),),
            sync_pass=self._pass,
            paused=lambda: self.state["paused"],
            set_paused=lambda p: self.state.update(paused=p),
            say=lambda line, *values: self.said.append(line.format(*values)),
            open_site=lambda: self.opened.append("site"),
            poll=0.005,
        )

    def _pass(self) -> companion.PassResult:
        self.passes.append("pass")
        return companion.PassResult()


def finished() -> Icon:
    """The last icon, once its threads ended; a script's failure is raised."""
    icon = Icon.last
    assert icon is not None
    for thread in icon.threads:
        thread.join(timeout=10)
        assert not thread.is_alive()
    if icon.failures:
        raise icon.failures[0]
    assert icon.stopped
    return icon


def show(loop: Loop) -> Icon:
    tray.run(loop.companion, tray.load())
    assert loop.companion.stopped
    return finished()


def test_the_menu_is_the_four_controls_constructed(fake: Mach) -> None:
    loop = Loop()

    def script(icon: Icon) -> None:
        assert icon.drawn == ["Pause", "Sync now", "Open the site", "Quit"]
        assert icon.title == "battlehoned companion"
        until(lambda: loop.passes)
        icon.click("Sync now")
        until(lambda: len(loop.passes) == 2)
        icon.click("Open the site")
        icon.click("Pause")
        assert loop.state["paused"] and icon.drawn[0] == "Resume"
        icon.click("Sync now")
        until(lambda: "Paused: resume before syncing." in loop.said)
        assert len(loop.passes) == 2
        icon.click("Resume")
        assert not loop.state["paused"] and icon.drawn[0] == "Pause"
        icon.click("Quit")

    Icon.script = script
    show(loop)
    assert loop.opened == ["site"]


def test_a_pause_made_in_a_terminal_redraws_the_entry_constructed(fake: Mach) -> None:
    loop = Loop()

    def script(icon: Icon) -> None:
        loop.state["paused"] = True
        until(lambda: icon.drawn[0] == "Resume")
        loop.state["paused"] = False
        until(lambda: icon.drawn[0] == "Pause")
        icon.click("Quit")

    Icon.script = script
    show(loop)


def test_an_entry_drawn_as_pause_never_resumes_constructed(fake: Mach) -> None:
    loop = Loop()

    def script(icon: Icon) -> None:
        item = icon.items[0]
        # A terminal pauses just before the click, and the entry still says Pause.
        loop.companion.paused = lambda: False
        loop.state["paused"] = True
        item.action(icon, item)
        assert loop.state["paused"]
        icon.click("Quit")

    Icon.script = script
    show(loop)


def test_a_control_that_fails_is_said_and_the_loop_goes_on_constructed(fake: Mach) -> None:
    loop = Loop()

    def fail(_paused: bool) -> None:
        raise OSError("read-only")

    loop.companion.set_paused = fail

    def script(icon: Icon) -> None:
        icon.click("Pause")
        assert loop.said[-1] == "The tray could not do that: read-only"
        icon.click("Quit")

    Icon.script = script
    show(loop)


def test_the_loop_stopping_itself_removes_the_icon_constructed(fake: Mach) -> None:
    loop = Loop()
    loop.companion.sync_pass = lambda: companion.PassResult(message="Stopped.", stop=True)
    Icon.script = lambda _icon: None
    show(loop)
    assert "Stopped." in loop.said


def test_macos_handles_control_c_by_ending_the_loop_constructed(fake: Mach) -> None:
    loop = Loop()
    darwin = tray._platform() == "darwin"

    def script(icon: Icon) -> None:
        if darwin:
            until(lambda: signal.SIGINT in fake.handlers)
            fake.handlers[signal.SIGINT](signal.SIGINT)
        else:
            icon.click("Quit")

    Icon.script = script
    show(loop)
    assert bool(fake.handlers) is darwin


@pytest.mark.parametrize("fake", ["darwin"], indirect=True)
def test_macos_starts_no_pass_before_its_control_c_handler_is_in_constructed(
    fake: Mach,
) -> None:
    loop = Loop()
    early: list[tuple[int, int]] = []
    armed_at_pass: list[bool] = []
    inner = loop.companion.sync_pass

    def one() -> companion.PassResult:
        armed_at_pass.append(signal.SIGINT in fake.handlers)
        return inner()

    def slow_event_loop() -> None:
        threading.Event().wait(0.3)  # the worker is running; nothing posted has run
        early.append((len(loop.passes), len(fake.handlers)))

    def script(icon: Icon) -> None:
        until(lambda: loop.passes)
        icon.click("Quit")

    loop.companion.sync_pass = one
    Icon.before_loop = slow_event_loop
    Icon.script = script
    show(loop)
    assert early == [(0, 0)]
    assert armed_at_pass == [True]


@pytest.mark.parametrize("fake", ["darwin"], indirect=True)
@pytest.mark.parametrize("shown", [True, False])
def test_macos_event_loop_returning_by_itself_is_an_error_constructed(
    fake: Mach, shown: bool, monkeypatch: pytest.MonkeyPatch
) -> None:
    loop = Loop()

    def die(icon: Icon) -> None:
        until(lambda: loop.passes)
        icon.main.put(None)  # pystray caught an error in NSApp.run and returned

    def run_nothing(icon: Icon, setup: Callable[[Icon], None]) -> None:
        icon._start(setup, icon)  # and return before anything posted has run

    if shown:
        Icon.script = die
    else:
        monkeypatch.setattr(Icon, "run", run_nothing)
    with pytest.raises(tray.TrayUnavailableError, match="stopped unexpectedly"):
        tray.run(loop.companion, tray.load())
    assert loop.companion.stopped
    assert Icon.last is not None
    for thread in Icon.last.threads:
        thread.join(timeout=10)
        assert not thread.is_alive()
    assert bool(loop.passes) is shown


@pytest.mark.parametrize("platform", PLATFORMS)
def test_without_the_extra_it_says_how_to_install_it_constructed(
    platform: str, monkeypatch: pytest.MonkeyPatch, site: Site
) -> None:
    monkeypatch.setattr(tray, "_platform", lambda: platform)
    monkeypatch.setitem(sys.modules, "pystray", None)
    result = run_companion("--tray")
    assert result.exit_code == 1
    said = " ".join(result.output.split())
    assert 'uv tool install --python 3.12 "battlehoned[tray]"' in said
    assert site.requests == []


def test_linux_keeps_the_headless_companion_constructed(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(tray, "_platform", lambda: "linux")
    result = run_companion("--tray")
    assert result.exit_code == 1
    assert "macOS and Windows" in result.output


def test_a_login_waiting_for_its_yes_runs_idle_with_an_icon_and_sends_nothing_constructed(
    fake: Mach, site: Site
) -> None:
    login()

    def script(icon: Icon) -> None:
        icon.click("Quit")

    Icon.script = script
    result = run_companion("--tray")
    assert result.exit_code == 0, result.output
    finished()
    assert Icon.last is not None and ingests(site) == []


def test_the_icon_says_what_was_last_sent_in_its_hover_text_constructed(
    fake: Mach, site: Site
) -> None:
    login()
    sync.save_state(sync.read_state().model_copy(update={"shown": True, "paused": True}))
    titles: list[str] = []

    def script(icon: Icon) -> None:
        until(lambda: "Nothing sent yet" in icon.title)
        titles.append(icon.title)
        icon.click("Quit")

    Icon.script = script
    result = run_companion("--tray")
    assert result.exit_code == 0, result.output
    finished()
    assert titles and titles[0].endswith("Nothing sent yet")


def test_the_tray_sends_what_the_loop_sends_and_nothing_while_paused_constructed(
    fake: Mach, site: Site, matches: list[Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    login()
    opt_in("--on", "matches")
    web = "https://web.example.org"
    sync.save_site(None, None, web)
    sync.save_state(sync.read_state().model_copy(update={"shown": True, "paused": True}))
    matches.append(constructed_match("final"))
    opened: list[str] = []
    monkeypatch.setattr("webbrowser.open_new_tab", opened.append)

    def script(icon: Icon) -> None:
        assert icon.drawn[0] == "Resume"
        icon.click("Sync now")
        icon.click("Open the site")
        assert ingests(site) == []
        icon.click("Resume")
        until(lambda: ingests(site))
        assert not sync.read_state().paused
        icon.click("Quit")

    Icon.script = script
    result = run_companion("--tray")
    assert result.exit_code == 0, result.output
    finished()
    assert opened == [web]


def test_without_a_web_address_the_icon_has_no_open_the_site_constructed(
    fake: Mach, site: Site
) -> None:
    login()
    sync.save_state(sync.read_state().model_copy(update={"shown": True, "paused": True}))
    drawn: list[str] = []

    def script(icon: Icon) -> None:
        drawn.extend(icon.drawn)
        icon.click("Quit")

    Icon.script = script
    result = run_companion("--tray")
    assert result.exit_code == 0, result.output
    finished()
    assert drawn == ["Resume", "Sync now", "Quit"]
    assert "has no Open the site" in " ".join(result.output.split())


def test_the_tray_opens_no_socket_constructed(fake: Mach, monkeypatch: pytest.MonkeyPatch) -> None:
    def refuse(*_a: object, **_k: object) -> None:
        raise AssertionError("a socket was made")

    monkeypatch.setattr(socket, "socket", refuse)
    loop = Loop()

    def script(icon: Icon) -> None:
        for label in ("Sync now", "Open the site", "Pause", "Resume", "Quit"):
            icon.click(label)

    Icon.script = script
    show(loop)


def test_the_module_imports_no_network_ffi_or_tray_library_up_front() -> None:
    tree = ast.parse(Path(tray.__file__).read_text(encoding="utf-8"))
    named: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            named.update(a.name.split(".")[0] for a in node.names)
        elif isinstance(node, ast.ImportFrom):
            named.add(str(node.module).split(".")[0])
    assert named == {
        "__future__",
        "importlib",
        "signal",
        "sys",
        "threading",
        "collections",
        "dataclasses",
        "typing",
        "battlehoned",
    }


# ─── Quit is seen at once (M31-26) ───────────────────────────────────────────

QUIT_LINE = "Quitting: the companion finishes the step it is on, then closes."


def _busy(loop: Loop) -> tuple[threading.Event, threading.Event]:
    """A pass that runs until the test lets it end: a report build."""
    began, release = threading.Event(), threading.Event()

    def one() -> companion.PassResult:
        began.set()
        release.wait(10)
        loop.passes.append("pass")
        return companion.PassResult()

    loop.companion.sync_pass = one
    return began, release


def test_a_quit_during_a_long_pass_is_seen_at_once_constructed(fake: Mach) -> None:
    loop = Loop()
    began, release = _busy(loop)

    def script(icon: Icon) -> None:
        assert began.wait(10)
        icon.click("Quit")
        # The pass is still running, and the player has been told.
        assert loop.passes == []
        assert loop.said == [QUIT_LINE]
        assert icon.title == "battlehoned companion: quitting after this step"
        assert icon.drawn[-1] == "Quitting after this step"
        icon.click("Quitting after this step")
        assert loop.said == [QUIT_LINE]
        release.set()

    Icon.script = script
    show(loop)
    assert loop.passes == ["pass"]


def test_a_later_status_does_not_replace_the_quitting_words_constructed(fake: Mach) -> None:
    loop = Loop()
    loop.companion.status = lambda: "Nothing sent yet"
    began, release = _busy(loop)

    def script(icon: Icon) -> None:
        assert began.wait(10)
        icon.click("Quit")
        release.set()

    Icon.script = script
    assert show(loop).title == "battlehoned companion: quitting after this step"


@pytest.mark.parametrize("fake", ["darwin"], indirect=True)
def test_macos_control_c_during_a_long_pass_says_the_same_constructed(fake: Mach) -> None:
    loop = Loop()
    began, release = _busy(loop)

    def script(icon: Icon) -> None:
        assert began.wait(10)
        _post(lambda: fake.handlers[signal.SIGINT](signal.SIGINT))  # on the main thread
        until(lambda: icon.drawn[-1] == "Quitting after this step")
        assert loop.said == [QUIT_LINE] and loop.passes == []
        release.set()

    Icon.script = script
    show(loop)


@pytest.mark.parametrize("fake", ["darwin"], indirect=True)
def test_macos_hover_text_is_set_on_the_main_thread_constructed(
    fake: Mach, monkeypatch: pytest.MonkeyPatch
) -> None:
    loop = Loop()
    loop.companion.status = lambda: "Nothing sent yet"
    on: list[threading.Thread] = []

    def put(icon: Icon, value: str) -> None:
        if icon.__dict__.get("shown") and "Nothing sent" in value:
            on.append(threading.current_thread())
        icon.__dict__["hover"] = value

    monkeypatch.setattr(Icon, "title", property(lambda i: i.__dict__["hover"], put), raising=False)

    def script(icon: Icon) -> None:
        until(lambda: on)
        icon.click("Quit")

    Icon.script = script
    show(loop)
    assert set(on) == {threading.main_thread()}
