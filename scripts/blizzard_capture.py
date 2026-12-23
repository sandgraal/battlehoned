#!/usr/bin/env python3
"""Record real Blizzard answers as scrubbed fixtures (M26-23, M26-36).

A manual tool for the owner, run in their own terminal, never by CI or a
test (ADR-0012). It asks Blizzard with the owner's own API client and writes
what came back under `web/fixtures/blizzard/recorded/`, next to the constructed
fixtures, with a manifest and generated provenance rows.

    export BLIZZARD_CLIENT_ID=...      # the same client the site uses
    read -rs BLIZZARD_CLIENT_SECRET; export BLIZZARD_CLIENT_SECRET   # hidden, not in history
    uv run python scripts/blizzard_capture.py --character Sandgraal-Rizzen \\
        --item-search linen --item-search "linen cloth" --user

Step 1, always: the client-credentials token (its shape only), the Forever
character profile, equipment and character media, and one Game Data item
search per `--item-search` (`static-forever-<region>`). Step 2, with `--user`:
`/userinfo` and `/profile/user/wow` for each region the site asks, with a user
access token. The token is read at a hidden prompt (`getpass`, a terminal
only): never from argv, the environment, a file, or a log. With `--user-code`
the prompt takes the authorization code (or the whole address the browser was
sent to) instead and the tool exchanges it in memory; it prints the authorize
address to open, and `--redirect-uri` must be one registered on the client.

The scrub is byte-level and targeted: values are located by reading the JSON,
then replaced in the raw bytes; the answer is never re-serialized (AGENTS.md).
Replaced: tokens and the client's `sub`, the account's `sub`/`id`, the
battletag and email, account and character ids, the id-like number in a render
address, and the client id, secret and user token wherever they appear.
Character and realm names stay (ADR-0019 amendment, M13-49). A self-check then
refuses to write anything that still looks like a token, secret, email or
battletag; nothing is written unless every file passes.
"""

from __future__ import annotations

import argparse
import base64
import getpass
import hashlib
import json
import os
import re
import secrets
import sys
import urllib.parse
from collections.abc import Callable, Mapping, Sequence
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from battlehoned import bnet, redact

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_OUT = ROOT / "web" / "fixtures" / "blizzard" / "recorded"
REGIONS = ("us", "eu", "kr", "tw")
SCOPE = "openid wow.profile"
ITEM_PAGE_SIZE = 20  # web/src/lib/gamedata.ts ITEM_RESULTS
TOKEN_KEYS = ("access_token", "refresh_token", "id_token", "token", "client_secret", "code")
PLACEHOLDER = "REDACTED"


class CaptureError(Exception):
    """A refusal or a failure, said in words that hold no secret."""


# ─── the scrub ───────────────────────────────────────────────────────────────

# Where an integer or digit-string `id` is an account or character id: the
# name of the object's owner (the key it sits under, arrays transparent; ""
# for the root). A class, race, item or realm id sits under other names.
ID_OWNERS = frozenset(
    {"", "character", "characters", "wow_accounts", "account", "accounts", "user", "player"}
)
_TOKEN = re.compile(
    rb'"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|[{}\[\]:,]|true|false|null|\s+'
)
_STEM = re.compile(rb"(/character/[^/\"\\]+/)(\d+)(/)(\d+)(-(?:avatar|inset|main-raw|main)\.\w+)")
# An identity position inside a string: the character id a protected-character link names.
_LINK_ID = re.compile(rb"(protected-character/[0-9]+-)([0-9]+)")
# Account and character ids are 8 to 10 digits; item ids stop near 6 and realm ids near 4. A shorter
# id is not searched for as bare digits or inside text (it would refuse items). A number of 8 digits
# or more that equals a collected id anywhere is refused, never rewritten: the safe direction.
MIN_ID_SEARCH = 8


def _text(token: bytes) -> str | None:
    try:
        value = json.loads(token)
    except ValueError:
        return None
    return value if isinstance(value, str) else None


