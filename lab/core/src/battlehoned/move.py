"""move: the one-time move from the project's old name (M30-14, ADR-0050).

Up to v0.7.0 the tool, its folders and its addon had another name (`names`).
`battlehoned move` carries a player's data over, once. This module plans and
does it; the command shows the plan, asks, and says what happened.

The order, and why it is safe to be cut short after any step:

1. **The data and settings folders.** Each old folder is copied whole into a
   new folder beside the new one's place (`<name>.moving`), every copy is read
   back and compared, the old folder is looked at again (a file that changed
   meanwhile stops it), a note (`MARK`) is written into the copy, and only then
   is the copy renamed to the new name. So the new folder is either not there
   or whole. A leftover `.moving` is deleted and made again. A new folder that
   holds the note was moved before and is left alone; one that holds anything
   else is the player's newer data, and the move stops before it changes
   anything. Empty folders and empty files (locks) hold nothing and give way.
2. **The game folder**, one `guard` transaction for each flavor (L2): the
   addon's records under their new names, the character's choice of addon in
   `AddOns.txt`, the new addon, and last the old addon's removal. An error rolls
   it back. After a kill, a file is either as before or whole, and the journal
   names each one: the next run undoes that part through `guard` and makes the
   whole change again, so one `undo` still reverses all of it. Where that is
   refused (the game has written since), it goes on from what is on disk: the
   old addon goes last, so while anything is left to do the plan sees it. The
   journal is in the new data folder, so step 1 comes first.
3. **The login entry.** A note (`LOGIN_NOTE`) is kept in the new data folder,
   the old entry is removed, the new one added, the note dropped. A run cut
   short between finds the note and adds the new entry.

The old folders, the old saved data and its `.bak` are never written. The note
in the new folder also says what the old one looked like, so a later run can
tell that the old tool was used again after the move, and say so.

Records of both names in one folder: a variable only one file holds is taken
from it. One that both hold with different values cannot be put together
without losing one, so the move stops and says so, unless the journal says an
earlier move wrote the new file: then the game has played on with it, and it
stands.

The saved data is read as data (L3) and only the variables' names change; the
result is read back, and with the old names put back it must be the old file,
byte for byte (L4).
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import stat
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Final, Literal

import platformdirs

from battlehoned import (
    addoninstall,
    companionlock,
    guard,
    install,
    labaddon,
    layout,
    longpath,
    luadata,
    names,
    process,
    snapshot,
    wtfconfig,
    wtfedit,
)
from battlehoned.errors import BattlehonedError
from battlehoned.lookstore import refuse_install
from battlehoned.luadata import LuaDocument

__all__ = [
    "LABEL",
    "LOGIN_NOTE",
    "MARK",
    "FolderMove",
    "GameMove",
    "MoveError",
    "MoveStoppedError",
    "RecordMove",
    "copy_folder",
    "cut_short",
    "game_dry_run",
    "game_run",
    "old_companion",
    "old_data_dir",
    "old_settings_dir",
    "plan_folders",
    "plan_game",
    "renamed",
    "take_back",
]

LABEL: Final = "move to the new name"
"""The journal's label of the move's change to the game folder."""
MARK: Final = "moved.json"
"""In a folder the move made: it is a whole copy, and where it came from."""
LOGIN_NOTE: Final = "login-entry-moving"
"""In the new data folder while the start-at-login entry is being replaced."""
STAGING_SUFFIX: Final = ".moving"
_CHUNK = 1 << 20
_BROWSER_FILES = frozenset({".ds_store", "thumbs.db", "desktop.ini"})
_O_BINARY = getattr(os, "O_BINARY", 0)
_O_NOFOLLOW = getattr(os, "O_NOFOLLOW", 0)


class MoveError(BattlehonedError):
    """The move cannot go on. In the player's words, with what to do."""


class MoveStoppedError(MoveError):
    """Files in the game folder stop the move: all of them, found in one look,
    each with what to do."""

    def __init__(self, problems: Sequence[str]) -> None:
        super().__init__(" ".join(problems))
        self.problems = tuple(problems)


# ─── 1. the data and settings folders ────────────────────────────────────────


