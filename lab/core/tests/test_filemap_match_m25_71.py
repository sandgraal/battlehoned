"""M25-71: the faster file-map match answers as the old one did.

`filemap._match` tries a `**` followed by fixed segments once, on the last
parts, instead of once per depth; `_segment` compiles each folded pattern
once; `install.is_link` no longer asks whether a regular file is a junction.
Each is checked here against the rule it replaced. The paths are constructed
(boundary tests of a pure function, labelled as such); the patterns are the
real ones of `filemap.toml`.
"""

from __future__ import annotations

import fnmatch
import os
import stat
from pathlib import Path

import pytest

from battlehoned import filemap, install


def _old_segment(pattern: str, name: str) -> bool:
    if pattern in (filemap._DIGITS, filemap._NAME, filemap._BATTLEHONED_TEMP, filemap._EXECUTABLE):
        return filemap._segment(pattern, name)
    return fnmatch.fnmatchcase(name.casefold(), pattern.casefold())


def _old_match(segments: tuple[str, ...], parts: tuple[str, ...]) -> bool:
    """`_match` as it was before M25-71: every depth tried for a `**`."""
    if not segments:
        return not parts
    head, rest = segments[0], segments[1:]
    if head == filemap._ANY_DEPTH:
        return any(_old_match(rest, parts[i:]) for i in range(len(parts) + 1))
    return bool(parts) and _old_segment(head, parts[0]) and _old_match(rest, parts[1:])


_PATHS_CONSTRUCTED: tuple[tuple[str, ...], ...] = (
    (),
    (".DS_Store",),
    ("Interface", "AddOns", "A", ".ds_store"),
    ("Interface", "AddOns", "A", "Libs", "._x.lua"),
    ("Interface", "AddOns", "A", "Thumbs.db", "inner"),
    ("WTF", "Account", "1234#1", "SavedVariables", "Foo.lua"),
    ("WTF", "Account", "1234#1", "Realm", "Char", "SavedVariables", "Foo.lua.bak"),
    ("WTF", "Config.wtf"),
    ("Logs", "WoWCombatLog-010125_120000.txt"),
    ("Screenshots", "WoWScrnShot_010125_120000.jpg"),
    ("Interface", "AddOns", "A", "A.toc"),
    ("Fonts", "x.ttf"),
    ("Cache", "WDB", "enUS", "creaturecache.wdb"),
    ("Errors", "Hang_Crash_2026.txt"),
    ("a", "b", "c", "d", "e", "f", "g"),
    ("desktop.ini",),
    ("DESKTOP.INI",),
)


def _patterns() -> list[str]:
    fm = filemap.load()
    found = {p for e in fm.entries for p in (*e.match, *e.exclude)}
    found |= {"**", "**/**", "a/**/c", "**/b/**", "**/*", "**/c/d", "a/**"}
    return sorted(found)


@pytest.mark.parametrize("parts", _PATHS_CONSTRUCTED, ids=lambda p: "/".join(p) or "root")
def test_match_constructed_answers_as_the_old_rule(parts: tuple[str, ...]) -> None:
    for pattern in _patterns():
        segments = filemap._segments(pattern)
        assert filemap._match(segments, parts) is _old_match(segments, parts), pattern


def test_every_entry_matches_as_before_constructed(monkeypatch: pytest.MonkeyPatch) -> None:
    entries = filemap.load().entries
    kinds = ("file", "dir", "any")
    now = {
        (e.id, p, k): e.matches(p, k) for e in entries for p in _PATHS_CONSTRUCTED for k in kinds
    }
    monkeypatch.setattr(filemap, "_match", _old_match)
    before = {
        (e.id, p, k): e.matches(p, k) for e in entries for p in _PATHS_CONSTRUCTED for k in kinds
    }
    assert now == before
    assert any(now.values())


def test_a_regular_file_is_never_asked_whether_it_is_a_junction(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Constructed: a junction is a folder, so `is_link` answers a regular
    file from its `lstat` alone; a folder is still asked."""
    file = tmp_path / "f.lua"
    file.write_bytes(b"-- constructed\n")
    folder = tmp_path / "d"
    folder.mkdir()
    asked: list[Path] = []

    def is_junction(path: str | os.PathLike[str]) -> bool:
        asked.append(Path(path))
        return True

    monkeypatch.setattr(install.longpath, "is_junction", is_junction)
    st = os.lstat(file)
    assert stat.S_ISREG(st.st_mode)
    assert install.is_link(file, st) is False
    assert asked == []
    assert install.is_link(folder, os.lstat(folder)) is True
    assert asked == [folder]
