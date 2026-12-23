"""`battlehoned sync`'s client: the site, the device token, the scopes and the sync log (M26-07).

ADR-0050 decisions 6 and 9. The player logs this computer in once with a
one-time invite code from the site (`redeem_invite`), opts each character
into scopes (`matches`, `gear_talents`, `binds_macros`, `reports`, `crew`), and
`battlehoned sync` sends what is new in `syncpacket.SyncPacket`s: report items
(M26-11) in packets of their own to the site's `sync_reports`, everything
else to `sync_ingest`; plans (`plans_pending`, `plan_mark`, M26-16) and
read requests (`requests_pending`, `request_answer`, M27-23) are fetched and
answered the same way. All are Supabase RPC functions
(`web/supabase/migrations/`),
`security definer`, callable with the site's publishable key only; row-level
security and those functions guard the database, so there is no web route
in between.

What is kept, and where (never in a game install; L1):

- the site (`site.json`, the user config directory): its https address and
  its publishable key. `BATTLEHONED_SYNC_URL` and `BATTLEHONED_SYNC_KEY` replace it
  when set. A secret key (`sb_secret_...`, or a JWT whose role is not
  `anon`) is refused: it would bypass row-level security.
- the device token (`device.json`, the user data directory, 0600): what
  `redeem_invite` returned, with the site address it was issued for. It is
  sent only to that address, and only in a request's body.
- the state (`state.json`, the user data directory, 0600): the scopes per
  character, the pause switch, whether the first packet was shown once,
  what was sent to each site (one SHA-256 per item, so an unchanged item
  is not sent again; a new login forgets its site's), and the sync log.

Every request goes through `httpsget`: https only, to the site's own host,
no redirect followed, no proxy from the environment. Nothing goes over the
network without a login, a scope and the player's confirmation; the CLI
decides the confirmation. Without a login every other command works
offline. Nothing here reads a game install.
"""

from __future__ import annotations

import base64
import contextlib
import hashlib
import json
import os
import re
import stat
import sys
import time
import urllib.parse
import uuid
from collections.abc import Callable, Iterator, Mapping, Sequence
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Final, Literal, override

import platformdirs
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from battlehoned import __version__, httpsget, names, redact, syncpacket
from battlehoned.errors import BattlehonedError
from battlehoned.lookstore import LookLocationError, refuse_install
from battlehoned.snapshot import make_private_dirs
from battlehoned.winbusy import retry_busy

__all__ = [
    "ENV_KEY",
    "ENV_URL",
    "MAX_LOG",
    "MAX_PACKET_BYTES",
    "MAX_REPLY_BYTES",
    "MAX_REQUESTS",
    "MAX_SETUP_LINE",
    "NEW_SETUP",
    "OFFICIAL_HOST",
    "OFFICIAL_WEB",
    "SCOPES",
    "SETUP_PREFIX",
    "CharacterScopes",
    "DeviceToken",
    "IngestResult",
    "LogEntry",
    "RecapLink",
    "RpcRequest",
    "SetupLine",
    "Site",
    "SyncAuthError",
    "SyncError",
    "SyncIdentifierError",
    "SyncNotConfiguredError",
    "SyncNotLoggedInError",
    "SyncRejectedError",
    "SyncSettingsError",
    "SyncState",
    "SyncUnavailableError",
    "answer_request",
    "character_key",
    "check_code",
    "check_key",
    "check_url",
    "clear_device",
    "device_path",
    "ingest",
    "is_setup_line",
    "item_key",
    "item_sha256",
    "load_site",
    "mark_plan",
    "packet_bytes",
    "packets_of",
    "parse_setup_line",
    "pending_plans",
    "pending_requests",
    "read_device",
    "read_site_file",
    "read_state",
    "redeem",
    "save_device",
    "save_site",
    "save_state",
    "site_label",
    "site_path",
    "state_lock_path",
    "state_locked",
    "state_path",
    "update_state",
    "urllib_send",
    "web_address",
]

# ─── errors ──────────────────────────────────────────────────────────────────


class SyncError(BattlehonedError):
    """An error of the sync client. Its words never hold the device token,
    the invite code or a packet."""


class SyncSettingsError(SyncError, ValueError):
    """A site address, key or invite code battlehoned does not use."""


class SyncNotConfiguredError(SyncError):
    """No site is set: nothing was sent."""


class SyncNotLoggedInError(SyncError):
    """This computer is not logged in: nothing was sent."""


class SyncNotShownError(SyncError):
    """The login's first packet has not been shown to the player (`battlehoned
    sync --show`); a caller that cannot show it must not send."""


class SyncAuthError(SyncError):
    """The site refused the invite code, the device token or the key."""


class SyncRejectedError(SyncError):
    """The site refused the packet; nothing of it was written there."""


class SyncIdentifierError(SyncError):
    """A packet held an identifier's shape (an email address, a BattleTag, a
    GUID, a home folder's path); it was not sent, and the value is never
    named."""


class SyncStateUnreadableError(SyncError):
    """The kept state holds something this battlehoned does not know (a newer
    battlehoned wrote it, or a fault): a running companion stops with a plain line
    instead of failing every pass."""


class SyncUnavailableError(SyncError):
    """The site could not be reached or answered with an error."""


# ─── where things are ────────────────────────────────────────────────────────

ENV_URL: Final = "BATTLEHONED_SYNC_URL"
ENV_KEY: Final = "BATTLEHONED_SYNC_KEY"
SCOPES: Final[tuple[syncpacket.Scope, ...]] = (
    "matches",
    "gear_talents",
    "binds_macros",
    "reports",
    "crew",
)

_FOLDER = "sync"
_SITE = "site.json"
_DEVICE = "device.json"
_STATE = "state.json"
_PLANS_LOCK = "plans.lock"
_STATE_LOCK = "state.lock"
_STATE_LOCK_WAIT_S = 30.0
_LOCK_POLL_S = 0.05
_WHAT = "battlehoned's sync settings"
_O_NOFOLLOW = getattr(os, "O_NOFOLLOW", 0)
_O_BINARY = getattr(os, "O_BINARY", 0)
_O_NONBLOCK = getattr(os, "O_NONBLOCK", 0)
_MAX_FILE_BYTES = 8 * 1024 * 1024
MAX_REPLY_BYTES: Final = 256 * 1024
MAX_PACKET_BYTES: Final = 900 * 1024
"""The most a packet sent is, as JSON; the site refuses one over 1 MiB."""
MAX_LOG: Final = 500
"""Sync log entries kept; older ones are dropped."""
_MAX_SENT = 20_000
_TIMEOUT_S = 20.0
_DEADLINE_S = 60.0


def site_path() -> Path:
    """`<user config dir>/battlehoned/sync/site.json`: the site's address and key."""
    return platformdirs.user_config_path(names.USER_FOLDER) / _FOLDER / _SITE


def device_path() -> Path:
    """`<user data dir>/battlehoned/sync/device.json`: the device token."""
    return platformdirs.user_data_path(names.USER_FOLDER) / _FOLDER / _DEVICE


def state_path() -> Path:
    """`<user data dir>/battlehoned/sync/state.json`: scopes, pause, sent items, log."""
    return platformdirs.user_data_path(names.USER_FOLDER) / _FOLDER / _STATE


# ─── checks ──────────────────────────────────────────────────────────────────

_HOST = re.compile(r"(?=.{1,253}\Z)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}")
_PUBLISHABLE = re.compile(r"sb_publishable_[A-Za-z0-9_-]{8,200}")
_JWT = re.compile(r"[A-Za-z0-9_-]{10,2000}\.[A-Za-z0-9_-]{10,2000}\.[A-Za-z0-9_-]{10,2000}")
_CODE = re.compile(r"wli_[0-9a-f]{64}")
_TOKEN = re.compile(r"wld_[0-9a-f]{64}")