def _walk(node: Any, owner: str, ids: set[str], words: set[str]) -> None:
    """What the answer holds that must go: located by reading the tree."""
    if isinstance(node, dict):
        for key, child in node.items():
            if key in (*TOKEN_KEYS, "battletag", "email") and isinstance(child, str) and child:
                words.add(child)
            elif key == "sub" and isinstance(child, (str, int)) and not isinstance(child, bool):
                (ids if str(child).isdigit() else words).add(str(child))
            elif (
                key == "id"
                and owner in ID_OWNERS
                and not isinstance(child, bool)
                and (isinstance(child, int) or (isinstance(child, str) and child.isdigit()))
            ):
                ids.add(str(child))
            _walk(child, key, ids, words)
    elif isinstance(node, list):
        for child in node:
            _walk(child, owner, ids, words)


class Scrub:
    """One run's replacements, shared by every file so a pseudonym is stable.
    Replacements are made at the spans where a value was found, never across
    the byte stream, so a small id cannot rewrite a level."""

    def __init__(self, known: Sequence[str] = ()) -> None:
        self.known = [k for k in known if k]
        self.numbers: dict[str, str] = {}
        self.words: dict[str, str] = {}
        self.ids: set[str] = set()
        self.learned: set[str] = set()
        self.counts: dict[str, int] = {}

    def _count(self, label: str, n: int = 1) -> None:
        self.counts[label] = self.counts.get(label, 0) + n

    def pseudo(self, digits: str) -> str:
        if digits not in self.numbers:
            self.numbers[digits] = str(9 * 10 ** (len(digits) - 1) + len(self.numbers))
        return self.numbers[digits]

    def word(self, text: str, placeholder: str | None = None) -> str:
        if text not in self.words:
            self.words[text] = placeholder or f"{PLACEHOLDER}-{len(self.words) + 1}"
        return self.words[text]

    def learn(self, body: bytes) -> None:
        try:
            tree = json.loads(body)
        except ValueError:
            return
        ids: set[str] = set()
        words: set[str] = set()
        _walk(tree, "", ids, words)
        self.ids |= ids
        self.learned |= words
        for digits in sorted(ids):
            self.pseudo(digits)

    def apply(self, data: bytes) -> bytes:
        # Longest first, so a value never shadows one that contains it.
        for raw in sorted(self.known, key=len, reverse=True):
            pattern = re.compile(
                rb"(?<![A-Za-z0-9_.\-])" + re.escape(raw.encode()) + rb"(?![A-Za-z0-9_.\-])"
            )
            data, n = pattern.subn(PLACEHOLDER.encode(), data)
            self._count("client or user secret", n)
        data = self._spans(data)
        data = _STEM.sub(self._stem, data)
        return _LINK_ID.sub(self._link, data)

    def _spans(self, data: bytes) -> bytes:
        edits: list[tuple[int, int, bytes]] = []
        # One frame per open container: [is_object, owner, current key, expects a key].
        stack: list[list[Any]] = []
        for m in _TOKEN.finditer(data):
            tok = m.group(0)
            if tok[:1].isspace():
                continue
            top = stack[-1] if stack else None
            if tok in (b"{", b"["):
                owner = "" if top is None else top[2] if top[0] else top[1]
                stack.append([tok == b"{", owner or "", None, True])
            elif tok in (b"}", b"]"):
                if stack:
                    stack.pop()
            elif tok == b",":
                if top is not None and top[0]:
                    top[2], top[3] = None, True
            elif tok == b":":
                continue
            elif top is not None and top[0] and top[3] and tok[:1] == b'"':
                top[2] = _text(tok) or ""
                top[3] = False
            elif top is not None and top[0] and top[2] is not None:
                edit = self._edit(top[2], top[1], tok)
                if edit is not None:
                    edits.append((m.start(), m.end(), edit))
        for start, end, new in reversed(edits):
            data = data[:start] + new + data[end:]
        return data

    def _edit(self, key: str, owner: str, tok: bytes) -> bytes | None:
        text = _text(tok)
        digits = tok.decode() if tok[:1].isdigit() and tok.isdigit() else None
        if text is not None and text.isdigit():
            digits = text
        quoted = text is not None
        if key in TOKEN_KEYS and text:
            self._count("token or secret")
            return json.dumps(self.word(text)).encode()
        if key == "battletag" and text:
            self._count("battletag")
            return json.dumps(self.word(text, "<BATTLETAG>")).encode()
        if key == "email" and text:
            self._count("email")
            return json.dumps(self.word(text, "<EMAIL>")).encode()
        if key == "sub":
            self._count("subject")
            if digits is not None:
                new = self.pseudo(digits)
                return json.dumps(new).encode() if quoted else new.encode()
            if text:
                return json.dumps(self.word(text)).encode()
        if key == "id" and owner in ID_OWNERS and digits is not None:
            self._count("account or character id")
            new = self.pseudo(digits)
            return json.dumps(new).encode() if quoted else new.encode()
        return None

    def _link(self, m: re.Match[bytes]) -> bytes:
        """The character id a `protected_character` link names: the same fake
        id as its `id` field. Only this position is rewritten inside text, so
        an item, realm or spell id that happens to equal a collected id stays."""
        self._count("id inside a link")
        return m.group(1) + self.pseudo(m.group(2).decode()).encode()

    def _stem(self, m: re.Match[bytes]) -> bytes:
        self._count("render address stem")
        fake = int(self.pseudo(m.group(4).decode()))
        return m.group(1) + str(fake % 256).encode() + m.group(3) + str(fake).encode() + m.group(5)


