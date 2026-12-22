"""`battlehoned.syncplan` and the plan calls of `battlehoned.sync` (M26-16).

The plans are constructed, in the shapes `plans_pending` returns; the site
examples under `web/fixtures/plans/` are the ones the web page's builders
write (`web/tests/unit/plans.test.ts` holds them to the builders), so this
file also proves the site queues only plans battlehoned takes. The RPC transport
is a constructed stand-in; no test reaches a network.
"""

from __future__ import annotations

import json
import tomllib
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from test_bnet import no_network  # noqa: F401  (autouse: every connection refused)

from battlehoned import httpsget, proposal, sync, syncplan

WEB_PLANS = Path(__file__).resolve().parents[3] / "web" / "fixtures" / "plans"
URL = "https://constructedsite.supabase.co"
KEY = "sb_publishable_" + "constructed" * 2  # constructed: no real key
TOKEN = "wld_" + "cd" * 32


def raw(kind: str, body: object, **over: Any) -> dict[str, Any]:
    now = datetime.now(UTC)
    return {
        "id": str(uuid.uuid4()),
        "schema_version": 1,
        "kind": kind,
        "body": body,
        "created_at": now.isoformat(),
        "expires_at": (now + timedelta(hours=24)).isoformat(),
    } | over


PROPOSAL = {
    "character": "1/Sandgraal-Rizzen",
    "changes": [
        {"op": "bind", "key": "CTRL-F11", "command": "JUMP"},
        {"op": "unbind", "key": "ALT-I"},
        {
            "op": "macro set",
            "scope": "character",
            "id": "010000000000001F",
            "body": '/dance\n/y "hi"',
        },
        {"op": "macro add", "scope": "account", "name": "Zoë", "body": "/cast [@focus] Fear"},
        {"op": "macro remove", "scope": "account", "id": "0000000000000001"},
    ],
}


def test_a_proposal_plan_becomes_the_proposal_document_battlehoned_reads() -> None:
    plan = syncplan.parse_plan(raw("proposal", PROPOSAL))
    assert isinstance(plan.body, syncplan.ProposalPlan)
    data = syncplan.proposal_toml(plan.body)
    doc = tomllib.loads(data.decode("utf-8"))
    assert doc == {"character": "Sandgraal-Rizzen", "change": PROPOSAL["changes"]}
    # Every op is one the proposal format reads, with exactly its fields.
    for change in doc["change"]:
        assert set(change) - {"op"} == proposal.OPS[change["op"]]
    assert syncplan.summary(plan) == (
        "2 key binding changes and 3 macro changes for 1/Sandgraal-Rizzen"
    )


def test_addons_and_profile_plans() -> None:
    addons = syncplan.parse_plan(
        raw("addons", {"character": "1/Zoë-Realm", "addon": "DBM-Core", "state": "disabled"})
    )
    assert syncplan.summary(addons) == "turn off the addon DBM-Core for 1/Zoë-Realm"
    profile = syncplan.parse_plan(raw("profile", {"profile": "addons-forever-20261214"}))
    assert syncplan.summary(profile) == "put back the saved profile addons-forever-20261214"