def old_data_dir() -> Path:
    return platformdirs.user_data_path(names.OLD_USER_FOLDER)


def old_settings_dir() -> Path:
    return platformdirs.user_config_path(names.OLD_USER_FOLDER)


@dataclass(frozen=True)
class FolderMove:
    """One old folder and where it goes. `state`: `none` (there is no old
    one), `copy`, or `done` (an earlier move made the new one)."""

    source: Path
    target: Path
    state: Literal["none", "copy", "done"]
    files: int = 0
    size: int = 0
    # A `done` folder's old one is not as it was when it was copied: the old
    # tool was used since, and what it wrote is not in the new folder.
    changed: bool = False


@dataclass(frozen=True)
class _Item:
    rel: tuple[str, ...]
    st: os.stat_result
    folder: bool


def _walk(root: Path) -> list[_Item]:
    """Every folder and file under `root`, outer first. A link, or anything
    else that is not a plain file or folder, stops the move: following it
    could leave the folder, and leaving it out would not be a whole copy."""
    found: list[_Item] = []
    pending: list[tuple[str, ...]] = [()]
    while pending:
        rel = pending.pop()
        for entry in sorted(longpath.entries(root.joinpath(*rel)), key=lambda e: e.name):
            here = (*rel, entry.name)
            path = root.joinpath(*here)
            st = longpath.lstat(path)
            if stat.S_ISDIR(st.st_mode) and not longpath.is_junction(path):
                found.append(_Item(here, st, True))
                pending.append(here)
            elif stat.S_ISREG(st.st_mode) and not getattr(st, "st_reparse_tag", 0):
                found.append(_Item(here, st, False))
            else:
                raise MoveError(
                    f"{path} is a link or not a plain file, so the folder cannot be copied "
                    "whole. Take it out of the folder, then run this again. Nothing was changed."
                )
    return found


def _plain_folder(path: Path) -> bool:
    """Whether `path` is there; anything but a real folder is refused."""
    try:
        st = longpath.lstat(path)
    except (FileNotFoundError, NotADirectoryError):
        return False
    if not stat.S_ISDIR(st.st_mode) or longpath.is_junction(path):
        raise MoveError(
            f"{path} is a link or not a folder. Put the real folder there, then run this "
            "again. Nothing was changed."
        )
    return True


def _holds(target: Path) -> list[str]:
    """What the new folder holds beside empty folders and empty files."""
    return ["/".join(i.rel) for i in _walk(target) if not i.folder and i.st.st_size]


def _moved_before(target: Path) -> bool:
    return longpath.is_file(target / MARK) and not longpath.is_symlink(target / MARK)


def _changed_since(source: Path, target: Path) -> bool:
    """Whether the old folder is not as `moved.json` in the new one recorded
    it. A note that cannot be read, or a folder that cannot be looked at,
    counts as changed: the player is told, and nothing else depends on it."""
    try:
        said = json.loads((target / MARK).read_bytes())
        return bool(said["look"] != _look_digest(_walk(source)))
    except (OSError, ValueError, KeyError, TypeError, MoveError):
        return True


def plan_folders() -> list[FolderMove]:
    """The old folders, each once (on macOS data and settings share one).
    Reads only. Raises `MoveError` when a new folder already holds data the
    move did not put there."""
    pairs = {
        old_data_dir(): snapshot.user_data_dir(),
        old_settings_dir(): platformdirs.user_config_path(names.USER_FOLDER),
    }
    plan: list[FolderMove] = []
    for source, target in pairs.items():
        if not _plain_folder(source):
            plan.append(FolderMove(source, target, "none"))
            continue
        if _plain_folder(target):
            if _moved_before(target):
                changed = _changed_since(source, target)
                plan.append(FolderMove(source, target, "done", changed=changed))
                continue
            held = _holds(target)
            if held:
                more = f" and {len(held) - 3} more" if len(held) > 3 else ""
                raise MoveError(
                    f"{target} already holds data ({', '.join(held[:3])}{more}), and so does "
                    f"{source}. battlehoned does not mix the two or write over the newer one. To "
                    f"use the old data, rename {target} to another name and run this again. To "
                    "keep the new data, run `battlehoned move --game-only`, which moves only the "
                    "addon, its records and the start at login. Nothing was changed."
                )
        items = _walk(source)
        plan.append(
            FolderMove(
                source,
                target,
                "copy",
                files=sum(not i.folder for i in items),
                size=sum(i.st.st_size for i in items if not i.folder),
            )
        )
    return plan


