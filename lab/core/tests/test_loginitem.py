"""`battlehoned companion login on|off|show` (M26-41, ADR-0053 decision 4).

Every test runs on a temporary home folder and a fake registry: the real
`~/Library/LaunchAgents` and registry are never read or written.
"""

from __future__ import annotations

import os
import plistlib
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from typer.testing import CliRunner

from battlehoned import cli, companion, loginitem, snapshot, sync, tray


class FakeRegistry:
    """The parts of `winreg` the module uses, over a dict."""

    HKEY_CURRENT_USER = "HKCU"
    KEY_SET_VALUE = 2
    KEY_QUERY_VALUE = 1
    REG_SZ = 1

    def __init__(self) -> None:
        self.keys: dict[tuple[str, str], dict[str, tuple[str, int]]] = {}

    def _key(self, path: tuple[str, str]) -> Any:
        class Key:
            def __enter__(self) -> tuple[str, str]:
                return path

            def __exit__(self, *_exc: object) -> None:
                return None

        return Key()

    def CreateKeyEx(self, root: str, sub: str, _reserved: int, _access: int) -> Any:  # noqa: N802
        self.keys.setdefault((root, sub), {})
        return self._key((root, sub))

    def OpenKey(self, root: str, sub: str, _reserved: int, _access: int) -> Any:  # noqa: N802
        if (root, sub) not in self.keys:
            raise FileNotFoundError(sub)
        return self._key((root, sub))

    def SetValueEx(self, key: Any, name: str, _reserved: int, kind: int, value: str) -> None:  # noqa: N802
        self.keys[key][name] = (value, kind)

    def QueryValueEx(self, key: Any, name: str) -> tuple[str, int]:  # noqa: N802
        if name not in self.keys[key]:
            raise FileNotFoundError(name)
        return self.keys[key][name]

    def DeleteValue(self, key: Any, name: str) -> None:  # noqa: N802
        if name not in self.keys[key]:
            raise FileNotFoundError(name)
        del self.keys[key][name]


RUN = ("HKCU", r"Software\Microsoft\Windows\CurrentVersion\Run")