@pytest.mark.parametrize(
    "entry",
    [
        pytest.param("not an object", id="constructed-string"),
        pytest.param(raw("proposal", PROPOSAL) | {"id": "x"}, id="constructed-bad-id"),
        pytest.param(raw("proposal", PROPOSAL) | {"extra": 1}, id="constructed-extra-field"),
        pytest.param(raw("proposal", PROPOSAL, schema_version=2), id="constructed-version"),
        pytest.param(raw("proposal", PROPOSAL, schema_version=True), id="constructed-bool-version"),
        pytest.param(raw("file", {"bytes": "AAAA"}), id="constructed-file-bytes"),
        pytest.param(raw("proposal", PROPOSAL, created_at="soon"), id="constructed-bad-time"),
        pytest.param(
            raw("proposal", PROPOSAL, expires_at="2099-01-01T00:00:00"), id="constructed-naive-time"
        ),
        pytest.param(raw("proposal", {**PROPOSAL, "changes": []}), id="constructed-no-change"),
        pytest.param(
            raw("proposal", {**PROPOSAL, "changes": PROPOSAL["changes"] * 101}),
            id="constructed-too-many",
        ),
        pytest.param(
            raw("proposal", {**PROPOSAL, "character": "Sandgraal-Rizzen"}),
            id="constructed-no-realm",
        ),
        pytest.param(
            raw("proposal", {**PROPOSAL, "changes": [{"op": "patch", "addon": "x"}]}),
            id="constructed-patch-op",
        ),
        pytest.param(
            raw(
                "proposal",
                {**PROPOSAL, "changes": [{"op": "bind", "key": "F1", "command": "jump"}]},
            ),
            id="constructed-lowercase-command",
        ),
        pytest.param(
            raw("proposal", {**PROPOSAL, "changes": [{"op": "unbind", "key": "F 1"}]}),
            id="constructed-space-in-key",
        ),
        pytest.param(
            raw(
                "proposal",
                {
                    **PROPOSAL,
                    "changes": [{"op": "macro add", "scope": "account", "name": 'a"b', "body": ""}],
                },
            ),
            id="constructed-quote-in-name",
        ),
        pytest.param(
            raw(
                "proposal",
                {
                    **PROPOSAL,
                    "changes": [
                        {"op": "macro set", "scope": "account", "id": "01", "body": "a\u202eb"}
                    ],
                },
            ),
            id="constructed-bidi-in-body",
        ),
        pytest.param(
            raw(
                "proposal",
                {
                    **PROPOSAL,
                    "changes": [
                        {"op": "macro set", "scope": "account", "id": "01", "body": "a\rb"}
                    ],
                },
            ),
            id="constructed-cr-in-body",
        ),
        pytest.param(
            raw(
                "proposal",
                {
                    **PROPOSAL,
                    "changes": [
                        {"op": "macro set", "scope": "account", "id": "01", "body": "x" * 256}
                    ],
                },
            ),
            id="constructed-long-body",
        ),
        pytest.param(
            raw("addons", {"character": "1/A", "addon": "../Evil", "state": "enabled"}),
            id="constructed-addon-path",
        ),
        pytest.param(
            raw("addons", {"character": "1/A", "addon": "A", "state": "on"}), id="constructed-state"
        ),
        pytest.param(
            raw("addons", {"character": "1/A\u2066", "addon": "A", "state": "enabled"}),
            id="constructed-bidi-character",
        ),
        pytest.param(raw("profile", {"profile": "-rf"}), id="constructed-profile-name"),
        pytest.param(raw("profile", {"profile": 5}), id="constructed-profile-number"),
    ],
)
def test_constructed_malformed_plans_are_refused(entry: object) -> None:
    with pytest.raises(syncplan.PlanError) as caught:
        syncplan.parse_plan(entry)
    words = str(caught.value)
    for text in ("\u202e", "\u2066", "AAAA", "Evil", "-rf"):
        assert text not in words


def test_a_refused_plan_keeps_its_id_so_it_can_be_declined() -> None:
    entry = raw("file", {"bytes": "AAAA"})
    assert syncplan.plan_id_of(entry) == entry["id"]
    assert syncplan.plan_id_of({"id": "nope"}) is None
    assert syncplan.plan_id_of(["x"]) is None


def test_expiry_by_this_computers_clock() -> None:
    plan = syncplan.parse_plan(raw("profile", {"profile": "keys"}))
    assert not syncplan.expired(plan)
    assert syncplan.expired(plan, plan.expires_at)
    assert syncplan.expired(plan, plan.expires_at + timedelta(seconds=1))


def test_toml_strings_keep_every_character() -> None:
    body = syncplan.ProposalPlan.model_validate(
        {
            "character": "1/Zoë",
            "changes": [{"op": "macro set", "scope": "account", "id": "01", "body": 'a\\b"c\né'}],
        }
    )
    doc = tomllib.loads(syncplan.proposal_toml(body).decode("utf-8"))
    assert doc["change"][0]["body"] == 'a\\b"c\né'
    assert doc["character"] == "Zoë"