def _open_same(path: Path, st: os.stat_result) -> int:
    fd = os.open(longpath.extended(path), os.O_RDONLY | _O_BINARY | _O_NOFOLLOW)
    now = os.fstat(fd)
    if not stat.S_ISREG(now.st_mode) or (now.st_dev, now.st_ino) != (st.st_dev, st.st_ino):
        os.close(fd)
        raise _changed(path)
    return fd


def _changed(path: Path) -> MoveError:
    return MoveError(
        f"{path} changed while it was copied, so the copy was not used. Close everything that "
        "still runs under the old name, then run this again. The old folder is as it was."
    )


def _digest(fd: int, into: int | None = None) -> str:
    """The SHA-256 of an open file, copied to the descriptor `into` on the way."""
    sha = hashlib.sha256()
    while data := os.read(fd, _CHUNK):
        sha.update(data)
        view = memoryview(data)
        while into is not None and view:
            view = view[os.write(into, view) :]
    return sha.hexdigest()


def _copy_file(source: Path, st: os.stat_result, copy: Path) -> None:
    """`source` into the new file `copy`, its mode and time with it, on disk
    and read back. Nobody else can read it before it has its own mode."""
    fd = _open_same(source, st)
    try:
        out = os.open(
            longpath.extended(copy),
            os.O_WRONLY | os.O_CREAT | os.O_EXCL | _O_BINARY | _O_NOFOLLOW,
            0o600,
        )
        try:
            want = _digest(fd, out)
            os.fsync(out)
        finally:
            os.close(out)
    finally:
        os.close(fd)
    back = _open_same(copy, longpath.lstat(copy))
    try:
        got = _digest(back)
    finally:
        os.close(back)
    if got != want:
        raise MoveError(
            f"{copy} did not read back as it was written, so the copy was not used. Check the "
            "disk, then run this again. The old folder is as it was."
        )
    _keep_times(copy, st)


def _keep_times(copy: Path, st: os.stat_result) -> None:
    os.utime(longpath.extended(copy), ns=(st.st_atime_ns, st.st_mtime_ns))
    longpath.xpath(copy).chmod(stat.S_IMODE(st.st_mode))


