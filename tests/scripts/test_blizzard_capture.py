"""scripts/blizzard_capture.py (M26-23, M26-36).

No test asks Blizzard (ADR-0012): the transport is a stand-in answering
`constructed` replies shaped like the documented ones. They carry made-up
secrets, tokens, a battletag and ids, so the scrub and the self-check are
graded on what they must remove. The live run is the owner's
(`test_blizzard_capture_live.py`).
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import sys
import urllib.parse
from pathlib import Path
from types import ModuleType

import pytest

from wowlab_core import bnet

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "blizzard_capture.py"


def _load() -> ModuleType:
    spec = importlib.util.spec_from_file_location("blizzard_capture", SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


bc = _load()

CID = "constructedclientid000000000001"
SECRET = "constructedSECRETvalue0000000099"
APP = "USconstructedAPPTOKENvalueAAAAAAAAAAAA"
USER = "USconstructedUSERTOKENvalueBBBBBBBBBB"
ENV = {"BLIZZARD_CLIENT_ID": CID, "BLIZZARD_CLIENT_SECRET": SECRET}

TOKEN = {"access_token": APP, "token_type": "bearer", "expires_in": 86399, "sub": CID}
PROFILE = {
    "id": 77712345,
    "name": "Sandgraal",
    "surname": "Rizzen",
    "character_class": {"id": 9, "name": "Warlock"},
}
EQUIP = {
    "character": {"name": "Sandgraal", "id": 77712345},
    "equipped_items": [{"item": {"id": 9749}}],
}
MEDIA = {
    "character": {"id": 77712345},
    "assets": [
        {
            "key": "avatar",
            "value": "https://render.worldofwarcraft.com/forever-us/character/sandgraal-rizzen/112/5550123-avatar.jpg",
        }
    ],
}
SEARCH = {"results": [{"data": {"id": 2589, "name": {"en_US": "Linen Cloth"}}}], "resultCount": 1}
USERINFO = {"sub": "123456789", "id": 123456789, "battletag": "Someone#1234"}
USER_WOW = {
    "id": 123456789,
    "wow_accounts": [
        {"id": 4440001, "characters": [{"name": "Sandgraal", "surname": "Rizzen", "id": 5550001}]}
    ],
}


def reply(status: int, body: object) -> bnet.Reply:
    return bnet.Reply(status, json.dumps(body).encode())


class Stand:
    def __init__(self, user_ok: bool = True) -> None:
        self.asked: list[bnet.Request] = []
        self.user_ok = user_ok

    def __call__(self, r: bnet.Request) -> bnet.Reply:
        self.asked.append(r)
        u = urllib.parse.urlsplit(r.url)
        if u.path == "/token":
            return reply(200, TOKEN)
        if u.path.endswith("/equipment"):
            return reply(200, EQUIP)
        if u.path.endswith("/character-media"):
            return reply(200, MEDIA)
        if u.path == "/data/wow/search/item":
            return reply(200, SEARCH)
        if u.path == "/userinfo":
            return reply(200, USERINFO)
        if u.path == "/profile/user/wow":
            return (
                reply(200, USER_WOW)
                if u.netloc.startswith("us.")
                else reply(404, {"code": 404, "type": "BLZWEBAPI00000404", "detail": "Not Found"})
            )
        return reply(200, PROFILE)


def args(tmp: Path, *extra: str) -> argparse.Namespace:
    return bc.parse_args(["--character", "Sandgraal-Rizzen", "--out", str(tmp), *extra])


def test_constructed_public_run_writes_scrubbed_files_and_provenance(tmp_path: Path) -> None:
    send = Stand()
    lines: list[str] = []
    code = bc.run(args(tmp_path, "--item-search", "linen"), ENV, send, say=lines.append)
    assert code == 0
    names = sorted(p.name for p in tmp_path.iterdir())
    assert names == [
        "README.md",
        "character-media.json",
        "equipment.json",
        "item-search-linen.json",
        "manifest.json",
        "profile.json",
        "token.json",
    ]
    blob = b"".join(p.read_bytes() for p in tmp_path.iterdir()) + "\n".join(lines).encode()
    for secret in (CID, SECRET, APP, "77712345", "5550123"):
        assert secret.encode() not in blob
    assert b"Sandgraal" in blob and b"Rizzen" in blob
    assert json.loads((tmp_path / "token.json").read_bytes())["token_type"] == "bearer"
    assert "| `profile.json` |" in (tmp_path / "README.md").read_text()
    urls = [r.url for r in send.asked]
    assert "namespace=profile-forever-us" in urls[1]
    assert "namespace=static-forever-us" in urls[-1] and "name.en_US=linen" in urls[-1]


def test_constructed_scrub_is_byte_level_outside_the_replaced_spans() -> None:
    raw = b'{ "id" : 77712345,\n\t"name":"Sandgraal",  "x": 1.50 }'
    s = bc.Scrub([])
    s.learn(raw)
    out = s.apply(raw)
    assert out.startswith(b'{ "id" : 9') and out.endswith(b',\n\t"name":"Sandgraal",  "x": 1.50 }')
    assert len(out) == len(raw)


def test_constructed_user_step_records_userinfo_every_region_and_the_404(tmp_path: Path) -> None:
    send = Stand()
    tokens: list[str] = []

    def prompt(text: str) -> str:
        tokens.append(text)
        return USER

    bc.run(args(tmp_path, "--user"), ENV, send, prompt=prompt, say=lambda _t: None)
    assert tokens == ["User access token (hidden): "]
    blob = b"".join(p.read_bytes() for p in tmp_path.iterdir())
    for secret in (USER, "Someone#1234", "123456789", "5550001", "4440001"):
        assert secret.encode() not in blob
    manifest = {
        e["file"]: e["status"] for e in json.loads((tmp_path / "manifest.json").read_text())
    }
    assert manifest["user-wow-us.json"] == 200 and manifest["user-wow-eu.json"] == 404
    assert manifest["userinfo.json"] == 200
    for r in send.asked:
        assert USER not in r.url


def test_the_user_token_is_never_read_from_a_pipe(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(sys.stdin, "isatty", lambda: False)
    with pytest.raises(bc.CaptureError, match="terminal"):
        bc.hidden_prompt("x")


def test_constructed_code_exchange_checks_state_and_keeps_the_code_out(tmp_path: Path) -> None:
    class WithExchange(Stand):
        def __call__(self, r: bnet.Request) -> bnet.Reply:
            if r.body and b"authorization_code" in r.body:
                self.asked.append(r)
                return reply(200, {"access_token": USER, "token_type": "bearer"})
            return super().__call__(r)

    seen: dict[str, str] = {}

    def prompt(_t: str) -> str:
        seen["asked"] = "yes"
        return "https://site.example/cb?code=CONSTRUCTEDCODE12345&state=wrong"

    with pytest.raises(bc.CaptureError, match="state"):
        bc.run(
            args(tmp_path, "--user", "--user-code", "--redirect-uri", "https://site.example/cb"),
            ENV,
            WithExchange(),
            prompt=prompt,
            say=lambda _t: None,
        )
    assert not list(tmp_path.iterdir())


@pytest.mark.parametrize(
    "body",
    [
        b'{"x": "someone@example.org"}',
        b'{"x": "Name#12345"}',
        b'{"access_token": "abcdefgh"}',
        b'{"x": "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123"}',
        b'{"x": "Player-1234-0ABCDEF1"}',
    ],
)
def test_constructed_self_check_refuses_what_looks_like_a_secret(body: bytes) -> None:
    assert bc.refusals(body, bc.Scrub([]))


def test_constructed_a_leaking_run_writes_nothing(tmp_path: Path) -> None:
    class Leaky(Stand):
        def __call__(self, r: bnet.Request) -> bnet.Reply:
            if r.url.endswith("/equipment?namespace=profile-forever-us&locale=en_US"):
                return reply(200, {"note": "mail me at owner@example.org"})
            return super().__call__(r)

    with pytest.raises(bc.CaptureError, match=r"equipment\.json"):
        bc.run(args(tmp_path), ENV, Leaky(), say=lambda _t: None)
    assert not list(tmp_path.iterdir())


def test_constructed_a_second_run_needs_replace(tmp_path: Path) -> None:
    bc.run(args(tmp_path), ENV, Stand(), say=lambda _t: None)
    with pytest.raises(bc.CaptureError, match="--replace"):
        bc.run(args(tmp_path), ENV, Stand(), say=lambda _t: None)
    assert bc.run(args(tmp_path, "--replace"), ENV, Stand(), say=lambda _t: None) == 0


def test_without_the_client_in_the_environment_nothing_is_asked(tmp_path: Path) -> None:
    send = Stand()
    with pytest.raises(bc.CaptureError, match="BLIZZARD_CLIENT_ID"):
        bc.run(args(tmp_path), {}, send, say=lambda _t: None)
    assert send.asked == []
