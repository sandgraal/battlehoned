#!/usr/bin/env python3
"""Record real Blizzard answers as scrubbed fixtures (M26-23, M26-36).

A manual tool for the owner, run in their own terminal, never by CI or a
test (ADR-0012). It asks Blizzard with the owner's own API client and writes
what came back under `web/fixtures/blizzard/recorded/`, next to the constructed
fixtures, with a manifest and generated provenance rows.

    export BLIZZARD_CLIENT_ID=...      # the same client the site uses
    export BLIZZARD_CLIENT_SECRET=...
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

from wowlab_core import bnet, redact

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


def _walk_ids(node: Any, parent: str, out: set[int]) -> None:
    """Collect the account and character ids: an integer `id` of the answer's
    root, of `character`, of `wow_accounts[]` and of `characters[]`. Not a
    class, race, item or guild id."""
    if isinstance(node, dict):
        value = node.get("id")
        if parent in ("", "character", "characters", "wow_accounts") and isinstance(value, int):
            out.add(value)
        for key, child in node.items():
            _walk_ids(child, key, out)
    elif isinstance(node, list):
        for child in node:
            _walk_ids(child, parent, out)


def _walk_strings(node: Any, keys: tuple[str, ...], out: set[str]) -> None:
    if isinstance(node, dict):
        for key, child in node.items():
            if key in keys and isinstance(child, str) and child:
                out.add(child)
            _walk_strings(child, keys, out)
    elif isinstance(node, list):
        for child in node:
            _walk_strings(child, keys, out)


class Scrub:
    """One run's replacements, shared by every file so a pseudonym is stable."""

    def __init__(self, known: Sequence[str] = ()) -> None:
        self.known = [k for k in known if k]
        self.numbers: dict[int, str] = {}
        self.words: dict[str, str] = {}
        self.counts: dict[str, int] = {}

    def learn(self, body: bytes) -> None:
        try:
            tree = json.loads(body)
        except ValueError:
            return
        ids: set[int] = set()
        _walk_ids(tree, "", ids)
        for value in sorted(ids):
            self.numbers.setdefault(value, str(9 * 10 ** (len(str(value)) - 1) + len(self.numbers)))
        words: set[str] = set()
        _walk_strings(tree, (*TOKEN_KEYS, "sub"), words)
        for word in sorted(words):
            self.words.setdefault(word, f"{PLACEHOLDER}-{len(self.words) + 1}")
        tags: set[str] = set()
        _walk_strings(tree, ("battletag",), tags)
        for tag in sorted(tags):
            self.words.setdefault(tag, "<BATTLETAG>")
        mails: set[str] = set()
        _walk_strings(tree, ("email",), mails)
        for mail in sorted(mails):
            self.words.setdefault(mail, "<EMAIL>")

    def _sub(
        self,
        label: str,
        pattern: re.Pattern[bytes],
        repl: Callable[[re.Match[bytes]], bytes],
        data: bytes,
    ) -> bytes:
        data, n = pattern.subn(repl, data)
        if n:
            self.counts[label] = self.counts.get(label, 0) + n
        return data

    def apply(self, data: bytes) -> bytes:
        # Longest first, so a value never shadows one that contains it.
        for raw in sorted(self.known, key=len, reverse=True):
            data = self._sub(
                "client or user secret",
                re.compile(
                    rb"(?<![A-Za-z0-9_.\-])" + re.escape(raw.encode()) + rb"(?![A-Za-z0-9_.\-])"
                ),
                lambda m: PLACEHOLDER.encode(),
                data,
            )
        for word, placeholder in sorted(self.words.items(), key=lambda kv: -len(kv[0])):
            data = self._sub(
                "token, subject, battletag or email",
                re.compile(
                    rb"(?<![A-Za-z0-9_.\-])" + re.escape(word.encode()) + rb"(?![A-Za-z0-9_.\-])"
                ),
                lambda m, p=placeholder: p.encode(),  # type: ignore[misc]
                data,
            )
        for number, placeholder in self.numbers.items():
            data = self._sub(
                "account or character id",
                re.compile(rb"(?<![\w.])" + str(number).encode() + rb"(?![\w.])"),
                lambda m, p=placeholder: p.encode(),  # type: ignore[misc]
                data,
            )
        stem = re.compile(rb"(/character/[^/\"]+/\d+/)(\d+)(-(?:avatar|inset|main-raw|main)\.\w+)")
        return self._sub("render address stem", stem, self._stem, data)

    def _stem(self, m: re.Match[bytes]) -> bytes:
        digits = m.group(2)
        number = int(digits)
        placeholder = self.numbers.setdefault(
            -number, str(9 * 10 ** (len(digits) - 1) + len(self.numbers))
        ).encode()
        return m.group(1) + placeholder + m.group(3)