_TOKEN_SHAPED = re.compile(rb'"[A-Za-z0-9_\-]{24,}"')
_SECRET_KEY = re.compile(
    rb'"(?:access_token|refresh_token|id_token|client_secret|client_id|code)"\s*:\s*"(?!REDACTED)'
)
_AUTH_WORD = re.compile(rb"\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}")
_ESCAPED_AT_HASH = re.compile(rb"\\u00(?:40|23)|%40|%23\d", re.IGNORECASE)
_BASE64 = re.compile(r"[A-Za-z0-9+/_-]{16,}={0,2}")
_LONG_WORD = re.compile(r"[A-Za-z0-9_\-]{24,}")


def _strings(node: Any) -> list[str]:
    """Every decoded string and key of a parsed document."""
    out: list[str] = []
    if isinstance(node, dict):
        for key, child in node.items():
            out.append(key)
            out += _strings(child)
    elif isinstance(node, list):
        for child in node:
            out += _strings(child)
    elif isinstance(node, str):
        out.append(node)
    return out


def _unreplaced_fields(node: Any, scrub: Scrub) -> bool:
    """A secret-named field (key decoded) whose value is not a placeholder."""
    if isinstance(node, dict):
        for key, child in node.items():
            if key in TOKEN_KEYS and isinstance(child, str) and child:
                if not child.startswith(PLACEHOLDER):
                    return True
            elif key in ("battletag", "email") and isinstance(child, str) and child:
                if child not in ("<BATTLETAG>", "<EMAIL>"):
                    return True
            elif (
                key == "sub"
                and str(child) not in scrub.numbers.values()
                and not str(child).startswith(PLACEHOLDER)
            ):
                return True
            if _unreplaced_fields(child, scrub):
                return True
    elif isinstance(node, list):
        return any(_unreplaced_fields(child, scrub) for child in node)
    return False


def _base64_hides_an_at(text: str) -> bool:
    for run in _BASE64.findall(text):
        padded = run.replace("-", "+").replace("_", "/")
        padded += "=" * (-len(padded) % 4)
        try:
            if b"@" in base64.b64decode(padded, validate=False):
                return True
        except ValueError:
            continue
    return False