@pytest.mark.parametrize("path", sorted(WEB_PLANS.glob("*.json")), ids=lambda p: p.name)
def test_the_sites_plans_are_plans_battlehoned_takes(path: Path) -> None:
    sample = json.loads(path.read_text(encoding="utf-8"))
    plan = syncplan.parse_plan(raw(sample["kind"], sample["body"]))
    assert plan.kind == sample["kind"]


def test_the_site_examples_exist() -> None:
    assert {p.stem for p in WEB_PLANS.glob("*.json")} >= {"proposal", "addons", "profile"}


# ─── the calls ───────────────────────────────────────────────────────────────


def site() -> sync.Site:
    return sync.Site(url=URL, key=KEY, url_from="config", key_from="config")


def token(url: str = URL) -> sync.DeviceToken:
    return sync.DeviceToken(TOKEN, url, "2026-12-14T00:00:00+00:00")


def answer(status: int, body: object) -> sync.Send:
    sent: list[sync.RpcRequest] = []

    def send(request: sync.RpcRequest) -> httpsget.Reply:
        sent.append(request)
        return httpsget.Reply(status, json.dumps(body).encode())

    send.sent = sent  # type: ignore[attr-defined]
    return send


def test_pending_plans_sends_the_token_only_to_its_own_site() -> None:
    send = answer(200, {"plans": [], "more": False})
    with pytest.raises(sync.SyncNotLoggedInError):
        sync.pending_plans(site(), token("https://othersite.supabase.co"), send=send)
    assert send.sent == []  # type: ignore[attr-defined]
    assert sync.pending_plans(site(), token(), send=send) == []
    (request,) = send.sent  # type: ignore[attr-defined]
    assert request.url == f"{URL}/rest/v1/rpc/plans_pending"
    assert json.loads(request.body) == {"device_token": TOKEN}


def test_pending_plans_refuses_an_answer_that_is_not_a_page() -> None:
    for body in ({"plans": []}, [], {"plans": {}, "more": False}, {"plans": [], "more": 1}):
        with pytest.raises(sync.SyncUnavailableError):
            sync.pending_plans(site(), token(), send=answer(200, body))


BODY_CAP = 196608  # the migration's cap on one plan's body, 192 KiB


def max_size_proposal() -> dict[str, Any]:
    """A proposal body as large as the cap allows: macro bodies of 255
    two-byte characters, added while the body fits (constructed)."""
    changes: list[dict[str, str]] = []
    change = {"op": "macro set", "scope": "account", "id": "0100000000000001", "body": "é" * 255}
    while True:
        bigger = {"character": "1/Sandgraal-Rizzen", "changes": [*changes, change]}
        if len(json.dumps(bigger, ensure_ascii=False).encode()) > BODY_CAP:
            return {"character": "1/Sandgraal-Rizzen", "changes": changes}
        changes.append(change)


def test_a_full_queue_of_max_size_plans_drains_page_by_page() -> None:
    from test_cli_sync_apply import page_of

    body = max_size_proposal()
    assert len(json.dumps(body, ensure_ascii=False).encode()) > BODY_CAP - 1024
    queue = [raw("proposal", body) for _ in range(syncplan.MAX_PLANS)]
    replies: list[int] = []

    def send(request: sync.RpcRequest) -> httpsget.Reply:
        args = json.loads(request.body)
        data = json.dumps(page_of(queue, args.get("after_id")), ensure_ascii=False).encode()
        replies.append(len(data))
        if len(data) > sync.MAX_REPLY_BYTES:  # what `httpsget` does past its cap
            return httpsget.Reply(200, data[: sync.MAX_REPLY_BYTES], too_large=True)
        return httpsget.Reply(200, data)

    got = sync.pending_plans(site(), token(), send=send)
    assert [p["id"] for p in got] == [p["id"] for p in queue]  # type: ignore[index]
    assert len(replies) == syncplan.MAX_PLANS
    assert max(replies) < sync.MAX_REPLY_BYTES
    for entry in got:
        syncplan.parse_plan(entry)