_TOKEN_SHAPED = re.compile(rb'"[A-Za-z0-9_\-]{24,}"')
_SECRET_KEY = re.compile(
    rb'"(?:access_token|refresh_token|id_token|client_secret|client_id|code)"\s*:\s*"(?!REDACTED)'
)
_AUTH_WORD = re.compile(rb"\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}")


def refusals(data: bytes, scrub: Scrub) -> list[str]:
    """Why `data` must not be written; empty when it is clean. The check is
    independent of what the scrub collected: shapes, plus the exact values."""
    why: list[str] = []
    if redact.EMAIL_RE.search(data):
        why.append("an email address")
    if redact.BATTLETAG_RE.search(data):
        why.append("a battletag")
    for guid in (redact.GUID_RE, redact.ACCOUNT_GUID_RE, redact.GUILD_GUID_RE):
        if guid.search(data):
            why.append("a GUID")
            break
    if _TOKEN_SHAPED.search(data):
        why.append("a token-shaped string")
    if _SECRET_KEY.search(data):
        why.append("a token or secret field not replaced")
    if _AUTH_WORD.search(data):
        why.append("an authorization header value")
    for raw in scrub.known:
        if raw.encode() in data:
            why.append("a client id, secret or user token")
            break
    for word in scrub.words:
        if word.encode() in data:
            why.append("a value the scrub meant to replace")
            break
    for number in scrub.numbers:
        if number >= 0 and re.search(rb"(?<![\w.])" + str(number).encode() + rb"(?![\w.])", data):
            why.append("an account or character id")
            break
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
    h = {"Accept": "application/json", "User-Agent": "wowlab-blizzard-capture"}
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
    """Scrub every body, then self-check each. Raises CaptureError, listing
    the file and the reasons only, never the text, when anything is unclean."""
    scrub = Scrub(known)
    for rec in recordings:
        scrub.learn(rec.body)
    cleaned: dict[str, bytes] = {}
    problems: list[str] = []
    for rec in recordings:
        try:
            json.loads(rec.body)
        except ValueError:
            problems.append(f"{rec.name}: status {rec.status}, the answer is not JSON (not kept)")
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
    out.mkdir(parents=True, exist_ok=True)
    existing = [n for n in cleaned if (out / n).exists()]
    if existing and not replace:
        raise CaptureError("already recorded (use --replace): " + ", ".join(existing))
    manifest_path = out / "manifest.json"
    entries: dict[str, dict[str, Any]] = {}
    if manifest_path.exists():
        for e in json.loads(manifest_path.read_text("utf-8")):
            entries[e["file"]] = e
    for rec in recordings:
        data = cleaned[rec.name]
        (out / rec.name).write_bytes(data)
        url = urllib.parse.urlsplit(rec.url)
        entries[rec.name] = {
            "file": rec.name,
            "method": rec.method,
            "request": f"{url.scheme}://{url.netloc}{url.path}"
            + (f"?{url.query}" if url.query else ""),
            "status": rec.status,
            "recorded": when.strftime("%Y-%m-%d"),
            "sha256": hashlib.sha256(data).hexdigest(),
        }
    manifest_path.write_text(json.dumps(list(entries.values()), indent=2) + "\n", "utf-8")
    (out / "README.md").write_text(provenance(list(entries.values())), "utf-8")
    return [rec.name for rec in recordings]


def provenance(entries: Sequence[Mapping[str, Any]]) -> str:
    rows = "\n".join(
        f"| `{e['file']}` | `{e['method']} {e['request']}` | {e['status']} | {e['recorded']} "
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
    return p.parse_args(argv)


def run(
    args: argparse.Namespace,
    env: Mapping[str, str],
    send: bnet.Send = bnet.urllib_send,
    prompt: Callable[[str], str] = hidden_prompt,
    now: Callable[[], datetime] = lambda: datetime.now(UTC),
    say: Callable[[str], None] = print,
) -> int:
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
        say(f"  {rec.name}: status {rec.status}, {len(cleaned[rec.name])} bytes")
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
