"""M26-47: a scan of many addons is split over forked processes; the result
is the one a scan in this process gives, in the same order. Constructed
addon folders (third-party Lua is never a fixture here), built in `tmp_path`."""

from __future__ import annotations

import threading
from pathlib import Path
from typing import Any

import pytest
from test_addonhealth import DOCS, _install

from wowlab_core import addonhealth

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
    assert addonhealth._scan_workers(1000) == addonhealth._PARALLEL_MAX_WORKERS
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