def refusals(data: bytes, scrub: Scrub, *, json_file: bool = True) -> list[str]:
    """Why `data` must not be written; empty when it is clean. The check is
    independent of the spans the scrub edited: it reads the decoded text and
    the raw bytes, and looks for the values the scrub learned. It may refuse
    a clean file (a long id digit run in an unrelated number): the safe way."""
    why: list[str] = []

    def add(reason: str) -> None:
        if reason not in why:
            why.append(reason)

    if redact.EMAIL_RE.search(data):
        add("an email address")
    if redact.BATTLETAG_RE.search(data):
        add("a battletag")
    for guid in (redact.GUID_RE, redact.ACCOUNT_GUID_RE, redact.GUILD_GUID_RE):
        if guid.search(data):
            add("a GUID")
    if json_file and _TOKEN_SHAPED.search(data):
        add("a token-shaped string")
    if _SECRET_KEY.search(data):
        add("a token or secret field not replaced")
    if _AUTH_WORD.search(data):
        add("an authorization header value")
    if _ESCAPED_AT_HASH.search(data):
        add("an escaped @ or # (a hidden email or battletag)")
    for raw in scrub.known:
        if raw.encode() in data:
            add("a client id, secret or user token")
    for word in scrub.learned:
        if word.encode() in data:
            add("a value the scrub meant to replace")
    if json_file:
        try:
            tree = json.loads(data)
        except ValueError:
            add("text that is not valid JSON")
            return why
        if _unreplaced_fields(tree, scrub):
            add("a token, subject, battletag or email field not replaced")
        for text in _strings(tree):
            encoded = text.encode("utf-8")
            if redact.EMAIL_RE.search(encoded):
                add("an email address (escaped)")
            if redact.BATTLETAG_RE.search(encoded):
                add("a battletag (escaped)")
            if _LONG_WORD.fullmatch(text) and not text.startswith(PLACEHOLDER):
                add("a token-shaped string (escaped)")
            if _base64_hides_an_at(text):
                add("base64 that decodes to an email")
            if text in scrub.words or text in scrub.learned or text in scrub.ids:
                add("a value the scrub meant to replace")
            if any(w in text for w in scrub.learned) or any(
                i in text for i in scrub.ids if len(i) >= MIN_ID_SEARCH
            ):
                add("a value the scrub meant to replace (inside longer text)")
            if any(raw in text for raw in scrub.known):
                add("a client id, secret or user token")
    for digits in scrub.ids:
        if len(digits) >= MIN_ID_SEARCH and digits.encode() in data:
            add("an account or character id (digits found anywhere)")
    return why


# ─── what is asked ───────────────────────────────────────────────────────────


class Recording:
    def __init__(self, name: str, request: bnet.Request, reply: bnet.Reply) -> None:
        self.name = name
        self.method = request.method
        self.url = request.url
        self.status = reply.status
        self.body = reply.body


def _headers(token: str | None = None, *, basic: str | None = None) -> dict[str, str]:
    h = {"Accept": "application/json", "User-Agent": "battlehoned-blizzard-capture"}
    if token:
        h["Authorization"] = f"Bearer {token}"
    if basic:
        h["Authorization"] = "Basic " + basic
        h["Content-Type"] = "application/x-www-form-urlencoded"
    return h


def _token_request(client_id: str, client_secret: str) -> bnet.Request:
    pair = base64.b64encode(f"{client_id}:{client_secret}".encode("ascii")).decode("ascii")
    return bnet.Request(
        "POST",
        "https://oauth.battle.net/token",
        _headers(basic=pair),
        b"grant_type=client_credentials",
    )


def _slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-") or "search"


