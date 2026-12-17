"""`scripts/check_fonts.py`, the hand-run check of the site's pinned fonts
(ADR-0035, M16-51). Moved here from the removed `test_ui_fonts.py` (ADR-0055):
the pins themselves are held by `web/tests/unit/assets.test.ts`.

CONSTRUCTED inputs only: the network is never asked (`_fetch` is replaced),
and the folders are under `tmp_path`.
"""

from __future__ import annotations

import hashlib
import importlib.util
from pathlib import Path
from types import ModuleType

import pytest

ROOT = Path(__file__).resolve().parents[2]


def _module() -> ModuleType:
    spec = importlib.util.spec_from_file_location(
        "check_fonts", ROOT / "scripts" / "check_fonts.py"
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_the_pins_name_the_site_folder_and_the_two_sources() -> None:
    module = _module()
    assert module.FONTS == ROOT / "web" / "public" / "fonts"
    assert len(module.PINS) == 11
    for pin in module.PINS:
        assert pin.url.startswith(
            ("https://fonts.gstatic.com/s/", "https://raw.githubusercontent.com/google/fonts/")
        )
        assert (module.FONTS / pin.name).is_file(), pin.name


def test_the_check_compares_source_pin_and_folder_constructed() -> None:
    module = _module()
    body = b"constructed font bytes"
    pin = module.Pin(
        "a.woff2", "https://example.invalid/a", len(body), hashlib.sha256(body).hexdigest()
    )
    assert module.check(pin, body, body) == []
    assert len(module.check(pin, body + b"x", body + b"x")) == 1
    assert len(module.check(pin, body, None)) == 1
    assert len(module.check(pin, body, body[:-1])) == 1


def _main_with(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, stray: bool) -> int:
    """`main` over constructed pins, a served copy of each, and a folder that
    holds them, a README and (optionally) one stray file."""
    module = _module()
    body = b"constructed font bytes"
    pins = tuple(
        module.Pin(
            name, f"https://example.invalid/{name}", len(body), hashlib.sha256(body).hexdigest()
        )
        for name in ("a.woff2", "OFL-A.txt")
    )
    for pin in pins:
        (tmp_path / pin.name).write_bytes(body)
    (tmp_path / "README.md").write_text("notes\n", encoding="utf-8")
    if stray:
        (tmp_path / "extra.woff2").write_bytes(body)
    monkeypatch.setattr(module, "PINS", pins)
    monkeypatch.setattr(module, "FONTS", tmp_path)
    monkeypatch.setattr(module, "_fetch", lambda url: body)
    return int(module.main([]))


def test_a_folder_of_the_pins_and_its_readme_passes_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert _main_with(tmp_path, monkeypatch, stray=False) == 0


def test_a_folder_with_a_stray_file_fails_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert _main_with(tmp_path, monkeypatch, stray=True) == 1