def check_url(url: str) -> str:
    """The site's address as `https://<host>`, or `SyncSettingsError`: https
    only, a host name (no address, port, user, path, query or fragment)."""
    text = url.strip()
    try:
        parts = urllib.parse.urlsplit(text)
        port = parts.port
    except ValueError:
        raise SyncSettingsError("that is not a web address") from None
    host = (parts.hostname or "").lower()
    if (
        parts.scheme != "https"
        or port is not None
        or parts.username is not None
        or parts.password is not None
        or parts.path not in ("", "/")
        or parts.query
        or parts.fragment
        or not _HOST.fullmatch(host)
    ):
        raise SyncSettingsError(
            "the site's address is https:// and a host name only, as the site shows it "
            "(such as https://abcdefgh.supabase.co); no port, path or other part"
        )
    return f"https://{host}"


def _jwt_role(key: str) -> object:
    try:
        payload = key.split(".")[1]
        data = base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4))
        body = json.loads(data)
    except (ValueError, IndexError):
        return None
    return body.get("role") if isinstance(body, dict) else None


def check_key(key: str) -> str:
    """The site's publishable key, or `SyncSettingsError`. A secret key is
    refused, so it is never kept or sent: it would bypass row-level security."""
    text = key.strip()
    if text.startswith("sb_secret_"):
        raise SyncSettingsError(
            "that is a secret key; battlehoned takes the site's publishable key only "
            "(sb_publishable_...). Keep the secret key off this computer's battlehoned settings"
        )
    if _PUBLISHABLE.fullmatch(text):
        return text
    if _JWT.fullmatch(text):
        role = _jwt_role(text)
        if role == "anon":
            return text
        raise SyncSettingsError(
            "that key is not the site's public (anon) key; battlehoned takes the publishable key only"
        )
    raise SyncSettingsError(
        "the site's key is its publishable key, sb_publishable_ and letters, digits, '-' or '_'"
    )


def check_code(code: str) -> str:
    """An invite code as the site shows it (`wli_` and 64 hex digits), or
    `SyncSettingsError` (the code is never quoted)."""
    text = code.strip()
    if not _CODE.fullmatch(text):
        raise SyncSettingsError(
            "an invite code is wli_ and 64 letters a-f and digits, as the site shows it; "
            "that is not one"
        )
    return text


# ─── the setup line (M28-10) ─────────────────────────────────────────────────

SETUP_PREFIX: Final = "wls1."
NEW_SETUP: Final = (
    "make a new setup command on My account on the site and run it (`battlehoned sync setup`)"
)
"""What every message about a missing or refused login tells the player to do."""
OFFICIAL_HOST: Final = "prfydbxypuuhdctkehzx.supabase.co"
OFFICIAL_WEB: Final = "https://battlehoned.com"
"""The official project's database host and the web app players visit for it:
the one pair battlehoned knows without being told (`web_address`)."""
OLD_WEB_HOSTS: Final = ("wowlab-peach.vercel.app",)
"""Where the web app lived before it had its own domain (M30-15). It stays
the project's for good, so that nobody else can ever answer there for a
computer set up from it; a saved web address on one of these is read as
`OFFICIAL_WEB`, and the player's file is not rewritten."""
MAX_SETUP_LINE: Final = 2048
"""The longest setup line read; one with the site's real values is about 250."""
_BASE64URL = re.compile(r"[A-Za-z0-9_-]+")


class SetupLine:
    """What the site's one line to paste holds: its address, its publishable
    key, a one-time login code and, unless it is an older line, the address
    of the web app (`web`). `repr` shows the addresses only, and it cannot be
    pickled or copied."""

    __slots__ = ("code", "key", "url", "web")

    def __init__(self, url: str, key: str, code: str, web: str | None = None) -> None:
        self.url = url
        self.key = key
        self.code = code
        self.web = web

    @override
    def __repr__(self) -> str:
        return f"SetupLine(url={self.url!r}, web={self.web!r}, key=<hidden>, code=<hidden>)"

    @override
    def __reduce_ex__(self, protocol: Any) -> Any:
        raise TypeError("a setup line is never pickled or copied")


def is_setup_line(text: str) -> bool:
    return text.strip().startswith(SETUP_PREFIX)


def parse_setup_line(line: str) -> SetupLine:
    """A setup line: `wls1.` and the unpadded base64url of three or four lines
    of ASCII, the site's `https://<host>`, its publishable key, a login code
    and the web app's `https://<host>` (older lines have none), each as
    `check_url`, `check_key` and `check_code` take it and with nothing around
    it. Anything else is `SyncSettingsError`; no message quotes the
    line, since it holds the code. Reads nothing, sends nothing."""
    broken = SyncSettingsError(
        "that setup line is incomplete or changed; copy the whole command again from My account "
        "on the site"
    )
    text = line.strip()
    body = text.removeprefix(SETUP_PREFIX)
    if len(text) > MAX_SETUP_LINE or body == text or not _BASE64URL.fullmatch(body):
        raise broken
    try:
        held = base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)).decode("ascii")
        url, key, code, *rest = held.split("\n")
    except ValueError:  # bad base64, not ASCII, or too few fields
        raise broken from None
    if len(rest) > 1 or check_url(url) != url or check_key(key) != key or check_code(code) != code:
        raise broken
    web = rest[0] if rest else None
    if web is not None and check_url(web) != web:
        raise broken
    return SetupLine(url, key, code, web)


# ─── secrets ─────────────────────────────────────────────────────────────────


class DeviceToken:
    """The device token `redeem_invite` returned, and the site it is for.
    `repr` and `str` never show the token; `secret()` is the one way to read
    it. It cannot be pickled or copied."""

    __slots__ = ("_token", "created_at", "url")

    def __init__(self, token: str, url: str, created_at: str) -> None:
        if not _TOKEN.fullmatch(token):
            raise SyncSettingsError("the site gave a device token battlehoned cannot use")
        self._token = token
        self.url = check_url(url)
        self.created_at = created_at

    def secret(self) -> str:
        return self._token

    @override
    def __repr__(self) -> str:
        return f"DeviceToken(url={self.url!r}, token=<hidden>)"

    @override
    def __str__(self) -> str:
        return self.__repr__()

    @override
    def __reduce_ex__(self, protocol: Any) -> Any:
        raise TypeError("a device token is never pickled or copied")


class RpcRequest:
    """One RPC call: the https address, headers and JSON body. The body may
    hold the device token or the invite code, so `repr` shows the address
    only, and it cannot be pickled or copied."""

    __slots__ = ("body", "headers", "url")

    def __init__(self, url: str, headers: Mapping[str, str], body: bytes) -> None:
        self.url = url
        self.headers = headers
        self.body = body

    @override
    def __repr__(self) -> str:
        return f"RpcRequest(POST {self.url})"

    @override
    def __reduce_ex__(self, protocol: Any) -> Any:
        raise TypeError("a sync request is never pickled or copied")


Send = Callable[[RpcRequest], httpsget.Reply]


# ─── private files ───────────────────────────────────────────────────────────


def _refuse_place(folder: Path) -> None:
    try:
        refuse_install(folder, _WHAT)
    except LookLocationError as exc:
        raise SyncError(f"refused: {exc}; nothing was written") from None
    if folder.is_symlink():
        raise SyncError(f"{folder} is a link; battlehoned writes only into a real folder")


def _write_private(path: Path, data: bytes, *, outside: bool = False) -> None:
    """`data` into `path`, whole, 0600, through a new temporary file beside
    it (`O_EXCL`, no link followed) moved into place. Refused, nothing
    written, when the folder is in a game install or is a link, or `path` is
    a link or not a regular file."""
    folder = path.parent
    _refuse_place(folder)
    try:
        make_private_dirs(folder, outside=outside)
    except OSError as exc:
        raise SyncError(f"{folder}: {exc.strerror or exc}") from None
    _refuse_place(folder)
    if path.is_symlink() or (path.exists() and not path.is_file()):
        raise SyncError(f"{path} is not a plain file; nothing was written")
    tmp = folder / f".{path.name}.{uuid.uuid4().hex}.tmp"

    def move() -> None:
        tmp.replace(path)

    try:
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | _O_NOFOLLOW | _O_BINARY, 0o600)
        with os.fdopen(fd, "wb") as handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        retry_busy(move)
    except OSError as exc:
        raise SyncError(f"{path}: {exc.strerror or exc}") from None
    finally:
        tmp.unlink(missing_ok=True)