def _fsync_folder(folder: Path) -> None:
    if os.name != "posix":
        return
    fd = os.open(folder, os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def _look(items: Sequence[_Item]) -> list[tuple[object, ...]]:
    """What must not change while the folder is copied."""
    return sorted(
        (i.rel, i.folder, 0 if i.folder else i.st.st_size, 0 if i.folder else i.st.st_mtime_ns)
        for i in items
    )


def _look_digest(items: Sequence[_Item]) -> str:
    """One word for every name, size and time in a folder. What a file browser
    leaves behind when the player opens the folder is not in it."""
    mine = [i for i in items if i.rel[-1].casefold() not in _BROWSER_FILES]
    return _sha(json.dumps(_look(mine)).encode())


def _drop_staging(staging: Path) -> None:
    """Delete an unfinished copy of an earlier run: the move's own folder,
    which nothing ever reads."""
    if _plain_folder(staging):
        shutil.rmtree(longpath.extended(staging, always=True))


def _give_way(target: Path) -> None:
    """Remove the new folder when it holds nothing: its empty files, then its
    empty folders, inner first. `rmdir` takes no folder that got a file
    meanwhile, so nothing with content is ever removed."""
    if not _plain_folder(target):
        return
    if _holds(target):
        raise MoveError(
            f"{target} got new data while the old folder was copied, so the copy was not used. "
            "Close everything battlehoned runs, then run this again."
        )
    items = _walk(target)
    for item in items:
        if not item.folder:
            longpath.xpath(target.joinpath(*item.rel)).unlink()
    for item in sorted((i for i in items if i.folder), key=lambda i: -len(i.rel)):
        longpath.xpath(target.joinpath(*item.rel)).rmdir()
    longpath.xpath(target).rmdir()


def copy_folder(move: FolderMove) -> None:
    """Copy one old folder whole, check the copy, then give it the new name
    (the module docstring's step 1). When that fails, the error says what is
    left of it."""
    staging = move.target.with_name(move.target.name + STAGING_SUFFIX)
    try:
        _copy_folder(move, staging)
    except (MoveError, OSError) as exc:
        if not os.path.lexists(longpath.extended(staging)):
            raise
        words = str(exc)
        if isinstance(exc, OSError):
            words = (
                f"{exc.filename or move.source} could not be copied ({exc.strerror or exc}). The "
                "old folder is as it was."
            )
        raise MoveError(
            f"{words} The unfinished copy is still there ({staging}). Nothing uses it, and the "
            "next run of `battlehoned move` clears it."
        ) from exc


def _copy_folder(move: FolderMove, staging: Path) -> None:
    refuse_install(move.target, "battlehoned's own folders")
    snapshot.make_private_dirs(move.target.parent)
    _drop_staging(staging)
    items = _walk(move.source)
    size = sum(i.st.st_size for i in items if not i.folder)
    free = shutil.disk_usage(move.target.parent).free
    if free < size + size // 50 + _CHUNK:
        raise MoveError(
            f"the disk has {free // 10**6:,} MB free and the copy needs {size // 10**6:,} MB. "
            "Make room, then run this again. The old folder is as it was."
        )
    longpath.xpath(staging).mkdir(mode=0o700)
    folders = [i for i in items if i.folder]
    for item in folders:
        longpath.xpath(staging.joinpath(*item.rel)).mkdir(mode=0o700)
    for item in items:
        if not item.folder:
            _copy_file(move.source.joinpath(*item.rel), item.st, staging.joinpath(*item.rel))
    if _look(_walk(move.source)) != _look(items):
        raise _changed(move.source)
    _write_mark(staging, move, len(items) - len(folders), size, _look_digest(items))
    for item in sorted(folders, key=lambda i: -len(i.rel)):
        _fsync_folder(staging.joinpath(*item.rel))
        _keep_times(staging.joinpath(*item.rel), item.st)
    longpath.xpath(staging).chmod(stat.S_IMODE(longpath.lstat(move.source).st_mode))
    _fsync_folder(staging)
    _give_way(move.target)
    longpath.xpath(staging).rename(longpath.extended(move.target))
    _fsync_folder(move.target.parent)


def _write_mark(staging: Path, move: FolderMove, files: int, size: int, look: str) -> None:
    said = {
        "from": str(move.source),
        "at": datetime.now(UTC).isoformat(timespec="seconds"),
        "files": files,
        "bytes": size,
        "look": look,
    }
    fd = os.open(
        longpath.extended(staging / MARK),
        os.O_WRONLY | os.O_CREAT | os.O_EXCL | _O_BINARY | _O_NOFOLLOW,
        0o600,
    )
    try:
        os.write(fd, (json.dumps(said, indent=2) + "\n").encode())
        os.fsync(fd)
    finally:
        os.close(fd)


def old_companion() -> str | None:
    """What of the old name still runs that writes its data, or may, in the
    player's words; None when nothing does. The companion by its lock, or any
    process of the old tool but its MCP server, which only reads. On Windows a
    command line is not read (L7), so there any process of the old tool counts.
    What cannot be told stops the move too."""
    lock = old_data_dir() / companionlock.lock_path().name
    if companionlock.held(lock):
        return (
            "the companion still runs under the old name, or battlehoned could not look at "
            f"its lock file ({lock}). Quit it from its icon in the menu bar or the tray"
        )
    tools = process.running_tools(names.OLD_COMMAND)
    if any("mcp" not in argv for argv in tools.running):
        return (
            "something still runs under the old name, most likely the companion. Quit it from "
            "its icon in the menu bar or the tray (on Windows, also close Claude if it uses "
            "the old tool)"
        )
    if tools.unknown:
        return (
            f"battlehoned could not tell whether a running program is the old companion "
            f"({'; '.join(tools.unknown[:3])}). Quit the old companion and close that program, or "
            "restart the computer"
        )
    return None


# ─── 2. the game folder ──────────────────────────────────────────────────────


@dataclass(frozen=True)
class RecordMove:
    """One saved-data file under the old name and what becomes of it."""

    old: str  # flavor-relative
    new: str
    # `write`: the new file is made. `join`: the new file is there and gets
    # what only the old one holds. `there`: nothing is missing in it.
    # `played`: an earlier move made it, and the game has written it since.
    how: Literal["write", "join", "there", "played"]


@dataclass(frozen=True)
class GameMove:
    """What the move changes in one flavor. Nothing when `empty`."""

    flavor: install.Flavor
    records: tuple[RecordMove, ...]
    writes: Mapping[str, bytes]  # every file written, in order, by flavor-relative path
    befores: Mapping[str, str | None]  # the SHA-256 each of `writes` replaces
    deletes: tuple[str, ...]  # the old addon's files
    folders: tuple[str, ...]  # its folders, inner first
    choices: tuple[str, ...]  # the AddOns.txt files that get the player's choice
    unseen: tuple[str, ...]  # links under WTF/, never followed
    interface: int | None  # the new addon's, when it goes in

    @property
    def empty(self) -> bool:
        return not (self.writes or self.deletes or self.folders)


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _with_names(doc: LuaDocument, rename: Mapping[str, str]) -> LuaDocument:
    return doc._replace(
        assignments=tuple(a._replace(name=rename.get(a.name, a.name)) for a in doc.assignments)
    )


_TO_NEW: Final = dict(zip(names.OLD_LAB.variables, names.LAB.variables, strict=True))
_TO_OLD: Final = {new: old for old, new in _TO_NEW.items()}


_MOVE_OUT: Final = (
    "Move {0} to a folder outside the game and run this again: the move then goes on without "
    "it, and the records in it are not carried over."
)


def renamed(data: bytes, rel: str) -> bytes:
    """The bytes of an old saved-data file with the addon's variables under
    their new names, and nothing else changed."""
    doc = luadata.parse(data)
    if any(a.name in _TO_OLD for a in doc.assignments):
        raise MoveError(
            f"{rel} holds the addon's records under the new names already, which the game does "
            f"not write there. {_MOVE_OUT.format(rel)}"
        )
    out = luadata.serialize(_with_names(doc, _TO_NEW))
    if luadata.serialize(_with_names(luadata.parse(out), _TO_OLD)) != data:
        raise MoveError(
            f"{rel} could not be written under the new names without changing something else in "
            f"it. {_MOVE_OUT.format(rel)}"
        )
    return out


def _nothing(value: object) -> bool:
    return value is None or value == {}


def _joined(old: bytes, new: bytes) -> tuple[bytes, list[str]]:
    """The new file with what only the old one (already `renamed`) holds put
    after it, and the variables both hold with different values. The same
    bytes when nothing is missing in it."""
    source, target = luadata.parse(old), luadata.parse(new)
    have, want = target.to_python(), source.to_python()
    clash = [
        name
        for name, value in want.items()
        if not _nothing(value) and not _nothing(have.get(name)) and have[name] != value
    ]
    missing = [
        name for name, value in want.items() if not _nothing(value) and _nothing(have.get(name))
    ]
    if clash or not missing:
        return new, clash
    kept = [a for a in target.assignments if a.name not in missing]
    for a in source.assignments:
        if a.name in missing:
            lead = a.lead if a.lead is not None and b"\n" in a.lead else b"\r\n"
            kept.append(a._replace(lead=lead))
    out = luadata.serialize(target._replace(assignments=tuple(kept)))
    if luadata.parse(out).to_python() != {**have, **{name: want[name] for name in missing}}:
        raise MoveError(
            "the old and the new records could not be put together without changing something else"
        )
    return out, []


def _same_flavor(record: guard.HistoryRecord, flavor: install.Flavor) -> bool:
    here = longpath.realpath(flavor.path)
    return os.path.normcase(record.flavor_path) == os.path.normcase(here)


def _written_by_move(flavor: install.Flavor, store: Path | None) -> dict[str, str]:
    """The files an earlier move wrote in this flavor and no `undo` took back,
    with the SHA-256 it wrote, from the journal. In a record of a run that was
    cut short the last path may not have been written, so it does not count."""
    records = guard.history(store=store)

    def stands(record: guard.HistoryRecord) -> bool:
        return not any(r.undoes == record.id and not r.rolled_back and stands(r) for r in records)

    found: dict[str, str] = {}
    for r in records:
        if r.label != LABEL or r.rolled_back or not stands(r):
            continue
        if not _same_flavor(r, flavor):
            continue
        sure = r.paths if r.state == "committed" else r.paths[:-1]
        found |= {p.path: p.after for p in sure if p.after is not None}
    return found


def _clash_words(old: str, new: str, clash: Sequence[str], newer: str) -> str:
    folder, _, old_name = old.rpartition("/")
    new_name = new.rpartition("/")[2]
    return (
        f"{folder} holds {old_name} and {new_name}, and both hold {', '.join(clash)} with "
        f"different records. {newer.rpartition('/')[2]} is the newer file. To carry the old "
        f"records over, move {new_name} (and {new_name}.bak) to a folder outside the game: what "
        f"the new addon recorded in it is then not used. To keep the new ones, move {old_name} "
        f"(and {old_name}.bak) out: the old records are then not carried over."
    )


def _unreadable(rel: str, exc: Exception, *, backup: bool, new: bool) -> str:
    """A saved file that cannot be read, what to do, and what that loses."""
    if isinstance(exc, luadata.LuaDataError):
        why = f"is damaged: it is not saved data from line {exc.line}, column {exc.column}, on"
    else:
        why = f"could not be read ({getattr(exc, 'strerror', None) or exc})"
    name = rel.rpartition("/")[2]
    lost = (
        "what the new addon recorded in it is then not used, and the old records go in its place"
        if new
        else "the move then goes on, and what the addon recorded in it under the old name is not "
        "carried over"
    )
    words = f"{rel} {why}. Move it to a folder outside the game and run this again: {lost}."
    if backup:
        words += (
            f" The game's backup beside it, {name}.bak, holds the save before that one and may "
            f"still be good: to use it, copy it to {name} after you moved the damaged file out."
        )
    return words


def _record(
    rel: str,
    *,
    lay: layout.Layout,
    walk: layout.WtfWalk,
    written: Callable[[], Mapping[str, str]],
    old_addon: bool,
) -> tuple[RecordMove, tuple[bytes, str | None] | None]:
    """One old saved-data file: what becomes of it, and the new one's bytes with
    what they replace. `MoveError` when it cannot be carried over."""
    old_name, new_name = names.OLD_LAB.file, names.LAB.file
    there = {sv.path: sv for sv in walk.saved_variables if not sv.backup}
    backups = {sv.path.casefold() for sv in walk.saved_variables if sv.backup}
    folder = rel.rpartition("/")[0]
    same = [
        p
        for p in there
        if p.rpartition("/")[0] == folder and names.is_saved_file(p.rpartition("/")[2])
    ]
    olds = [p for p in same if p.rpartition("/")[2].casefold() == old_name.casefold()]
    news = [p for p in same if p not in olds]
    if len(olds) > 1 or len(news) > 1:
        raise MoveError(
            f"{folder} holds the same file twice under names that differ only in capital "
            f"letters ({', '.join(same)}), so battlehoned cannot tell which one the game "
            "reads. Move the others to a folder outside the game."
        )

    def read(path: str, *, new: bool) -> bytes:
        try:
            data = labaddon.read_file_bytes(lay.flavor_path / path, root=lay.install_root)
            luadata.parse(data)
        except (BattlehonedError, luadata.LuaDataError, OSError) as exc:
            backup = f"{path}.bak".casefold() in backups
            raise MoveError(_unreadable(path, exc, backup=backup, new=new)) from None
        return data

    body = renamed(read(rel, new=False), rel)
    if not news:
        return RecordMove(rel, f"{folder}/{new_name}", "write"), (body, None)
    target = news[0]
    now = read(target, new=True)
    if now == body:
        return RecordMove(rel, target, "there"), None
    before = written()
    if target in before and (not old_addon or before[target] == _sha(body)):
        return RecordMove(rel, target, "played"), None
    try:
        out, clash = _joined(body, now)
    except MoveError as exc:
        raise MoveError(f"{folder}: {exc}. {_MOVE_OUT.format(rel)}") from None
    if clash:
        newer = rel if there[rel].mtime_ns > there[target].mtime_ns else target
        raise MoveError(_clash_words(rel, target, clash, newer))
    if out == now:
        return RecordMove(rel, target, "there"), None
    return RecordMove(rel, target, "join"), (out, _sha(now))


def _records(
    lay: layout.Layout,
    walk: layout.WtfWalk,
    flavor: install.Flavor,
    store: Path | None,
    *,
    old_addon: bool,
) -> tuple[list[RecordMove], dict[str, tuple[bytes, str | None]], list[str]]:
    """Each old saved-data file and the new one's bytes, with what they replace,
    and every file that stops the move, in words.

    A new file an earlier move made stands, whatever the game wrote into it
    since. The one exception: the old addon is still in the game and its file
    is not the one that was moved, so the game has written that one too, and
    the two are compared like any others."""
    problems = [
        f"{link.path} is a link, which battlehoned never follows. Put the real file there."
        for link in walk.symlinks
        if names.is_saved_file(link.path.rpartition("/")[2])
    ]
    moves: list[RecordMove] = []
    writes: dict[str, tuple[bytes, str | None]] = {}
    before: list[dict[str, str]] = []

    def written() -> Mapping[str, str]:
        if not before:
            before.append(_written_by_move(flavor, store))
        return before[0]

    for sv in walk.saved_variables:
        name = sv.path.rpartition("/")[2]
        if sv.backup or name.casefold() != names.OLD_LAB.file.casefold():
            continue
        try:
            made, write = _record(sv.path, lay=lay, walk=walk, written=written, old_addon=old_addon)
        except MoveError as exc:
            if str(exc) not in problems:  # two spellings of one name say one thing
                problems.append(str(exc))
            continue
        moves.append(made)
        if write is not None:
            writes[made.new] = write
    return moves, writes, problems


def _choices(lay: layout.Layout, walk: layout.WtfWalk) -> dict[str, tuple[bytes, str | None]]:
    """The client keeps which addons are on for each character in `AddOns.txt`,
    by name. Where it lists the old addon and not the new one, the new one gets
    the same word, so an addon the player turned off for a character stays off.
    The old line stays: the client drops or keeps it as it likes."""
    out: dict[str, tuple[bytes, str | None]] = {}
    for file in walk.wtf_files:
        if file.name.casefold() != "addons.txt" or file.scope != "character":
            continue
        doc = wtfconfig.read_addons(lay.flavor_path / file.path, root=lay.install_root)
        said = {wtfconfig.fold_name(s.name): s.state for s in doc.states}
        state = said.get(wtfconfig.fold_name(names.OLD_LAB.addon))
        if wtfconfig.fold_name(names.LAB.addon) in said:
            continue
        for word in wtfedit.ADDON_STATES:
            if state == word:
                edit = wtfedit.set_addon_state(doc, names.LAB.addon, word)
                out[file.path] = (edit.data, _sha(doc.to_bytes()))
    return out


def _old_addon(flavor_dir: Path) -> tuple[list[str], list[str]]:
    """The old addon's files, and its folders inner first."""
    folder = addoninstall.OLD_ADDON_FOLDER
    files, left, exists = addoninstall._installed(flavor_dir, folder)
    if left:
        raise MoveError(
            f"{left[0].path} is {left[0].reason}. Take it out of the old addon's folder."
        )
    if not exists:
        return [], []
    root = flavor_dir.joinpath(*folder.split("/"))
    inner = ["/".join((folder, *i.rel)) for i in _walk(root) if i.folder]
    return files, [*sorted(inner, key=lambda p: -p.count("/")), folder]


def plan_game(flavor: install.Flavor, root: Path, *, store: Path | None = None) -> GameMove:
    """What the move changes in one flavor. Reads only. Nothing where neither
    the old addon nor records to carry over are there. `MoveStoppedError` names
    every file that stops it at once."""
    lay = layout.Layout.for_flavor(flavor, root)
    walk = lay.wtf_walk()
    if walk.truncated or walk.errors:
        where = walk.errors[0].path if walk.errors else "WTF"
        raise MoveError(
            f"battlehoned could not look at everything in {flavor.folder}/{where}, so it cannot "
            "tell whether it would carry every record over. Nothing was changed."
        )
    problems: list[str] = []
    files: list[str] = []
    folders: list[str] = []
    try:
        files, folders = _old_addon(flavor.path)
    except MoveError as exc:
        problems.append(str(exc))
    records, new_files, stops = _records(
        lay, walk, flavor, store, old_addon=bool(folders or problems)
    )
    if problems or stops:
        raise MoveStoppedError([*problems, *stops])
    unseen = tuple(link.path for link in walk.symlinks)
    if not folders and not new_files:
        return GameMove(flavor, tuple(records), {}, {}, (), (), (), unseen, None)
    choices = _choices(lay, walk)
    new_files |= choices
    interface = addoninstall.interface_version(flavor.version)
    present, _, _ = addoninstall._installed(flavor.path)
    for rel, body in addoninstall.addon_files(interface).items():
        now = None
        if rel in present:
            path = flavor.path.joinpath(*rel.split("/"))
            now = addoninstall._read_regular(path, addoninstall.MAX_SOURCE_BYTES)
        if now != body:
            new_files[rel] = (body, None if now is None else _sha(now))
    return GameMove(
        flavor=flavor,
        records=tuple(records),
        writes={rel: body for rel, (body, _) in new_files.items()},
        befores={rel: before for rel, (_, before) in new_files.items()},
        deletes=tuple(files),
        folders=tuple(folders),
        choices=tuple(choices),
        unseen=unseen,
        interface=interface,
    )


def _change(tx: guard._Transaction, move: GameMove) -> None:
    for rel, body in move.writes.items():
        tx.write(rel, body)
    for rel in move.deletes:
        tx.delete(rel)
    for rel in move.folders:
        tx.remove_dir(rel)
    for item in tx.plan:
        if item.path in move.befores and item.before != move.befores[item.path]:
            # Raised inside the transaction, so the gate rolls back.
            raise MoveError(
                f"{item.path} changed after battlehoned looked at it, so nothing was changed. "
                "Run this again."
            )


def game_dry_run(move: GameMove, *, store: Path | None = None) -> tuple[guard.PlanItem, ...]:
    """The gate's own checks on every path, with nothing written."""
    with guard.transaction(move.flavor, label=LABEL, store=store, dry_run=True) as tx:
        _change(tx, move)
        return tx.plan


def cut_short(flavor: install.Flavor, *, store: Path | None = None) -> str | None:
    """The journal record of a move in this flavor that never finished, when it
    is what `undo` would act on; else None."""
    last = guard._undo_target(guard.history(store=store))
    if last is None or last.label != LABEL or last.state != "open":
        return None
    return last.id if _same_flavor(last, flavor) else None


def take_back(flavor: install.Flavor, *, store: Path | None = None) -> bool:
    """Undo a move that was cut short, so that the whole change is one record
    again. False when there is none or the gate refuses; the move then goes on
    from what is on disk."""
    record = cut_short(flavor, store=store)
    if record is None:
        return False
    try:
        guard.undo(store=store, expected_id=record)
    except guard.GuardError:
        return False
    return True


def game_run(
    move: GameMove, *, store: Path | None = None, tell: Callable[[str], None] | None = None
) -> str:
    """Make the change in one gate transaction and return its journal record's
    id (`battlehoned undo` reverses it)."""
    if tell is not None:
        tell(f"Saving a copy of {move.flavor.folder} first. This can take a few minutes.")
    with guard.transaction(move.flavor, label=LABEL, store=store) as tx:
        _change(tx, move)
    return guard.history(store=store)[-1].id