def record_public(
    send: bnet.Send,
    client_id: str,
    client_secret: str,
    region: str,
    character: bnet.Name,
    searches: Sequence[str],
) -> tuple[list[Recording], str]:
    """Step 1. Returns the recordings and the app token (for the caller to
    scrub, never to store)."""
    games = [g for g in bnet.load_games() if g.label == "forever"]
    if not games:
        raise CaptureError("bnet_games.toml has no forever game")
    game = games[0]
    host = f"https://{region}.api.blizzard.com"
    ns = game.namespace.replace("{region}", region)
    token_req = _token_request(client_id, client_secret)
    token_reply = send(token_req)
    if token_reply.status != 200:
        raise CaptureError(
            f"Blizzard's token request answered {token_reply.status}; check the client"
        )
    out = [Recording("token.json", token_req, token_reply)]
    app_token = json.loads(token_reply.body).get("access_token")
    if not isinstance(app_token, str):
        raise CaptureError("the token answer has no access_token")
    path = bnet.character_path(game, character)
    locale = bnet._LOCALE[bnet.check_region(region)]
    asks = [
        ("profile.json", f"{host}{path}?namespace={ns}&locale={locale}"),
        ("equipment.json", f"{host}{path}/equipment?namespace={ns}&locale={locale}"),
        ("character-media.json", f"{host}{path}/character-media?namespace={ns}&locale={locale}"),
    ]
    static = ns.replace("profile-", "static-", 1)
    for text in searches:
        params = urllib.parse.urlencode(
            {
                "namespace": static,
                f"name.{locale}": text,
                "orderby": "id",
                "_pageSize": str(ITEM_PAGE_SIZE),
                "_page": "1",
            }
        )
        asks.append((f"item-search-{_slug(text)}.json", f"{host}/data/wow/search/item?{params}"))
    for name, url in asks:
        req = bnet.Request("GET", url, _headers(app_token))
        out.append(Recording(name, req, send(req)))
    return out, app_token


def exchange_code(
    send: bnet.Send, client_id: str, client_secret: str, code: str, redirect_uri: str, verifier: str
) -> str:
    body = urllib.parse.urlencode(
        {
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": redirect_uri,
            "code_verifier": verifier,
        }
    ).encode()
    pair = base64.b64encode(f"{client_id}:{client_secret}".encode("ascii")).decode("ascii")
    req = bnet.Request("POST", "https://oauth.battle.net/token", _headers(basic=pair), body)
    reply = send(req)
    token = json.loads(reply.body).get("access_token") if reply.status == 200 else None
    if not isinstance(token, str):
        raise CaptureError(
            f"Blizzard's code exchange answered {reply.status}; the code may be used or expired"
        )
    return token


def record_user(send: bnet.Send, user_token: str) -> list[Recording]:
    """Step 2. `/userinfo`, then `/profile/user/wow` in every region the site
    asks, so a region with no account is recorded as Blizzard answers it."""
    games = [g for g in bnet.load_games() if g.label == "forever"]
    out: list[Recording] = []
    req = bnet.Request("GET", "https://oauth.battle.net/userinfo", _headers(user_token))
    out.append(Recording("userinfo.json", req, send(req)))
    for region in REGIONS:
        ns = games[0].namespace.replace("{region}", region)
        url = f"https://{region}.api.blizzard.com/profile/user/wow?namespace={ns}"
        req = bnet.Request("GET", url, _headers(user_token))
        out.append(Recording(f"user-wow-{region}.json", req, send(req)))
    return out


# ─── writing ─────────────────────────────────────────────────────────────────


def scrub_all(
    recordings: Sequence[Recording], known: Sequence[str]
) -> tuple[dict[str, bytes], Scrub]:
    """Scrub every JSON body, then self-check each (and that it still parses).
    Raises CaptureError, listing the file and the reasons only, never the
    text, when anything is unclean. An empty or non-JSON answer (a 403 with no
    body) has no file: only its status is kept."""
    scrub = Scrub(known)
    for rec in recordings:
        scrub.learn(rec.body)
    cleaned: dict[str, bytes] = {}
    problems: list[str] = []
    for rec in recordings:
        try:
            json.loads(rec.body)
        except ValueError:
            continue
        data = scrub.apply(rec.body)
        why = refusals(data, scrub)
        if why:
            problems.append(f"{rec.name}: still holds " + ", ".join(why))
        cleaned[rec.name] = data
    if problems:
        raise CaptureError("nothing was written:\n  " + "\n  ".join(problems))
    return cleaned, scrub