def _read_private(path: Path, *, owner_only: bool) -> bytes | None:
    """The bytes of `path`, None when there is none. Opened without following
    a link and without waiting; a file that is not a regular one, too large,
    or (with `owner_only`, on POSIX) readable by other users is refused."""
    if path.parent.is_symlink():
        raise SyncError(f"{path.parent} is a link; battlehoned reads only a real folder")

    def open_it() -> int:
        fd = os.open(path, os.O_RDONLY | _O_NOFOLLOW | _O_BINARY | _O_NONBLOCK)
        return fd

    try:
        fd = retry_busy(open_it)
    except FileNotFoundError:
        return None
    except OSError as exc:
        raise SyncError(f"{path} could not be read ({exc.strerror or exc})") from None
    with os.fdopen(fd, "rb") as handle:
        st = os.fstat(handle.fileno())
        if not stat.S_ISREG(st.st_mode):
            raise SyncError(f"{path} is not a plain file; it was not read")
        if st.st_size > _MAX_FILE_BYTES:
            raise SyncError(f"{path} is larger than battlehoned reads; it was not read")
        if owner_only and os.name == "posix" and st.st_mode & 0o077:
            raise SyncError(
                f"{path} can be read by other users of this computer, so battlehoned does not use "
                f"it; {NEW_SETUP}"
            )
        return handle.read(_MAX_FILE_BYTES + 1)[:_MAX_FILE_BYTES]


def _remove_private(path: Path) -> bool:
    _refuse_place(path.parent)
    if not path.exists() and not path.is_symlink():
        return False
    if path.is_symlink() or not path.is_file():
        raise SyncError(f"{path} is not a plain file; it was left alone")
    try:
        path.unlink()
    except FileNotFoundError:
        return False
    except OSError as exc:
        raise SyncError(f"{path}: {exc.strerror or exc}") from None
    return True


def _now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


# ─── the site ────────────────────────────────────────────────────────────────