def test_a_bad_token_is_an_auth_error() -> None:
    bad = answer(403, {"code": "28000", "message": "invalid device token"})
    with pytest.raises(sync.SyncAuthError, match="sync login"):
        sync.pending_plans(site(), token(), send=bad)
    with pytest.raises(sync.SyncAuthError, match="sync login"):
        sync.mark_plan(site(), token(), str(uuid.uuid4()), "applied", send=bad)


def test_mark_plan() -> None:
    plan_id = str(uuid.uuid4())
    send = answer(200, "refused")
    sync.mark_plan(site(), token(), plan_id, "refused", send=send)
    (request,) = send.sent  # type: ignore[attr-defined]
    assert json.loads(request.body) == {
        "device_token": TOKEN,
        "plan_id": plan_id,
        "outcome": "refused",
    }
    # An applied plan that wrote into the install names its snapshot (ADR-0054).
    snap = "20261216T101500.123456Z-0123abcd"
    send = answer(200, "applied")
    sync.mark_plan(site(), token(), plan_id, "applied", snapshot=snap, send=send)
    (request,) = send.sent  # type: ignore[attr-defined]
    assert json.loads(request.body)["snapshot_id"] == snap
    with pytest.raises(ValueError, match="snapshot id"):
        sync.mark_plan(site(), token(), plan_id, "applied", snapshot="../x", send=send)
    with pytest.raises(sync.SyncRejectedError, match="no longer claimed"):
        sync.mark_plan(
            site(),
            token(),
            plan_id,
            "applied",
            send=answer(404, {"code": "P0002", "message": "no such plan"}),
        )
    with pytest.raises(sync.SyncUnavailableError):
        sync.mark_plan(site(), token(), plan_id, "applied", send=answer(200, "declined"))


def test_constructed_expiry_past_24_hours_is_refused() -> None:
    now = datetime.now(UTC)
    with pytest.raises(syncplan.PlanError, match="within 24 hours"):
        syncplan.parse_plan(
            raw("profile", {"profile": "keys"}, expires_at=(now + timedelta(days=30)).isoformat())
        )
    with pytest.raises(syncplan.PlanError, match="within 24 hours"):
        syncplan.parse_plan(
            raw("profile", {"profile": "keys"}, expires_at=(now - timedelta(hours=1)).isoformat())
        )


def test_constructed_plan_queued_in_the_future_is_refused() -> None:
    later = datetime.now(UTC) + timedelta(hours=2)
    with pytest.raises(syncplan.PlanError, match="future"):
        syncplan.parse_plan(
            raw(
                "profile",
                {"profile": "keys"},
                created_at=later.isoformat(),
                expires_at=(later + timedelta(hours=1)).isoformat(),
            )
        )
    # A little skew is taken.
    soon = datetime.now(UTC) + timedelta(minutes=2)
    syncplan.parse_plan(
        raw(
            "profile",
            {"profile": "keys"},
            created_at=soon.isoformat(),
            expires_at=(soon + timedelta(hours=24)).isoformat(),
        )
    )


def test_expired_24_hours_after_it_was_queued() -> None:
    plan = syncplan.parse_plan(raw("profile", {"profile": "keys"}))
    assert not syncplan.expired(plan, plan.created_at + timedelta(hours=23))
    assert syncplan.expired(plan, plan.created_at + syncplan.LIFETIME)


def test_refusals_of_this_computer_are_marked_waiting() -> None:
    later = datetime.now(UTC) + timedelta(hours=2)
    for entry in (
        raw("proposal", PROPOSAL, schema_version=2),
        raw("file", {"bytes": "AAAA"}),
        raw(
            "profile",
            {"profile": "keys"},
            created_at=later.isoformat(),
            expires_at=(later + timedelta(hours=1)).isoformat(),
        ),
    ):
        with pytest.raises(syncplan.PlanError) as caught:
            syncplan.parse_plan(entry)
        assert caught.value.waiting
    with pytest.raises(syncplan.PlanError) as caught:
        syncplan.parse_plan(raw("profile", {"profile": "-rf"}))
    assert not caught.value.waiting