def write_all(
    out: Path,
    recordings: Sequence[Recording],
    cleaned: Mapping[str, bytes],
    scrub: Scrub,
    when: datetime,
    replace: bool,
) -> list[str]:
    existing = [n for n in cleaned if (out / n).exists()]
    if existing and not replace:
        raise CaptureError("already recorded (use --replace): " + ", ".join(existing))
    manifest_path = out / "manifest.json"
    entries: dict[str, dict[str, Any]] = {}
    if manifest_path.exists():
        for e in json.loads(manifest_path.read_text("utf-8")):
            entries[e["file"]] = e
    for rec in recordings:
        url = urllib.parse.urlsplit(rec.url)
        entry: dict[str, Any] = {
            "file": rec.name,
            "method": rec.method,
            "request": f"{url.scheme}://{url.netloc}{url.path}"
            + (f"?{url.query}" if url.query else ""),
            "status": rec.status,
            "recorded": when.strftime("%Y-%m-%d"),
        }
        if rec.name in cleaned:
            entry["sha256"] = hashlib.sha256(cleaned[rec.name]).hexdigest()
        else:
            entry["kept"] = False  # the answer had no JSON body: only its status is kept
        entries[rec.name] = entry
    manifest = (json.dumps(list(entries.values()), indent=2) + "\n").encode("utf-8")
    readme = provenance(list(entries.values())).encode("utf-8")
    problems = [
        f"{label}: still holds " + ", ".join(why)
        for label, text in (("manifest.json", manifest), ("README.md", readme))
        if (why := refusals(text, scrub, json_file=False))
    ]
    if problems:
        raise CaptureError("nothing was written:\n  " + "\n  ".join(problems))
    out.mkdir(parents=True, exist_ok=True)
    for rec in recordings:
        if rec.name in cleaned:
            (out / rec.name).write_bytes(cleaned[rec.name])
        else:
            (out / rec.name).unlink(missing_ok=True)
    manifest_path.write_bytes(manifest)
    (out / "README.md").write_bytes(readme)
    return [rec.name for rec in recordings]


def provenance(entries: Sequence[Mapping[str, Any]]) -> str:
    rows = "\n".join(
        f"| `{e['file']}`{'' if e.get('kept', True) else ' (no body kept)'} "
        f"| `{e['method']} {e['request']}` | {e['status']} | {e['recorded']} "
        f"| owner | `scripts/blizzard_capture.py`, byte-level scrub |"
        for e in entries
    )
    return (
        "# Recorded Blizzard answers (generated)\n\n"
        "Written by `scripts/blizzard_capture.py` from the owner's own run; do not edit by hand.\n"
        "Each file is Blizzard's answer with the account-level values replaced byte for byte\n"
        "(tokens, `sub`, battletag, email, account and character ids, the id in a render\n"
        "address). Character and realm names are kept (ADR-0019 amendment, M13-49).\n"
        "`manifest.json` holds each file's status and SHA-256.\n\n"
        "| File | Request | Status | Recorded | Consent | Tool |\n"
        "| --- | --- | --- | --- | --- | --- |\n" + rows + "\n"
    )


# ─── the prompt and the command ──────────────────────────────────────────────


def hidden_prompt(prompt: str) -> str:
    """A hidden read from the terminal; refuses a pipe, so a token cannot
    come from a file or another command's output."""
    if not sys.stdin.isatty():
        raise CaptureError("the user token is read at a hidden prompt, from a terminal only")
    return getpass.getpass(prompt).strip()


def _code_from(text: str, state: str) -> str:
    if "code=" in text:
        query = urllib.parse.parse_qs(urllib.parse.urlsplit(text).query)
        if query.get("state", [""])[0] != state:
            raise CaptureError("the address's state does not match this run")
        code = query.get("code", [""])[0]
    else:
        code = text
    if not code:
        raise CaptureError("no authorization code found")
    return code