class _Model(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class Site(_Model):
    """The site battlehoned syncs with: its address, its publishable key, and
    where each came from (`config`, `env`)."""

    url: str
    key: str
    url_from: Literal["config", "env"]
    key_from: Literal["config", "env"]

    @property
    def host(self) -> str:
        return urllib.parse.urlsplit(self.url).hostname or ""


class _SiteFile(_Model):
    version: Literal[1] = 1
    url: str | None = None
    key: str | None = None
    web: str | None = None
    """The web app of `url`, from a setup line; battlehoned sends nothing to it."""


def read_site_file() -> _SiteFile:
    """What `battlehoned sync config` kept (an empty one when nothing is)."""
    path = site_path()
    data = _read_private(path, owner_only=False)
    if data is None:
        return _SiteFile()
    try:
        kept = _SiteFile.model_validate_json(data)
    except ValidationError:
        raise SyncError(
            f"{path} is not a site battlehoned can read; set it again with `battlehoned sync config`"
        ) from None
    return _SiteFile(
        url=None if kept.url is None else check_url(kept.url),
        key=None if kept.key is None else check_key(kept.key),
        web=None if kept.web is None else check_url(kept.web),
    )


def save_site(url: str | None, key: str | None, web: str | None = None) -> Path:
    """Keep the site's address, key and/or web app address (each checked
    first), keeping the others as they were; return the file's path. A new
    `url` drops the old site's web address."""
    kept = read_site_file()
    same = url is None or check_url(url) == kept.url
    new = _SiteFile(
        url=check_url(url) if url is not None else kept.url,
        key=check_key(key) if key is not None else kept.key,
        web=check_url(web) if web is not None else (kept.web if same else None),
    )
    path = site_path()
    text = new.model_dump_json(exclude_none=True) + "\n"
    _write_private(path, text.encode("utf-8"), outside=True)
    return path


def load_site(env: Mapping[str, str] | None = None) -> Site | None:
    """The site: `BATTLEHONED_SYNC_URL` and `BATTLEHONED_SYNC_KEY` when set, else what
    `battlehoned sync config` kept; None when either part is missing."""
    environ = os.environ if env is None else env
    kept = read_site_file()
    env_url = environ.get(ENV_URL, "").strip()
    env_key = environ.get(ENV_KEY, "").strip()
    url = check_url(env_url) if env_url else kept.url
    key = check_key(env_key) if env_key else kept.key
    if url is None or key is None:
        return None
    return Site(
        url=url,
        key=key,
        url_from="env" if env_url else "config",
        key_from="env" if env_key else "config",
    )


def web_address(site: Site) -> str | None:
    """The web page a player visits for `site`: the one its setup line gave,
    else the official web app for the official project, else None. Never the
    database address `site.url`, which is not a page. Only ever opened in a
    browser or shown; battlehoned sends it nothing."""
    kept = read_site_file()
    if kept.url == site.url and kept.web is not None:
        host = (urllib.parse.urlsplit(kept.web).hostname or "").lower()
        return OFFICIAL_WEB if host in OLD_WEB_HOSTS else kept.web
    return OFFICIAL_WEB if site.host == OFFICIAL_HOST else None


def site_label(site: Site) -> str:
    """How messages name the site: the web page's host with the database
    host its data goes to, or the database host alone when no web address is
    known. The database host is always there, so a setup line's web address
    can never hide where data goes."""
    web = web_address(site)
    if web is None:
        return site.host
    return f"{web.removeprefix('https://')} (data kept at {site.host})"


# ─── the device token ────────────────────────────────────────────────────────


def save_device(token: DeviceToken) -> Path:
    """Keep the device token (0600) under the user data directory."""
    body = {"version": 1, "url": token.url, "token": token.secret(), "created_at": token.created_at}
    path = device_path()
    _write_private(path, (json.dumps(body) + "\n").encode("ascii"))
    return path


def read_device() -> DeviceToken | None:
    """The kept device token, None when there is none. A file other users
    can read, or one battlehoned cannot read, raises and is never quoted."""
    path = device_path()
    data = _read_private(path, owner_only=True)
    if data is None:
        return None
    try:
        body = json.loads(data.decode("utf-8"))
        if not isinstance(body, dict):
            raise TypeError
        token, url, created = body["token"], body["url"], body.get("created_at", "")
        if not all(isinstance(v, str) for v in (token, url, created)):
            raise TypeError
        return DeviceToken(token, url, created)
    except (ValueError, KeyError, TypeError, UnicodeDecodeError):
        raise SyncError(
            f"{path} does not hold a device token battlehoned can use; {NEW_SETUP}"
        ) from None


def clear_device() -> bool:
    """Forget the device token; whether there was one."""
    return _remove_private(device_path())


# ─── the state ───────────────────────────────────────────────────────────────


class CharacterScopes(_Model):
    """One character's opt-in: the flavor folder, account folder and
    `<realm folder>/<character folder>` that name it in the install, and the
    scopes it is synced for (none: not synced)."""

    flavor: str = Field(max_length=256)
    account: str = Field(max_length=256)
    character: str = Field(max_length=512)
    scopes: list[syncpacket.Scope] = Field(default_factory=list, max_length=5)
    set_at: str


class KeptRealm(_Model):
    """The realm a combat log gave one character, kept so a quiet session (a
    log that does not name the character) does not lose it (M30-02). By
    install, flavor, account and character folder, and the SHA-256 of the
    record's own GUID, so a character made again under the same name is not
    taken for it. The player's own realm only, in this local file; never
    sent as such. `seen_ns` is the modification time of the log the line came
    from: a line from a newer log replaces it, an older one does not."""

    install: str = Field(max_length=1024)
    flavor: str = Field(max_length=256)
    account: str = Field(max_length=256)
    character: str = Field(max_length=512)
    guid_sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    realm: str = Field(min_length=1, max_length=255)
    seen_ns: int = Field(ge=0)


class ConsentRow(_Model):
    """One character and the scopes the player's yes in `battlehoned setup` named."""

    flavor: str = Field(max_length=256)
    account: str = Field(max_length=256)
    character: str = Field(max_length=512)
    scopes: list[syncpacket.Scope] = Field(default_factory=list, max_length=5)


class Consent(_Model):
    """What the player said yes to in `battlehoned setup` (M30-02), kept apart from
    `SyncState.shown`: tied to the login (the site and a digest of the device
    token) and to the characters and scopes the question named. A new login,
    another game version, a character or a scope added later is not covered."""

    url: str = Field(max_length=2048)
    token_sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    rows: list[ConsentRow] = Field(default_factory=list, max_length=2000)
    at: str


def token_digest(token: DeviceToken) -> str:
    """SHA-256 of the device token: what ties a consent to one login without
    keeping the token a second time."""
    return hashlib.sha256(token.secret().encode("ascii")).hexdigest()


class RealmSearched(_Model):
    """That the older combat logs were searched for a character's realm and
    named none, when the newest log was `newest_ns` old and there were `count`
    logs: the search is made again only when a new log appears (M30-02)."""

    install: str = Field(max_length=1024)
    flavor: str = Field(max_length=256)
    account: str = Field(max_length=256)
    character: str = Field(max_length=512)
    guid_sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    count: int = Field(ge=0)
    newest_ns: int = Field(ge=0)


class SentItem(_Model):
    """One item the site accepted: its SHA-256 as sent, its status (a
    match's `provisional` or `final`, None for a character), and when."""

    sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    status: Literal["provisional", "final"] | None = None
    sent_at: str
    level_unknown: bool = False
    """A match the site has been given no level for. False in a state kept
    before M26-42, when every match sent had its level."""


class RecapLink(_Model):
    """A match the site wrote, and the id of its recap there."""

    match_id: str = Field(pattern=r"^[0-9a-f]{64}$")
    recap_id: str | None = Field(
        default=None,
        pattern=r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$",
    )


class LogEntry(_Model):
    """One sync: when, to which host, what came of it (`sent`, `refused`
    by the site, `failed` to reach it, or `withheld` by battlehoned because it
    held an identifier's shape), and what went. Never a packet's
    contents or the token."""

    at: str
    host: str
    outcome: Literal["sent", "refused", "failed", "withheld"]
    packets: int = 0
    matches: int = 0
    characters: int = 0
    reports: int = 0
    crew: int = 0
    requests: int = 0
    bytes: int = 0
    scopes: list[syncpacket.Scope] = Field(default_factory=list)
    recaps: list[RecapLink] = Field(default_factory=list)
    detail: str | None = None


MAX_PLANS_DONE: Final = 200

PlanStep = Literal["applying", "applied", "refused"]


class PlanDone(_Model):
    """A plan from the site this computer took up (ADR-0054): `applying`
    from just before it runs, then what came of it. A plan id kept here is
    never run again, and `marked` says whether the site has been told (an
    untold outcome is told again at the next fetch). `snapshot` is the
    snapshot the write gate took first, when it wrote into the install."""

    id: str
    step: PlanStep
    at: str
    snapshot: str | None = None
    marked: bool = False


class SyncState(_Model):
    """Everything `battlehoned sync` remembers between runs. What was sent is
    kept per site address (`sent`, keyed by the address the device token was
    issued for): another site never counts as having an item, and a new
    login to a site forgets that site's (`without_sent`), since the invite
    may be another account's."""

    version: Literal[2] = 2
    paused: bool = False
    shown: bool = False
    crew_shown: list[tuple[str, str]] = Field(default_factory=list)
    """The `(flavor, account)` crew books whose items were in a packet shown
    and sent, apart from `shown`: a book not in it is shown before it goes."""
    requests: bool = False
    """Whether the site's read requests are answered (M27-23): off until the
    player runs `battlehoned sync requests on` here."""
    characters: list[CharacterScopes] = Field(default_factory=list)
    sent: dict[str, dict[str, SentItem]] = Field(default_factory=dict)
    log: list[LogEntry] = Field(default_factory=list)
    plans: list[PlanDone] = Field(default_factory=list)
    """The plans from the site taken up here, newest last, at most
    `MAX_PLANS_DONE`: so no plan runs twice, and each outcome is told once."""
    consent: Consent | None = None
    """`battlehoned setup`'s yes for this login (M30-02); None after a new login."""
    searched: list[RealmSearched] = Field(default_factory=list, max_length=2000)
    realms: list[KeptRealm] = Field(default_factory=list, max_length=2000)
    """Realms kept from combat logs (M30-02); a state file without them loads."""

    def with_consent(self, token: DeviceToken, rows: Sequence[ConsentRow], at: str) -> SyncState:
        """This state with `rows` added to the consent of this login (one that
        belongs to another login is replaced)."""
        digest = token_digest(token)
        held: dict[tuple[str, str, str], set[str]] = {}
        if self.consent is not None and (self.consent.url, self.consent.token_sha256) == (
            token.url,
            digest,
        ):
            for r in self.consent.rows:
                held.setdefault((r.flavor, r.account, r.character), set()).update(r.scopes)
        for r in rows:
            held.setdefault((r.flavor, r.account, r.character), set()).update(r.scopes)
        kept = [
            ConsentRow(
                flavor=f,
                account=a,
                character=c,
                scopes=[x for x in SCOPES if x in scopes],
            )
            for (f, a, c), scopes in sorted(held.items())
        ]
        return self.model_copy(
            update={"consent": Consent(url=token.url, token_sha256=digest, rows=kept, at=at)}
        )

    def may_send(
        self,
        token: DeviceToken | None,
        flavor: str,
        account: str,
        character: str,
        scope: str,
    ) -> bool:
        """The one question every send without a showing asks (M30-02): the
        first packet of this login was shown (`shown`, by `battlehoned sync`), or
        the player's yes in `battlehoned setup` for this login named this character
        and scope. Another game version, a character or a scope added later,
        and a new login are not covered."""
        if self.shown:
            return True
        c = self.consent
        if c is None or token is None:
            return False
        if (c.url, c.token_sha256) != (token.url, token_digest(token)):
            return False
        return any(
            (r.flavor, r.account, r.character) == (flavor, account, character) and scope in r.scopes
            for r in c.rows
        )

    def any_consent(self, token: DeviceToken | None) -> bool:
        """Whether this login has been agreed to at all, for anything."""
        if self.shown:
            return True
        c = self.consent
        return (
            c is not None
            and token is not None
            and (c.url, c.token_sha256) == (token.url, token_digest(token))
            and bool(c.rows)
        )

    def searched_for(
        self, install: str, flavor: str, account: str, character: str, guid_sha256: str
    ) -> RealmSearched | None:
        for row in self.searched:
            if (row.install, row.flavor, row.account, row.character, row.guid_sha256) == (
                install,
                flavor,
                account,
                character,
                guid_sha256,
            ):
                return row
        return None

    def with_searched(self, row: RealmSearched) -> SyncState:
        rest = [
            r
            for r in self.searched
            if (r.install, r.flavor, r.account, r.character)
            != (row.install, row.flavor, row.account, row.character)
        ]
        return self.model_copy(update={"searched": [*rest, row][-2000:]})

    def kept_realm(
        self, install: str, flavor: str, account: str, character: str, guid_sha256: str
    ) -> KeptRealm | None:
        for row in self.realms:
            if (row.install, row.flavor, row.account, row.character) == (
                install,
                flavor,
                account,
                character,
            ):
                return row if row.guid_sha256 == guid_sha256 else None
        return None

    def with_realm(self, row: KeptRealm) -> SyncState:
        """This state with `row` in place of the same character's, unless the
        one kept came from a newer log."""
        old = self.kept_realm(row.install, row.flavor, row.account, row.character, row.guid_sha256)
        if old is not None and old.seen_ns > row.seen_ns:
            return self
        rest = [
            r
            for r in self.realms
            if (r.install, r.flavor, r.account, r.character)
            != (row.install, row.flavor, row.account, row.character)
        ]
        return self.model_copy(update={"realms": [*rest, row][-2000:]})

    def plan_done(self, plan_id: str) -> PlanDone | None:
        for row in self.plans:
            if row.id == plan_id:
                return row
        return None

    def with_plan(self, row: PlanDone) -> SyncState:
        """This state with `row` in place of the same plan's (or added)."""
        rest = [r for r in self.plans if r.id != row.id]
        return self.model_copy(update={"plans": [*rest, row][-MAX_PLANS_DONE:]})

    def without_plan(self, plan_id: str) -> SyncState:
        """This state without the plan's row: it was left waiting, to run later."""
        return self.model_copy(update={"plans": [r for r in self.plans if r.id != plan_id]})

    def scopes_for(self, flavor: str, account: str, character: str) -> CharacterScopes | None:
        for row in self.characters:
            if (row.flavor, row.account, row.character) == (flavor, account, character):
                return row
        return None

    def with_scopes(self, row: CharacterScopes) -> SyncState:
        """This state with `row` in place of the same character's (dropped
        when it has no scope)."""
        rest = [
            r
            for r in self.characters
            if (r.flavor, r.account, r.character) != (row.flavor, row.account, row.character)
        ]
        kept = [*rest, row] if row.scopes else rest
        return self.model_copy(update={"characters": kept})

    def with_log(self, entry: LogEntry) -> SyncState:
        return self.model_copy(update={"log": [*self.log, entry][-MAX_LOG:]})

    def with_sent(self, items: Sequence[syncpacket.SyncItem], at: str, dest: str) -> SyncState:
        """This state with `items` remembered as accepted by the site at
        `dest` (a device token's address)."""
        sent = dict(self.sent.get(dest, {}))
        for item in items:
            status: Literal["provisional", "final"] | None = None
            level_unknown = False
            if isinstance(item, syncpacket.MatchSummary):
                status = item.status
                was = sent.get(item_key(item))
                # A level once sent stays on the site, so it stays known here.
                level_unknown = item.level is None and (was is None or was.level_unknown)
            sent[item_key(item)] = SentItem(
                sha256=item_sha256(item),
                status=status,
                sent_at=at,
                level_unknown=level_unknown,
            )
        if len(sent) > _MAX_SENT:
            order = sorted(sent, key=lambda k: sent[k].sent_at)
            for key in order[: len(sent) - _MAX_SENT]:
                del sent[key]
        return self.model_copy(update={"sent": self.sent | {dest: sent}})

    def crew_sent_of(self, ref: syncpacket.CharacterRef, dest: str | None = None) -> list[str]:
        """The keys of the crew items remembered as sent for the character
        `ref` (at `dest`, or at any site)."""
        who = [ref.region, ref.realm, ref.name]
        found: list[str] = []
        for site, items in self.sent.items():
            if dest is not None and site != dest:
                continue
            for key in items:
                if key.startswith("crew:"):
                    try:
                        if json.loads(key[5:])[:3] == who:
                            found.append(key)
                    except ValueError:
                        continue
        return found

    def without_crew_of(self, ref: syncpacket.CharacterRef, dest: str) -> SyncState:
        """This state with the character's crew items forgotten as sent to
        `dest`, so the next sync sends them again: a page 1 of the crew list
        deletes the character's other crew rows on the site, and this
        computer's later items must come back."""
        drop = set(self.crew_sent_of(ref, dest))
        if not drop:
            return self
        kept = {k: v for k, v in self.sent.get(dest, {}).items() if k not in drop}
        return self.model_copy(update={"sent": self.sent | {dest: kept}})

    def without_sent(self, dest: str) -> SyncState:
        """This state with nothing remembered as sent to the site at `dest`."""
        return self.model_copy(update={"sent": {k: v for k, v in self.sent.items() if k != dest}})

    def is_new(self, item: syncpacket.SyncItem, dest: str | None) -> bool:
        """Whether `item` differs from what the site at `dest` last accepted
        under its key (every item is new when `dest` is None). A provisional
        match is never new once its final one was sent, and neither is that
        match read again with its level no longer known."""
        was = self.sent.get(dest, {}).get(item_key(item)) if dest is not None else None
        if was is None:
            return True
        if (
            isinstance(item, syncpacket.MatchSummary)
            and was.status == "final"
            and (item.status == "provisional" or (item.level is None and not was.level_unknown))
        ):
            return False
        return was.sha256 != item_sha256(item)


def _migrate_state(body: object) -> object:
    """A version 1 state (its `sent` not kept per site) as version 2. Its
    sent items are kept as the current login's when this computer is logged
    in, else dropped: at worst an item is sent again, never withheld from a
    site that does not have it."""
    if not isinstance(body, dict) or body.get("version", 1) != 1:
        return body
    flat = body.get("sent")
    try:
        token = read_device()
    except SyncError:
        token = None
    sent = {token.url: flat} if token is not None and isinstance(flat, dict) and flat else {}
    return body | {"version": 2, "sent": sent}


def read_state() -> SyncState:
    """The kept state (an empty one when there is none). A version 1 state
    is read as version 2 (`_migrate_state`) and written so at the next save."""
    path = state_path()
    data = _read_private(path, owner_only=True)
    if data is None:
        return SyncState()
    try:
        return SyncState.model_validate(_migrate_state(json.loads(data.decode("utf-8"))))
    except (ValidationError, ValueError, UnicodeDecodeError):
        raise SyncStateUnreadableError(
            f"{path} is not a sync state battlehoned can read; nothing was sent. Move it aside and "
            "set your scopes again with `battlehoned sync scopes`"
        ) from None


def save_state(state: SyncState) -> Path:
    """Write `state` whole. A change to the kept state goes through
    `update_state`: a plain read then save loses what another process wrote
    between the two."""
    path = state_path()
    _write_private(path, (state.model_dump_json() + "\n").encode("utf-8"))
    return path


def state_lock_path() -> Path:
    """`<user data dir>/battlehoned/sync/state.lock`: held while the state is changed."""
    return state_path().with_name(_STATE_LOCK)


@contextlib.contextmanager
def state_locked() -> Iterator[None]:
    """Hold the state lock, for a change that must go with another file
    (`sync login`'s token); `update_state` otherwise. Not reentrant: nothing
    under it may call `update_state`. A lock that stays held is `SyncError`."""
    path = state_lock_path()
    try:
        with _locked(path, _STATE_LOCK_WAIT_S) as held:
            if not held:
                raise SyncError(
                    "another battlehoned on this computer kept the sync state busy, so it was "
                    "not changed; run this again"
                )
            yield
    except OSError as exc:
        raise SyncError(f"{path}: {exc.strerror or exc}") from None


def update_state(change: Callable[[SyncState], SyncState]) -> SyncState:
    """Read the kept state, apply `change` to it and save what it returns (when
    that differs), all under the state lock, so the companion and a hand-run
    `battlehoned sync` never overwrite each other's changes. `change` must be quick
    (no network, no question) and must not call `update_state` itself."""
    with state_locked():
        was = read_state()
        now = change(was)
        if now != was:
            save_state(now)
        return now


# ─── packets ─────────────────────────────────────────────────────────────────


def _canonical(value: object) -> bytes:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), sort_keys=True).encode(
        "utf-8"
    )


