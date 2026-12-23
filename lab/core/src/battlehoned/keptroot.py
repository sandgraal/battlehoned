"""keptroot: the game folder battlehoned keeps (M30-09), for a player whose game is
outside the usual places.

One small file, `game.json`, in the settings folder beside the site setting
(`sync.site_path()`'s folder, never inside an install), with the same file
rules as the site setting: written whole through a new file moved into place,
owner-only, refused when its folder is in a game install or is a link. It
holds one absolute folder and nothing else: no flavor, no product, no build
(L6; those come from discovery). `install` consults it between
`$BATTLEHONED_WOW_ROOT` and the usual places. Nothing here reads the install.
"""

from __future__ import annotations

from pathlib import Path

from pydantic import BaseModel, ConfigDict, ValidationError

from battlehoned import sync

__all__ = ["KeptRoot", "forget", "kept_path", "problem", "read", "save"]

_FILE = "game.json"
_MAX_CHARS = 4096


class KeptRoot(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    root: str


def kept_path() -> Path:
    """`<user config dir>/battlehoned/sync/game.json`, beside `site.json`."""
    return sync.site_path().parent / _FILE


def _checked(text: str) -> str:
    if not text or len(text) > _MAX_CHARS or "\x00" in text or not Path(text).is_absolute():
        raise sync.SyncError(
            f"{kept_path()} does not hold a game folder battlehoned can use; "
            "run `battlehoned setup --root FOLDER` to keep one"
        )
    return text


def read() -> Path | None:
    """The kept folder, None when none is kept. A file battlehoned cannot read
    raises `sync.SyncError`."""
    path = kept_path()
    try:
        data = sync._read_private(path, owner_only=False)
    except OSError as exc:  # a folder where the file should be, a refused read
        raise sync.SyncError(f"{path} could not be read ({exc.strerror or exc})") from None
    if data is None:
        return None
    try:
        kept = KeptRoot.model_validate_json(data)
    except ValidationError:
        raise sync.SyncError(
            f"{path} is not a file battlehoned can read; run `battlehoned setup --root FOLDER` to keep a "
            "new folder"
        ) from None
    return Path(_checked(kept.root))


def save(root: Path) -> Path:
    """Keep `root` (an absolute folder); the file's path."""
    text = _checked(str(root))
    path = kept_path()
    sync._write_private(path, (KeptRoot(root=text).model_dump_json() + "\n").encode(), outside=True)
    return path


def forget() -> bool:
    """Drop the kept folder; whether there was one."""
    return sync._remove_private(kept_path())


def problem() -> str | None:
    """Plain words when a folder is kept and cannot be used (the file is
    unreadable, or the folder is gone or holds no game); None otherwise."""
    try:
        kept = read()
    except sync.SyncError as exc:
        return f"{exc}; the usual places were searched instead."
    if kept is None:
        return None
    if (kept / ".build.info").is_file():
        return None
    reason = "is not there any more" if not kept.is_dir() else "no longer holds the game"
    return (
        f"The game folder battlehoned kept ({kept}) {reason}, so the usual places were searched "
        "instead. Run `battlehoned setup --root FOLDER` to keep a new one."
    )
