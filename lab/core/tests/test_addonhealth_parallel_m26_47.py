"""M26-47: a scan of many addons is split over forked processes; the result
is the one a scan in this process gives, in the same order. Constructed
addon folders (third-party Lua is never a fixture here), built in `tmp_path`."""

from __future__ import annotations

import multiprocessing
import threading
from pathlib import Path
from typing import Any

import pytest
from test_addonhealth import DOCS, _install

from battlehoned import addonhealth

# The product forks its scan workers and runs the scan in this process where
# there is no fork (Windows, `_scan_workers` gives 1). So the tests of the
# forked split have nothing to run there (M30-11).
_FORK = "fork" in multiprocessing.get_all_start_methods()
needs_fork = pytest.mark.skipif(
    not _FORK, reason="the scan is split only where a worker can be forked"
)

LUA = b"""local x = loadstring("return 1")
function Frame_OnUpdate(self, elapsed)
  for i = 1, 10 do C_Foo.Bar(i) end
end
Frame:SetScript("OnUpdate", Frame_OnUpdate)
Leaked = 1
C_Foo.Missing()
"""


def _addons(tmp_path: Path, count: int) -> tuple[Any, Any]:
    files = {
        f"Addon{n:02d}": {
            f"Addon{n:02d}.toc": b"## Interface: 11500\nMain.lua\nGone.lua\n",
            "Main.lua": LUA * (n + 1),
            "Lib/More.lua": b"Other" + str(n).encode() + b" = 1\n",
        }
        for n in range(count)
    }
    lay = _install(tmp_path, files)
    return lay, lay.addons()


API = addonhealth.ApiCheck(
    state="not_read", version=None, namespaces=0, functions=0, files=0, unread_files=0, reason="x"
)


@needs_fork
@pytest.mark.filterwarnings("ignore::DeprecationWarning")  # pytest runs threads of its own
def test_split_over_processes_it_is_the_same_scan_in_the_same_order_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    lay, addons = _addons(tmp_path, 12)
    monkeypatch.setattr(addonhealth, "_scan_workers", lambda count: 1)
    serial = addonhealth.scan_addons(lay, addons, DOCS, API)
    used: list[int] = []
    real = addonhealth.ProcessPoolExecutor

    def spy(*args: Any, **kwargs: Any) -> Any:
        used.append(kwargs["max_workers"])
        return real(*args, **kwargs)

    monkeypatch.setattr(addonhealth, "_scan_workers", lambda count: 3)
    monkeypatch.setattr(addonhealth, "ProcessPoolExecutor", spy)
    split = addonhealth.scan_addons(lay, addons, DOCS, API)
    assert used == [3]
    assert split.model_dump(mode="json") == serial.model_dump(mode="json")
    assert [a.name for a in split.addons] == [a.name for a in addons]
    assert sum(a.files_scanned for a in split.addons) == 24
    assert addonhealth._SHARED is None


def test_few_addons_or_a_threaded_process_scan_in_this_process_constructed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    assert addonhealth._scan_workers(addonhealth._PARALLEL_MIN_ADDONS - 1) == 1
    monkeypatch.setattr(addonhealth.os, "cpu_count", lambda: 16)
    monkeypatch.setattr(addonhealth.threading, "active_count", lambda: 1)
    assert addonhealth._scan_workers(1000) == (addonhealth._PARALLEL_MAX_WORKERS if _FORK else 1)
    monkeypatch.undo()
    monkeypatch.setattr(addonhealth.os, "cpu_count", lambda: 16)
    stop = threading.Event()
    other = threading.Thread(target=stop.wait)
    other.start()
    try:
        assert addonhealth._scan_workers(1000) == 1
    finally:
        stop.set()
        other.join()
    monkeypatch.setattr(addonhealth.os, "cpu_count", lambda: 1)
    assert addonhealth._scan_workers(1000) == 1


_PARENT = """
import os, sys, threading, time
sys.path.insert(0, {tests!r})
import psutil
from test_addonhealth import _install
from battlehoned import addonhealth
from pathlib import Path

lay = _install(Path({tmp!r}), {{
    f"A{{n}}": {{f"A{{n}}.toc": b"## Interface: 11500\\n", "M.lua": b"x = 1\\n"}} for n in range(10)
}})
addonhealth._scan_workers = lambda count: 2
addonhealth.scan_addon = lambda *a, **k: time.sleep(600)  # forked workers inherit it
def report():
    time.sleep(2)
    print(",".join(str(c.pid) for c in psutil.Process().children()), flush=True)
threading.Thread(target=report, daemon=True).start()
api = addonhealth.ApiCheck(state="not_read", version=None, namespaces=0, functions=0,
                           files=0, unread_files=0, reason="x")
addonhealth.scan_addons(lay, lay.addons(), None, api)
"""


@needs_fork
def test_workers_end_when_the_parent_is_killed_constructed(tmp_path: Path) -> None:
    import os
    import signal
    import subprocess
    import sys
    import time

    import psutil

    code = _PARENT.format(tests=str(Path(__file__).parent), tmp=str(tmp_path))
    parent = subprocess.Popen(
        [sys.executable, "-c", code], stdout=subprocess.PIPE, text=True, env=dict(os.environ)
    )
    assert parent.stdout is not None
    pids = [int(p) for p in parent.stdout.readline().split(",") if p]
    try:
        assert len(pids) == 2
        os.kill(parent.pid, signal.SIGKILL)
        parent.wait(timeout=10)
        deadline = time.monotonic() + 15
        while time.monotonic() < deadline and any(psutil.pid_exists(p) for p in pids):
            time.sleep(0.2)
        left = [p for p in pids if psutil.pid_exists(p)]
        assert not left, f"workers still alive: {left}"
    finally:
        for p in pids:
            if psutil.pid_exists(p):
                os.kill(p, signal.SIGKILL)
        if parent.poll() is None:
            parent.kill()