def character_key(ref: syncpacket.CharacterRef) -> str:
    """The key a character is known by here: region, realm and name."""
    return "character:" + json.dumps([ref.region, ref.realm, ref.name], ensure_ascii=False)


def item_key(item: syncpacket.SyncItem) -> str:
    """The key an item is remembered by: a match by its id, a character by
    region, realm and name, a report by its character and kind."""
    if isinstance(item, syncpacket.MatchSummary):
        return f"match:{item.match_id}"
    if isinstance(item, syncpacket.ReportItem):
        ref = item.character
        return "report:" + json.dumps(
            [ref.region, ref.realm, ref.name, item.kind], ensure_ascii=False
        )
    if isinstance(item, syncpacket.CrewItem):
        ref = item.character
        return "crew:" + json.dumps(
            [ref.region, ref.realm, ref.name, item.kind, item.subject], ensure_ascii=False
        )
    return character_key(item.character)


def item_sha256(item: syncpacket.SyncItem) -> str:
    """The item's digest as sent. A report's leaves out `synced_at`, which
    is the time of each run: an unchanged report is not sent again."""
    exclude = (
        {"synced_at"} if isinstance(item, syncpacket.ReportItem | syncpacket.CrewItem) else None
    )
    return hashlib.sha256(_canonical(item.model_dump(mode="json", exclude=exclude))).hexdigest()


