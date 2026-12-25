"""M31-27: `FileMap.classify` remembers its answers.

The paths are constructed (boundary tests of a pure function and a synthetic
tree, labelled as such); the rows are the real ones of `filemap.toml`. The
work is counted in calls, never timed.
"""

from __future__ import annotations

import copy
from collections.abc import Sequence
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Literal

import pytest
import test_filemap as table
import test_filemap_match_m25_71 as earlier

from battlehoned import filemap, layout

_BASES: tuple[Literal["root", "flavor"], ...] = ("root", "flavor")
_KINDS: tuple[filemap.Kind, ...] = ("file", "dir", "any")


def _paths_constructed() -> list[tuple[str, ...]]:
    """Every path `test_filemap` and `test_filemap_match_m25_71` ask about."""
    paths = set(earlier._PATHS_CONSTRUCTED)
    for test in (
        table.test_matcher_on_constructed_paths,
        table.test_root_rows_on_constructed_paths,
    ):
        (mark,) = [m for m in test.pytestmark if m.name == "parametrize"]  # type: ignore[attr-defined]
        for path, _kind, _expected in mark.args[1]:
            paths.add(tuple(path.rstrip("/").split("/")) if path else ())
    return sorted(paths)


def _count(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """The id of the row, once for each time a row is tried on a path."""
    tried: list[str] = []
    real = filemap.FileMapEntry.matches

    def matches(self: filemap.FileMapEntry, parts: Sequence[str], kind: filemap.Kind) -> bool:
        tried.append(self.id)
        return real(self, parts, kind)

    monkeypatch.setattr(filemap.FileMapEntry, "matches", matches)
    return tried


def _fresh() -> filemap.FileMap:
    loaded = filemap.load()
    return filemap.FileMap(sections=loaded.sections, entries=loaded.entries)


def test_classify_answers_as_the_first_of_matches_constructed() -> None:
    fm = _fresh()
    paths = _paths_constructed()
    assert len(paths) > 50
    for _look in range(2):  # cold, then remembered
        for parts in paths:
            for base in _BASES:
                for kind in _KINDS:
                    found = fm.matches(parts, base, kind)
                    expected = found[0] if found else None
                    assert fm.classify(parts, base, kind) is expected, (parts, base, kind)


def test_a_repeated_question_tries_no_row_constructed(monkeypatch: pytest.MonkeyPatch) -> None:
    fm = _fresh()
    parts = ["WTF", "Config.wtf"]
    tried = _count(monkeypatch)
    first = fm.classify(parts, "flavor", "file")
    assert first is not None
    # It stops at the row that answers.
    assert tried[-1] == first.id
    assert first is not fm.entries[-1]
    once = len(tried)
    for _ in range(5):
        assert fm.classify(tuple(parts), "flavor", "file") is first
    assert len(tried) == once
    # Another kind or base is another question.
    fm.classify(parts, "flavor", "any")
    assert len(tried) > once
    more = len(tried)
    fm.classify(parts, "root", "file")
    assert len(tried) > more


def test_a_map_with_other_entries_starts_again_constructed() -> None:
    fm = _fresh()
    first = fm.classify(("WTF", "Config.wtf"), "flavor", "file")
    assert first is not None
    empty = filemap.FileMap(sections=fm.sections, entries=())
    assert empty.classify(("WTF", "Config.wtf"), "flavor", "file") is None
    copied = fm.model_copy(update={"entries": ()})
    assert copied.classify(("WTF", "Config.wtf"), "flavor", "file") is None
    assert fm.classify(("WTF", "Config.wtf"), "flavor", "file") is first
    # A plain copy holds the same entries, and answers as the map does.
    for plain in (fm.model_copy(), copy.copy(fm)):
        assert plain.classify(("WTF", "Config.wtf"), "flavor", "file") is first
        unasked = ("WTF", "no-such-file")
        assert plain.classify(unasked, "flavor", "dir") is fm.classify(unasked, "flavor", "dir")
    # What is remembered is no part of the map.
    assert fm == _fresh()
    assert fm.model_dump() == _fresh().model_dump()


def test_the_store_is_bounded_constructed(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(filemap, "_MAX_ANSWERS", 8)
    fm = _fresh()
    for i in range(100):
        fm.classify(("WTF", f"{i}.wtf"), "flavor", "file")
        assert len(fm.__dict__[filemap._ANSWERS][1]) <= 8


def test_several_threads_get_the_same_answers_constructed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(filemap, "_MAX_ANSWERS", 16)
    fm = _fresh()
    paths = _paths_constructed()
    expected = [_fresh().classify(p, "flavor", "any") for p in paths]

    def ask(_: int) -> list[filemap.FileMapEntry | None]:
        return [fm.classify(p, "flavor", "any") for p in paths]

    with ThreadPoolExecutor(max_workers=4) as pool:
        for answers in pool.map(ask, range(8)):
            assert answers == expected


def test_a_second_listing_matches_only_the_os_metadata_row_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A second look at an unchanged tree asks the map nothing new. The one
    row still tried is `os-metadata`, asked of each file directly."""
    flavor = tmp_path / "_x_"
    saved = flavor / "WTF" / "Account" / "1#1" / "SavedVariables"
    saved.mkdir(parents=True)
    for i in range(5):
        (saved / f"Addon{i}.lua").write_bytes(b"-- constructed\n")
    lay = layout.Layout(flavor, install_root=tmp_path)
    monkeypatch.setitem(filemap.load().__dict__, filemap._ANSWERS, None)
    tried = _count(monkeypatch)
    first = lay.saved_variables()
    assert len(first) == 5
    assert set(tried) - {"os-metadata"}
    tried.clear()
    assert layout.Layout(flavor, install_root=tmp_path).saved_variables() == first
    assert tried == ["os-metadata"] * 5