@pytest.fixture(autouse=True)
def world(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> SimpleNamespace:
    """A temporary home and data folder, a fake registry, and a fake tool."""
    home = tmp_path / "home"
    home.mkdir()
    registry = FakeRegistry()
    tool = tmp_path / "tool bin"
    tool.mkdir()
    for name in ("python", "battlehoned", "battlehoned.exe"):
        (tool / name).write_text("", encoding="utf-8")
    monkeypatch.setattr(Path, "home", classmethod(lambda _cls: home))
    monkeypatch.setattr(loginitem, "_winreg", lambda: registry)
    monkeypatch.setattr(loginitem, "_platform", lambda: "darwin")
    monkeypatch.setattr("sys.executable", str(tool / "python"))
    monkeypatch.setattr(snapshot, "user_data_dir", lambda: tmp_path / "data")
    monkeypatch.setattr(loginitem, "user_data_dir", lambda: tmp_path / "data")
    monkeypatch.delenv("BATTLEHONED_WOW_ROOT", raising=False)
    return SimpleNamespace(home=home, registry=registry, tool=tool, data=tmp_path / "data")


@pytest.fixture
def ready(monkeypatch: pytest.MonkeyPatch) -> None:
    """A computer on which `companion --tray` could run."""
    monkeypatch.setattr(tray, "load", lambda: None)
    monkeypatch.setattr(
        sync, "load_site", lambda: SimpleNamespace(host="example.test", url="https://example.test")
    )
    monkeypatch.setattr(sync, "read_device", lambda: "token")
    monkeypatch.setattr(
        sync,
        "read_state",
        lambda: SimpleNamespace(shown=True, paused=False, any_consent=lambda token: True),
    )


def run(*args: str) -> Any:
    return CliRunner().invoke(cli.app, ["companion", *args])


def plist(world: SimpleNamespace) -> Path:
    return world.home / "Library" / "LaunchAgents" / f"{loginitem.LABEL}.plist"


def test_off_by_default_and_showing_writes_nothing(world: SimpleNamespace) -> None:
    done = run("login", "show")
    assert done.exit_code == 0, done.output
    assert "Start at login: off." in done.output
    assert list(world.home.iterdir()) == []
    assert world.registry.keys == {}


@pytest.mark.usefixtures("ready")
def test_mac_on_writes_one_property_list_and_off_removes_it(world: SimpleNamespace) -> None:
    done = run("login", "on")
    assert done.exit_code == 0, done.output
    path = plist(world)
    assert [p for p in world.home.rglob("*") if p.is_file()] == [path]
    assert plistlib.loads(path.read_bytes()) == {
        "Label": loginitem.LABEL,
        "ProgramArguments": [str(world.tool / "battlehoned"), "companion", "--tray"],
        "RunAtLoad": True,
        "LimitLoadToSessionType": "Aqua",
    }
    assert world.registry.keys == {}
    assert run("login", "on").exit_code == 0  # again: replaced, not doubled
    assert "Start at login: on." in run("login", "show").output
    assert "Start at login is off." in run("login", "off").output
    assert not path.exists()
    assert "already off" in run("login", "off").output


@pytest.mark.usefixtures("ready")
def test_windows_on_sets_one_registry_value_and_off_deletes_it(
    world: SimpleNamespace, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(loginitem, "_platform", lambda: "win32")
    (world.tool / "pythonw.exe").write_text("", encoding="utf-8")
    world.registry.keys[RUN] = {"Another program": ("other.exe", 1)}
    done = run("login", "on")
    assert done.exit_code == 0, done.output
    # No console: the tool's pythonw.exe and the package's entry point (M30-11).
    line = f'"{world.tool / "pythonw.exe"}" -P -m battlehoned companion --tray'
    assert world.registry.keys[RUN] == {
        "Another program": ("other.exe", 1),
        loginitem.VALUE: (line, 1),
    }
    assert list(world.home.iterdir()) == []
    assert loginitem.current() == line
    assert run("login", "off").exit_code == 0
    assert world.registry.keys[RUN] == {"Another program": ("other.exe", 1)}
    assert "already off" in run("login", "off").output


@pytest.mark.usefixtures("ready")
def test_windows_without_pythonw_falls_back_to_the_console_script(
    world: SimpleNamespace, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(loginitem, "_platform", lambda: "win32")
    assert run("login", "on").exit_code == 0
    assert world.registry.keys[RUN][loginitem.VALUE] == (
        f'"{world.tool / "battlehoned.exe"}" companion --tray',
        1,
    )


@pytest.mark.usefixtures("ready")
def test_an_entry_in_the_old_form_is_shown_and_turned_off(
    world: SimpleNamespace, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(loginitem, "_platform", lambda: "win32")
    old = f'"{world.tool / "battlehoned.exe"}" companion --tray'
    world.registry.keys[RUN] = {loginitem.VALUE: (old, 1)}
    assert loginitem.current() == old
    assert "Start at login: on." in run("login", "show").output
    assert run("login", "off").exit_code == 0
    assert world.registry.keys[RUN] == {}


def test_windows_refuses_a_command_line_too_long_to_run(
    world: SimpleNamespace, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(loginitem, "_platform", lambda: "win32")
    monkeypatch.setattr(loginitem, "program", lambda: Path("/" + "x" * 300))
    with pytest.raises(loginitem.LoginItemError, match="260"):
        loginitem.turn_on()
    assert world.registry.keys == {}


def test_no_tool_beside_python_writes_nothing(world: SimpleNamespace) -> None:
    (world.tool / "battlehoned").unlink()
    with pytest.raises(loginitem.LoginItemError, match="uv tool install"):
        loginitem.turn_on()
    assert not plist(world).exists()


def test_a_home_inside_an_install_is_refused(world: SimpleNamespace) -> None:
    (world.home / ".build.info").write_text("", encoding="utf-8")
    with pytest.raises(loginitem.BattlehonedError):
        loginitem.turn_on()
    assert not (world.home / "Library").exists()


def test_other_systems_are_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(loginitem, "_platform", lambda: "linux")
    done = run("login", "show")
    assert done.exit_code != 0
    assert "macOS and Windows" in done.output


def test_an_unreadable_property_list_is_reported(world: SimpleNamespace) -> None:
    plist(world).parent.mkdir(parents=True)
    plist(world).write_bytes(b"<?xml not a plist")  # constructed
    with pytest.raises(loginitem.LoginItemError):
        loginitem.current()


@pytest.mark.parametrize(
    ("missing", "words"),
    [("tray", "battlehoned[tray]"), ("login", "sync login"), ("shown", "battlehoned setup")],
)
@pytest.mark.usefixtures("ready")
def test_on_needs_what_the_login_run_needs(
    world: SimpleNamespace, monkeypatch: pytest.MonkeyPatch, missing: str, words: str
) -> None:
    def no_tray() -> None:
        raise tray.TrayUnavailableError(tray.INSTALL_HINT)

    if missing == "tray":
        monkeypatch.setattr(tray, "load", no_tray)
    elif missing == "login":
        monkeypatch.setattr(sync, "read_device", lambda: None)
    else:
        monkeypatch.setattr(
            sync,
            "read_state",
            lambda: SimpleNamespace(shown=False, any_consent=lambda token: False),
        )
    done = run("login", "on")
    assert done.exit_code != 0
    assert words in done.output
    assert not plist(world).exists()


def test_a_run_that_cannot_start_keeps_why_for_show(monkeypatch: pytest.MonkeyPatch) -> None:
    def no_tray() -> None:
        raise tray.TrayUnavailableError("no tray here")

    monkeypatch.setattr(tray, "load", no_tray)
    assert run("--tray").exit_code != 0
    assert "no tray here" in (loginitem.last_stop() or "")
    assert "no tray here" in run("login", "show").output


@pytest.mark.usefixtures("ready")
def test_a_companion_that_stops_itself_keeps_why_and_a_start_forgets_it(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    loginitem.note_stop("an older reason")

    def stops(loop: companion.Companion) -> None:
        assert loginitem.last_stop() is None  # forgotten at the start
        loop.sync_pass()

    monkeypatch.setattr(companion.Companion, "run", stops)
    monkeypatch.setattr(
        cli._cmd_companion,
        "_one_pass",
        lambda root, flavor: companion.PassResult(
            message="Stopped: {}", values=("login gone",), stop=True
        ),
    )
    done = run()
    assert done.exit_code == 0, done.output
    assert (loginitem.last_stop() or "").endswith("Stopped: login gone")


def test_the_note_replaces_a_link_and_never_writes_through_it(
    world: SimpleNamespace, tmp_path: Path
) -> None:
    other = tmp_path / "someone-elses.txt"
    other.write_text("keep", encoding="utf-8")
    note = world.data / "companion-stopped.txt"
    world.data.mkdir()
    try:
        note.symlink_to(other)
    except OSError:
        pytest.skip("this system cannot make a symlink")
    loginitem.note_stop("why")
    assert other.read_text(encoding="utf-8") == "keep"
    assert not note.is_symlink()
    assert (loginitem.last_stop() or "").endswith("why")


def test_a_temporary_file_that_was_already_there_is_left(world: SimpleNamespace) -> None:
    path = plist(world)
    path.parent.mkdir(parents=True)
    stale = path.with_name(f".{path.name}.{os.getpid()}.tmp")
    stale.write_bytes(b"not this run's")  # constructed
    with pytest.raises(loginitem.LoginItemError):
        loginitem.turn_on()
    assert stale.read_bytes() == b"not this run's"
    assert not path.exists()


@pytest.mark.parametrize("note_is_a_link_out", [False, True])
def test_a_data_folder_linked_into_an_install_is_left_alone(
    world: SimpleNamespace, tmp_path: Path, note_is_a_link_out: bool
) -> None:
    install = tmp_path / "install"  # constructed
    folder = install / "Interface"
    folder.mkdir(parents=True)
    (install / ".build.info").write_text("", encoding="utf-8")
    note = folder / "companion-stopped.txt"
    outside = tmp_path / "outside.txt"
    outside.write_text("keep", encoding="utf-8")
    try:
        world.data.symlink_to(folder, target_is_directory=True)
        if note_is_a_link_out:
            note.symlink_to(outside)
        else:
            note.write_text("theirs", encoding="utf-8")
    except OSError:
        pytest.skip("this system cannot make a symlink")
    before = sorted(p.name for p in folder.iterdir())
    loginitem.clear_stop()
    loginitem.note_stop("why")
    assert sorted(p.name for p in folder.iterdir()) == before
    assert note.is_symlink() == note_is_a_link_out
    assert note.read_text(encoding="utf-8") == ("keep" if note_is_a_link_out else "theirs")