def packet_bytes(packet: syncpacket.SyncPacket) -> bytes:
    """The packet as it is sent and shown: its JSON, keys in model order."""
    return json.dumps(
        packet.model_dump(mode="json"), ensure_ascii=False, separators=(",", ":")
    ).encode("utf-8")


def _scopes_needed(item: syncpacket.SyncItem) -> set[syncpacket.Scope]:
    if isinstance(item, syncpacket.MatchSummary):
        return {"matches"}
    if isinstance(item, syncpacket.ReportItem):
        return {"reports"}
    if isinstance(item, syncpacket.CrewItem):
        return {"crew"}
    needed: set[syncpacket.Scope] = set()
    if item.gear is not None or item.talents is not None:
        needed.add("gear_talents")
    if item.binds is not None:
        needed.add("binds_macros")
    return needed


def scopes_needed(item: syncpacket.SyncItem) -> set[syncpacket.Scope]:
    """The scopes an item needs its character opted into."""
    return _scopes_needed(item)


def packets_of(
    items: Sequence[syncpacket.SyncItem],
    allowed: Mapping[str, Sequence[syncpacket.Scope]],
    *,
    owners: Sequence[str] | None = None,
) -> list[syncpacket.SyncPacket]:
    """`items` in packets of at most `syncpacket.MAX_ITEMS` items and
    `MAX_PACKET_BYTES` bytes. `allowed` is each opted-in character's scopes,
    by a key the caller chooses; `owners[i]` is the key of the character
    `items[i]` belongs to (by default `character_key` of the item's own
    character). An item that needs a scope its owner was not opted into, or
    whose owner has no entry, raises `SyncError` and nothing is built. Each
    packet declares only the scopes its items need. Report items travel in
    packets of their own, after the others (the site's `sync_reports` takes
    the `reports` scope alone, `sync_crew` the `crew` scope alone, and
    `sync_ingest` everything else); a packet
    is also held to `MAX_PACKET_BYTES` as the site measures it (`jsonb`
    text, `syncpacket.body_bytes`)."""
    if owners is not None and len(owners) != len(items):
        raise ValueError("owners names one key per item")
    for index, item in enumerate(items):
        c = item.character
        key = owners[index] if owners is not None else character_key(c)
        needed = _scopes_needed(item)
        if not needed:
            raise SyncError(f"an item for {c.name} holds nothing a scope covers; nothing was sent")
        missing = needed - set(allowed.get(key, ()))
        if missing:
            raise SyncError(
                f"an item for {c.name} needs scope {', '.join(sorted(missing))}, which that "
                "character is not opted into; nothing was sent"
            )
    out: list[syncpacket.SyncPacket] = []

    def build(
        batch: list[syncpacket.SyncItem], need: set[syncpacket.Scope]
    ) -> syncpacket.SyncPacket:
        scopes = [s for s in SCOPES if s in need]
        return syncpacket.SyncPacket(
            client_version=_client_version(), scopes=scopes, items=list(batch)
        )

    # Each item is sized once, and a packet's size is its empty envelope
    # (which depends on its scopes only) plus its items and the separators
    # between them, in both measures. Building and dumping the growing batch
    # for each item made this quadratic; the splits are the same.
    bases: dict[frozenset[syncpacket.Scope], tuple[int, int]] = {}

    def base_of(need: frozenset[syncpacket.Scope]) -> tuple[int, int]:
        if need not in bases:
            empty = build([], set(need))
            bases[need] = (
                len(packet_bytes(empty)),
                syncpacket.body_bytes(empty.model_dump(mode="json")),
            )
        return bases[need]

    reports = [i for i in items if isinstance(i, syncpacket.ReportItem)]
    crew = [i for i in items if isinstance(i, syncpacket.CrewItem)]
    others = [i for i in items if not isinstance(i, syncpacket.ReportItem | syncpacket.CrewItem)]
    for stream in (others, reports, crew):
        batch: list[syncpacket.SyncItem] = []
        need: frozenset[syncpacket.Scope] = frozenset()
        plain = jsonb = 0  # the batch's items, with their separators
        for item in stream:
            dumped = item.model_dump(mode="json")
            item_plain = len(
                json.dumps(dumped, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            )
            item_jsonb = syncpacket.body_bytes(dumped)
            item_need = frozenset(_scopes_needed(item))
            if batch:
                trial_need = need | item_need
                base_plain, base_jsonb = base_of(trial_need)
                if (
                    len(batch) + 1 > syncpacket.MAX_ITEMS
                    or base_plain + plain + 1 + item_plain > MAX_PACKET_BYTES
                    or base_jsonb + jsonb + 2 + item_jsonb > MAX_PACKET_BYTES
                ):
                    out.append(build(batch, set(need)))
                    batch, need, plain, jsonb = [], frozenset(), 0, 0
                    trial_need = item_need
            else:
                trial_need = item_need
            plain += item_plain + (1 if batch else 0)
            jsonb += item_jsonb + (2 if batch else 0)
            batch.append(item)
            need = trial_need
        if batch:
            out.append(build(batch, set(need)))
    return out


def _client_version() -> str:
    version = re.sub(r"[^0-9A-Za-z.+-]", "-", __version__)[:32]
    return version or "0"


# ─── the calls ───────────────────────────────────────────────────────────────

# PostgREST's error body: {"code": "...", "message": "...", ...}. The codes
# the sync functions raise (the migration), and what each means here.
_AUTH_CODES = frozenset({"28000", "PGRST301", "PGRST302"})
_SCOPE_CODES = frozenset({"42501"})
_MESSAGE = re.compile(r"[ -~]{1,200}")


def urllib_send(request: RpcRequest) -> httpsget.Reply:
    """Send `request` with the standard library (the default transport):
    https to the request's own host only, no redirect followed."""
    host = urllib.parse.urlsplit(request.url).hostname or ""
    try:
        return httpsget.fetch(
            request.url,
            hosts={host},
            max_bytes=MAX_REPLY_BYTES,
            method="POST",
            headers=request.headers,
            body=request.body,
            timeout=_TIMEOUT_S,
            deadline_s=_DEADLINE_S,
            follow_redirects=False,
        )
    except httpsget.HttpsRefusedError:
        raise SyncUnavailableError(
            "the site's answer pointed to another address, which battlehoned does not follow; "
            "nothing more was sent"
        ) from None
    except httpsget.HttpsUnavailableError as exc:
        raise SyncUnavailableError(f"could not reach the site: {exc.kind}") from None


def _error_of(reply: httpsget.Reply) -> tuple[str | None, str | None]:
    """The PostgREST error code and message of a reply, each None when absent."""
    try:
        body = json.loads(reply.body.decode("utf-8"))
    except (ValueError, UnicodeDecodeError, RecursionError):
        return None, None
    if not isinstance(body, dict):
        return None, None
    code = body.get("code")
    message = body.get("message")
    code_s = code if isinstance(code, str) and re.fullmatch(r"[0-9A-Z]{5,8}", code) else None
    msg_s = message if isinstance(message, str) and _MESSAGE.fullmatch(message) else None
    return code_s, msg_s


def _call(site: Site, function: str, args: Mapping[str, object], send: Send | None) -> object:
    """One RPC call; the answer's JSON, or a `SyncError`."""
    url = f"{site.url}/rest/v1/rpc/{function}"
    httpsget.check_url(url, {site.host})
    request = RpcRequest(
        url,
        {
            "apikey": site.key,
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": f"battlehoned/{_client_version()}",
        },
        json.dumps(args, ensure_ascii=False, separators=(",", ":")).encode("utf-8"),
    )
    reply = (send or urllib_send)(request)
    if reply.too_large:
        raise SyncUnavailableError("the site's answer was larger than battlehoned reads")
    if 200 <= reply.status < 300:
        try:
            return json.loads(reply.body.decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            raise SyncUnavailableError("the site's answer was not JSON") from None
        except RecursionError:
            # Nested deeper than the parser goes (M27-23 security review).
            raise SyncUnavailableError("the site's answer was nested too deeply") from None
    code, message = _error_of(reply)
    said = f" ({message})" if message else ""
    if code in _AUTH_CODES or (code is None and reply.status in (401, 403)):
        raise SyncAuthError(f"the site refused this request{said}")
    if code == "PGRST202":
        raise SyncNotConfiguredError(
            f"the site at {site.host} has no {function}; check `battlehoned sync config`"
        )
    if code in _SCOPE_CODES:
        raise SyncRejectedError(f"the site refused the packet: a scope it needs is missing{said}")
    if reply.status >= 500 or code is None:
        raise SyncUnavailableError(f"the site answered with HTTP {reply.status}{said}")
    raise SyncRejectedError(f"the site refused the packet{said}")


_DEVICE_LIMIT = re.compile(r"a player keeps at most [0-9]+ devices; remove one first")


def _is_device_limit(reply: httpsget.Reply) -> bool:
    """Whether `reply` is `redeem_invite` refusing an eleventh computer."""
    code, message = _error_of(reply)
    return code == "54000" and message is not None and _DEVICE_LIMIT.fullmatch(message) is not None


def redeem(site: Site, code: str, *, send: Send | None = None) -> DeviceToken:
    """Trade a one-time invite code for this computer's device token
    (`redeem_invite`). An invalid, used or expired code is `SyncAuthError`."""
    checked = check_code(code)
    replies: list[httpsget.Reply] = []

    def tap(request: RpcRequest) -> httpsget.Reply:
        reply = (send or urllib_send)(request)
        replies.append(reply)
        return reply

    try:
        answer = _call(site, "redeem_invite", {"code": checked}, tap)
    except SyncError as exc:
        # The device limit is SQLSTATE 54000 with its own message, whatever the
        # HTTP status (PostgREST answers class 54 with 500) and so whatever
        # exception `_call` made of it; `create_invite`'s 54000 is another message.
        if replies and _is_device_limit(replies[-1]):
            raise SyncRejectedError(
                "ten computers are already connected to your account, so this one was not "
                "logged in and the code was not used. On the site, open Sync and setup, "
                "press Remove next to a computer you no longer use under Your computers, "
                "then run this again"
            ) from None
        if isinstance(exc, SyncAuthError):
            raise SyncAuthError(
                "the site refused the invite code: it is wrong, used, or more than a day old. "
                f"To get a new one, {NEW_SETUP}"
            ) from None
        raise
    if not isinstance(answer, str):
        raise SyncUnavailableError("the site did not answer with a device token")
    return DeviceToken(answer, site.url, _now())


class IngestResult(_Model):
    """What the site wrote for one packet: matches, characters and each
    match's recap (`sync_ingest`), or reports (`sync_reports`)."""

    matches: int = Field(default=0, ge=0)
    characters: int = Field(default=0, ge=0)
    reports: int = Field(default=0, ge=0)
    crew: int = Field(default=0, ge=0)
    recaps: list[RecapLink] = Field(default_factory=list, max_length=syncpacket.MAX_ITEMS)


def _token_for(site: Site, token: DeviceToken, what: str) -> None:
    """Refuse to send `token` anywhere but the site it was issued for."""
    if token.url != site.url:
        raise SyncNotLoggedInError(
            f"this computer is logged in to {urllib.parse.urlsplit(token.url).hostname}, not "
            f"{site.host}; {what}. To log in to this site, {NEW_SETUP}"
        )


_REVOKED = (
    "the site refused this computer's device token (it was revoked, or the site was "
    f"reset); {NEW_SETUP}, not `battlehoned sync login`"
)


_MAX_PLAN_PAGES = 20
_MAX_PLANS = 20
# A snapshot id as the store names one (the plans migration's check is the same).
_SNAPSHOT_ID = re.compile(r"\A[0-9]{8}T[0-9]{6}\.[0-9]{6}Z-[0-9a-f]{8}\Z")


def pending_plans(site: Site, token: DeviceToken, *, send: Send | None = None) -> list[object]:
    """This account's pending plans (`plans_pending`, M26-16), oldest first,
    as the site sent them: outgoing requests with the device token, one per
    page, each entry still to be checked by `syncplan.parse_plan`. The site
    pages them so each reply stays under `MAX_REPLY_BYTES` (a page's bodies
    add up to at most 192 KiB), and marks a plan past its 24 hours expired
    and leaves it out. At most 20 pages and 20 plans are read."""
    _token_for(site, token, "no plan was fetched")
    plans: list[object] = []
    after: str | None = None
    for _ in range(_MAX_PLAN_PAGES):
        args: dict[str, object] = {"device_token": token.secret()}
        if after is not None:
            args["after_id"] = after
        try:
            answer = _call(site, "plans_pending", args, send)
        except SyncAuthError:
            raise SyncAuthError(_REVOKED) from None
        page = answer.get("plans") if isinstance(answer, dict) else None
        more = answer.get("more") if isinstance(answer, dict) else None
        if not isinstance(page, list) or not isinstance(more, bool):
            raise SyncUnavailableError("the site's list of plans was not one battlehoned reads")
        plans.extend(page)
        if not more or not page or len(plans) >= _MAX_PLANS:
            break
        last = page[-1]
        last_id = last.get("id") if isinstance(last, dict) else None
        try:
            after = str(uuid.UUID(last_id)) if isinstance(last_id, str) else None
        except ValueError:
            after = None
        if after is None:
            break
    return plans


def claim_plan(
    site: Site, token: DeviceToken, plan_id: str, *, send: Send | None = None
) -> object | None:
    """Claim one pending plan for this computer (`plans_claim`, M28-04): the
    plan as the site holds it, to this computer alone, or None when it is
    not there to take (another of the player's computers claimed it, it was
    decided or deleted, or it expired). Only a claimed plan may be applied
    and marked, so two computers never both apply one plan."""
    _token_for(site, token, "no plan was claimed")
    checked = str(uuid.UUID(plan_id))
    try:
        answer = _call(
            site, "plans_claim", {"device_token": token.secret(), "plan_id": checked}, send
        )
    except SyncAuthError:
        raise SyncAuthError(_REVOKED) from None
    if answer is None:
        return None
    if not isinstance(answer, dict):
        raise SyncUnavailableError("the site's claimed plan was not one battlehoned reads")
    return answer


def release_plan(site: Site, token: DeviceToken, plan_id: str, *, send: Send | None = None) -> bool:
    """Give back a plan this computer claimed and cannot run yet
    (`plans_release`): it is pending again, for any of the player's
    computers. True when it was this computer's claimed plan."""
    _token_for(site, token, "the plan was not given back")
    checked = str(uuid.UUID(plan_id))
    try:
        answer = _call(
            site, "plans_release", {"device_token": token.secret(), "plan_id": checked}, send
        )
    except SyncAuthError:
        raise SyncAuthError(_REVOKED) from None
    if not isinstance(answer, bool):
        raise SyncUnavailableError("the site's answer to the release was not one battlehoned reads")
    return answer


def plans_lock_path() -> Path:
    """`<user data dir>/battlehoned/sync/plans.lock`: held while plans are taken."""
    return platformdirs.user_data_path(names.USER_FOLDER) / _FOLDER / _PLANS_LOCK


@contextlib.contextmanager
def _locked(path: Path, wait_s: float) -> Iterator[bool]:
    """An advisory lock on `path` (created empty beside the state), waited for
    up to `wait_s`; released when the process ends however it ends. Yields
    False, holding nothing, when another holder kept it all that time."""
    _refuse_place(path.parent)
    make_private_dirs(path.parent)
    fd = os.open(
        path,
        os.O_RDWR | os.O_CREAT | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_BINARY", 0),
        0o600,
    )
    try:
        deadline = time.monotonic() + wait_s
        while not (held := _try_lock(fd)) and time.monotonic() < deadline:
            time.sleep(_LOCK_POLL_S)
        try:
            yield held
        finally:
            if held:
                _unlock(fd)
    finally:
        os.close(fd)


@contextlib.contextmanager
def plans_lock() -> Iterator[bool]:
    """Hold this computer's plans lock while plans are taken, so two battlehoned
    processes (the companion and a hand-run `sync apply`) never both take a
    plan. Yields False, holding nothing, when another process holds it: the
    caller takes no plan then. An advisory lock on `plans_lock_path()`,
    released when the process ends however it ends."""
    with _locked(plans_lock_path(), 0.0) as held:
        yield held


if sys.platform == "win32":
    import msvcrt

    def _try_lock(fd: int) -> bool:
        os.lseek(fd, 0, os.SEEK_SET)
        try:
            msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)
        except OSError:
            return False
        return True

    def _unlock(fd: int) -> None:
        os.lseek(fd, 0, os.SEEK_SET)
        msvcrt.locking(fd, msvcrt.LK_UNLCK, 1)

else:
    import fcntl

    def _try_lock(fd: int) -> bool:
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            return False
        return True

    def _unlock(fd: int) -> None:
        fcntl.flock(fd, fcntl.LOCK_UN)


def mark_plan(
    site: Site,
    token: DeviceToken,
    plan_id: str,
    outcome: Literal["applied", "refused"],
    *,
    snapshot: str | None = None,
    send: Send | None = None,
) -> None:
    """Tell the site a plan was applied or refused on this computer
    (`plan_mark`, M26-16, ADR-0054), with the snapshot taken before it wrote
    into the install, when there is one, so the site can offer to undo it.
    A plan that is not this account's, or no longer pending, is
    `SyncRejectedError`."""
    _token_for(site, token, "the plan was not marked")
    checked = str(uuid.UUID(plan_id))
    args: dict[str, object] = {
        "device_token": token.secret(),
        "plan_id": checked,
        "outcome": outcome,
    }
    if snapshot is not None:
        if not _SNAPSHOT_ID.match(snapshot):
            raise ValueError("not a snapshot id")
        args["snapshot_id"] = snapshot
    try:
        answer = _call(site, "plan_mark", args, send)
    except SyncAuthError:
        raise SyncAuthError(_REVOKED) from None
    except SyncRejectedError:
        raise SyncRejectedError(
            "the site did not take the mark: the plan is no longer claimed by this computer "
            "there, or is not this account's"
        ) from None
    if answer != outcome:
        raise SyncUnavailableError("the site's answer to the mark was not one battlehoned reads")


def ingest(
    site: Site,
    token: DeviceToken,
    packet: syncpacket.SyncPacket,
    *,
    send: Send | None = None,
) -> IngestResult:
    """Send one packet with the device token: a packet of reports to
    `sync_reports`, any other to `sync_ingest`. The token is sent only to
    the site it was issued for."""
    if token.url != site.url:
        raise SyncNotLoggedInError(
            f"this computer is logged in to {urllib.parse.urlsplit(token.url).hostname}, not "
            f"{site.host}; nothing was sent. To log in to this site, {NEW_SETUP}"
        )
    data = packet_bytes(packet)
    kinds = redact.identifier_kinds(data)
    if kinds:
        raise SyncIdentifierError(
            f"the packet holds {', '.join(kinds)}, which battlehoned never sends; nothing was sent"
        )
    packet_obj = json.loads(data)
    function = {"reports": "sync_reports", "crew": "sync_crew"}.get(
        packet.scopes[0] if len(packet.scopes) == 1 else "", "sync_ingest"
    )
    try:
        answer = _call(site, function, {"device_token": token.secret(), "packet": packet_obj}, send)
    except SyncAuthError:
        raise SyncAuthError(
            "the site refused this computer's device token (it was revoked, or the site was "
            f"reset); nothing was written. To log in again, {NEW_SETUP}, not "
            "`battlehoned sync login`"
        ) from None
    # Each function's own counts must be there: the defaults are the other's.
    required = {"sync_reports": ("reports",), "sync_crew": ("crew",)}.get(
        function, ("matches", "characters")
    )
    try:
        if not isinstance(answer, dict) or any(k not in answer for k in required):
            raise ValueError("not the answer of this function")
        return IngestResult.model_validate(answer)
    except (ValidationError, ValueError):
        raise SyncUnavailableError(
            "the site's answer to the packet was not one battlehoned reads"
        ) from None


# ─── read requests (M27-23) ──────────────────────────────────────────────────

MAX_REQUESTS: Final = 5
"""At most this many read requests are answered in one run (the site keeps
at most five waiting per player)."""


def pending_requests(site: Site, token: DeviceToken, *, send: Send | None = None) -> list[object]:
    """This account's pending read requests (`requests_pending`, M27-23),
    oldest first, as the site sent them: one outgoing request with the device
    token, each entry still to be checked by `syncrequest.parse_request`. The
    site marks a request past its 24 hours expired and leaves it out; it
    returns only the requests of the device token's own player. At most
    `MAX_REQUESTS` are read; the rest wait for the next run."""
    _token_for(site, token, "no request was fetched")
    try:
        answer = _call(site, "requests_pending", {"device_token": token.secret()}, send)
    except SyncAuthError:
        raise SyncAuthError(_REVOKED) from None
    page = answer.get("requests") if isinstance(answer, dict) else None
    more = answer.get("more") if isinstance(answer, dict) else None
    if not isinstance(page, list) or not isinstance(more, bool):
        raise SyncUnavailableError("the site's list of read requests was not one battlehoned reads")
    return page[:MAX_REQUESTS]


def answer_request(
    site: Site,
    token: DeviceToken,
    request_id: str,
    *,
    result: Mapping[str, object] | None = None,
    reason: str | None = None,
    send: Send | None = None,
) -> int:
    """Send the answer to one read request (`request_answer`, M27-23): its
    cleaned report (`result`), or why it was refused (`reason`, one of
    `syncrequest.REASONS`); exactly one of them. A result holding an
    identifier's shape is `SyncIdentifierError` and nothing is sent. A
    request that is not this account's, or no longer pending, is
    `SyncRejectedError`. Returns the bytes sent."""
    _token_for(site, token, "the request was not answered")
    if (result is None) == (reason is None):
        raise ValueError("a request is answered with a result or a reason")
    checked = str(uuid.UUID(request_id))
    data = b"null"
    if result is not None:
        data = json.dumps(result, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        kinds = redact.identifier_kinds(data)
        if kinds:
            raise SyncIdentifierError(
                f"the answer holds {', '.join(kinds)}, which battlehoned never sends; nothing was sent"
            )
    outcome = "answered" if result is not None else "refused"
    args = {
        "device_token": token.secret(),
        "request_id": checked,
        "outcome": outcome,
        "result": json.loads(data),
        "reason": reason,
    }
    try:
        answer = _call(site, "request_answer", args, send)
    except SyncAuthError:
        raise SyncAuthError(_REVOKED) from None
    except SyncRejectedError:
        raise SyncRejectedError(
            "the site did not take the answer: the request is no longer pending there (it "
            "expired, or was removed), or is not this account's"
        ) from None
    if answer == "expired":
        raise SyncRejectedError(
            "the site did not take the answer: the request expired before it arrived"
        )
    if answer != outcome:
        raise SyncUnavailableError("the site's answer to the reply was not one battlehoned reads")
    return len(data)