def parse_args(argv: Sequence[str] | None) -> argparse.Namespace:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else "")
    p.add_argument("--character", required=True, help="First-Second, e.g. Sandgraal-Rizzen")
    p.add_argument("--region", default="us", choices=REGIONS)
    p.add_argument("--item-search", action="append", default=[], metavar="TEXT")
    p.add_argument(
        "--user", action="store_true", help="also record /userinfo and /profile/user/wow"
    )
    p.add_argument(
        "--user-code", action="store_true", help="prompt for an authorization code, not a token"
    )
    p.add_argument("--redirect-uri", help="registered redirect address (with --user-code)")
    p.add_argument("--out", type=Path, default=DEFAULT_OUT)
    p.add_argument("--replace", action="store_true", help="overwrite files already recorded")
    p.add_argument(
        "--allow-outside",
        action="store_true",
        help="allow --out outside web/fixtures/blizzard/recorded/",
    )
    return p.parse_args(argv)


def run(
    args: argparse.Namespace,
    env: Mapping[str, str],
    send: bnet.Send = bnet.urllib_send,
    prompt: Callable[[str], str] = hidden_prompt,
    now: Callable[[], datetime] = lambda: datetime.now(UTC),
    say: Callable[[str], None] = print,
) -> int:
    out = args.out.resolve()
    if not args.allow_outside and out != DEFAULT_OUT.resolve():
        raise CaptureError(
            "--out must be web/fixtures/blizzard/recorded/ (--allow-outside to write elsewhere)"
        )
    client_id = env.get("BLIZZARD_CLIENT_ID", "").strip()
    client_secret = env.get("BLIZZARD_CLIENT_SECRET", "").strip()
    if not client_id or not client_secret:
        raise CaptureError(
            "export BLIZZARD_CLIENT_ID and BLIZZARD_CLIENT_SECRET in your own shell first"
        )
    character = bnet.parse_name(args.character)
    searches = [s.strip() for s in args.item_search if s.strip()]
    if args.user_code and not (args.user and args.redirect_uri):
        raise CaptureError("--user-code needs --user and --redirect-uri")
    recordings, app_token = record_public(
        send, client_id, client_secret, args.region, character, searches
    )
    known = [client_id, client_secret, app_token]
    if args.user:
        if args.user_code:
            verifier = secrets.token_urlsafe(48)
            state = secrets.token_urlsafe(18)
            challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(
                b"="
            )
            query = urllib.parse.urlencode(
                {
                    "client_id": client_id,
                    "redirect_uri": args.redirect_uri,
                    "response_type": "code",
                    "scope": SCOPE,
                    "state": state,
                    "code_challenge": challenge.decode(),
                    "code_challenge_method": "S256",
                }
            )
            say("Open this address, sign in, then copy the address the browser ends on:")
            say("https://oauth.battle.net/authorize?" + query)
            pasted = prompt("Redirected address or code (hidden): ")
            code = _code_from(pasted, state)
            known += [pasted, code]
            user_token = exchange_code(
                send, client_id, client_secret, code, args.redirect_uri, verifier
            )
        else:
            user_token = prompt("User access token (hidden): ")
            if not re.fullmatch(r"[A-Za-z0-9._~+/=-]{8,4096}", user_token):
                raise CaptureError("that does not look like an access token")
        known.append(user_token)
        recordings += record_user(send, user_token)
    cleaned, scrub = scrub_all(recordings, known)
    names = write_all(args.out, recordings, cleaned, scrub, now(), args.replace)
    say(f"Recorded {len(names)} answers under {args.out}:")
    for rec in recordings:
        size = (
            f"{len(cleaned[rec.name])} bytes"
            if rec.name in cleaned
            else "no JSON body, status only"
        )
        say(f"  {rec.name}: status {rec.status}, {size}")
    for label, n in sorted(scrub.counts.items()):
        say(f"  replaced {n} x {label}")
    say(
        f"Provenance rows: {args.out / 'README.md'} (manifest.json beside it). Review, then commit."
    )
    return 0


def main(argv: Sequence[str] | None = None) -> int:
    try:
        return run(parse_args(argv), os.environ)
    except (CaptureError, bnet.BnetError) as exc:
        print(f"blizzard_capture: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
