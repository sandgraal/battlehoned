"""`battlehoned.sync` on its own (M26-07): packets, scopes, the transport and the answers.

Everything is **constructed**: the packets are battlehoned's own format, and the
site's answers are written here in PostgREST's shapes (no Supabase project
to record from; ADR-0012). Nothing reaches the network: `httpsget.fetch` is
replaced where the transport is graded, and every socket is refused.
"""

from __future__ import annotations

import copy
import json
import pickle
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import platformdirs
import pytest
from test_bnet import no_network  # noqa: F401  (autouse: every socket refused)

from battlehoned import httpsget, sync, syncpacket

ME = syncpacket.CharacterRef(name="Constructed", realm="Realm", region="eu")
SITE = sync.Site(
    url="https://x1.supabase.co",
    key="sb_publishable_abcdefgh",
    url_from="config",
    key_from="config",
)
TOKEN = sync.DeviceToken("wld_" + "0" * 64, SITE.url, "2026-12-14T00:00:00+00:00")


def snapshot(**over: Any) -> syncpacket.CharacterSnapshot:
    data: dict[str, Any] = {
        "character": ME,
        "taken_at": datetime(2026, 12, 14, tzinfo=UTC),
        "level": 29,
        "class_name": "ROGUE",
        "gear": [{"slot": "head", "item_id": 1}],
    }
    data.update(over)
    return syncpacket.CharacterSnapshot.model_validate(data)


def match(n: int) -> syncpacket.MatchSummary:
    start = datetime(2026, 12, 14, 0, n % 60, n // 60, tzinfo=UTC)
    return syncpacket.MatchSummary.model_validate(
        {
            "match_id": syncpacket.make_match_id(ME, "Arathi Basin", start),
            "character": ME,
            "map_name": "Arathi Basin",
            "kind": "battleground",
            "level": 29,
            "started_at": start,
            "duration_seconds": 60,
            "result": "loss",
            "status": "final",
            "player": {"damage": 1, "healing": 0, "killing_blows": 0, "deaths": 0},
        }
    )


def test_an_item_needing_a_scope_not_opted_in_is_refused_constructed() -> None:
    allowed = {sync.character_key(ME): ["matches"]}
    with pytest.raises(sync.SyncError, match="gear_talents"):
        sync.packets_of([snapshot()], allowed)
    with pytest.raises(sync.SyncError, match="binds_macros"):
        sync.packets_of(
            [snapshot(gear=None, binds={"binds": 1, "account_macros": 0, "character_macros": 0})],
            {sync.character_key(ME): ["gear_talents"]},
        )
    with pytest.raises(sync.SyncError, match="matches"):
        sync.packets_of([match(1)], {})


def test_a_packet_declares_only_the_scopes_its_items_need_constructed() -> None:
    allowed = {sync.character_key(ME): list(sync.SCOPES)}
    (packet,) = sync.packets_of([snapshot()], allowed)
    assert packet.scopes == ["gear_talents"]


def test_many_items_are_split_into_packets_the_site_takes_constructed() -> None:
    items = [match(n) for n in range(450)]
    packets = sync.packets_of(items, {sync.character_key(ME): ["matches"]})
    assert [len(p.items) for p in packets] == [200, 200, 50]
    assert all(len(sync.packet_bytes(p)) <= sync.MAX_PACKET_BYTES for p in packets)


def test_the_token_never_shows_and_is_never_copied_constructed() -> None:
    assert "0000" not in repr(TOKEN) and "0000" not in str(TOKEN)
    for how in (pickle.dumps, copy.copy, copy.deepcopy):
        with pytest.raises(TypeError):
            how(TOKEN)
    request = sync.RpcRequest(SITE.url, {}, b'{"device_token":"secret"}')
    assert "secret" not in repr(request)
    with pytest.raises(TypeError):
        pickle.dumps(request)


def test_the_transport_is_one_https_request_to_the_site_constructed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen: dict[str, Any] = {}

    def fetch(url: str, **kwargs: Any) -> httpsget.Reply:
        seen.update(kwargs, url=url)
        return httpsget.Reply(200, b'"wld_' + b"1" * 64 + b'"')

    monkeypatch.setattr(httpsget, "fetch", fetch)
    token = sync.redeem(SITE, "wli_" + "a" * 64)
    assert token.secret() == "wld_" + "1" * 64 and token.url == SITE.url
    assert seen["url"] == "https://x1.supabase.co/rest/v1/rpc/redeem_invite"
    assert seen["hosts"] == {"x1.supabase.co"}
    assert seen["follow_redirects"] is False and seen["method"] == "POST"
    assert seen["deadline_s"] is not None
    assert json.loads(seen["body"]) == {"code": "wli_" + "a" * 64}


def _answer(status: int, body: object) -> sync.Send:
    return lambda request: httpsget.Reply(status, json.dumps(body).encode())


@pytest.mark.parametrize(
    ("status", "body", "error"),
    [
        (403, {"code": "28000", "message": "invalid device token"}, sync.SyncAuthError),
        (401, {"code": "42501", "message": "scope matches not granted"}, sync.SyncRejectedError),
        (400, {"code": "22023", "message": "match is malformed"}, sync.SyncRejectedError),
        (413, {"code": "54000", "message": "packet is too large"}, sync.SyncRejectedError),
        (404, {"code": "PGRST202", "message": "no function"}, sync.SyncNotConfiguredError),
        (503, {"message": "down"}, sync.SyncUnavailableError),
        (502, "not an object", sync.SyncUnavailableError),
        (401, {"message": "Invalid API key"}, sync.SyncAuthError),
    ],
)
def test_each_refusal_is_its_own_error_constructed(status: int, body: object, error: type) -> None:
    packet = sync.packets_of([match(1)], {sync.character_key(ME): ["matches"]})[0]
    with pytest.raises(error) as raised:
        sync.ingest(SITE, TOKEN, packet, send=_answer(status, body))
    assert "0000" not in str(raised.value)


def test_a_message_that_is_not_plain_text_is_not_repeated_constructed() -> None:
    packet = sync.packets_of([match(1)], {sync.character_key(ME): ["matches"]})[0]
    with pytest.raises(sync.SyncRejectedError) as raised:
        sync.ingest(
            SITE, TOKEN, packet, send=_answer(400, {"code": "22023", "message": "\x1b[31mred"})
        )
    assert "\x1b" not in str(raised.value)


def test_an_answer_that_is_not_an_ingest_result_is_refused_constructed() -> None:
    packet = sync.packets_of([match(1)], {sync.character_key(ME): ["matches"]})[0]
    with pytest.raises(sync.SyncUnavailableError):
        sync.ingest(SITE, TOKEN, packet, send=_answer(200, {"matches": -1}))


def test_a_token_for_another_site_is_not_sent_constructed() -> None:
    sent: list[object] = []
    other = SITE.model_copy(update={"url": "https://x2.supabase.co"})
    packet = sync.packets_of([match(1)], {sync.character_key(ME): ["matches"]})[0]
    with pytest.raises(sync.SyncNotLoggedInError):
        sync.ingest(other, TOKEN, packet, send=lambda r: sent.append(r))  # type: ignore[arg-type,func-returns-value]
    assert sent == []


def test_a_state_remembers_items_and_keeps_its_log_short_constructed() -> None:
    state = sync.SyncState()
    final = match(1)
    assert state.is_new(final, SITE.url)
    state = state.with_sent([final], "2026-12-14T00:00:00+00:00", SITE.url)
    assert not state.is_new(final, SITE.url)
    provisional = syncpacket.MatchSummary.model_validate(
        final.model_dump() | {"status": "provisional"}
    )
    assert not state.is_new(provisional, SITE.url)
    entry = sync.LogEntry(at="t", host="h", outcome="sent")
    for _ in range(sync.MAX_LOG + 5):
        state = state.with_log(entry)
    assert len(state.log) == sync.MAX_LOG


def test_what_was_sent_is_kept_per_site_and_forgotten_by_a_new_login_constructed() -> None:
    """Review of M26-07 (sent history across logins): another site never
    counts as having an item; `without_sent` forgets one site's only."""
    other = "https://x2.supabase.co"
    state = sync.SyncState().with_sent([match(1)], "2026-12-14T00:00:00+00:00", SITE.url)
    assert not state.is_new(match(1), SITE.url)
    assert state.is_new(match(1), other) and state.is_new(match(1), None)
    state = state.with_sent([match(2)], "2026-12-14T00:00:00+00:00", other)
    cleared = state.without_sent(SITE.url)
    assert cleared.is_new(match(1), SITE.url)
    assert not cleared.is_new(match(2), other)


@pytest.mark.parametrize("logged_in", [True, False], ids=["logged-in", "logged-out"])
def test_a_version_1_state_is_read_as_the_current_logins_or_dropped_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, logged_in: bool
) -> None:
    """A state written before sent items were kept per site (version 1, one
    flat `sent`) is the current login's when there is one, else dropped."""
    monkeypatch.setattr(platformdirs, "user_data_path", lambda *a, **k: tmp_path / "battlehoned")
    if logged_in:
        sync.save_device(TOKEN)
    item = match(1)
    flat = {
        sync.item_key(item): {
            "sha256": sync.item_sha256(item),
            "status": "final",
            "sent_at": "2026-12-14T00:00:00+00:00",
        }
    }
    old = sync.SyncState().model_dump(mode="json") | {"version": 1, "sent": flat, "paused": True}
    path = sync.state_path()
    sync.save_state(sync.SyncState())
    path.write_text(json.dumps(old))
    state = sync.read_state()
    assert state.version == 2 and state.paused is True
    assert state.is_new(item, SITE.url) is (not logged_in)
    assert list(state.sent) == ([TOKEN.url] if logged_in else [])


# ─── identifiers never go up (security review of M26-07) ─────────────────────

# Constructed identifier shapes, one per detector; none is a real one.
SHAPES = {
    "email": "someone@example.invalid",
    "battletag": "Someone#12345",
    "guid": "Player-1234-0ABCDEF1",
    "account": "BNetAccount-1-00000A",
    "guild": "Guild-1-00000B",
    "club": "ClubFinder-1-00000C",
    "home": "/Users/someone/x",
}


@pytest.mark.parametrize("kind", sorted(SHAPES))
def test_a_name_holding_an_identifier_is_refused_by_the_models_constructed(kind: str) -> None:
    value = SHAPES[kind][:64]
    for build in (
        lambda: syncpacket.CharacterRef(name=value, realm="Realm", region="us"),
        lambda: syncpacket.CharacterRef(name="Name", realm=value, region="us"),
        lambda: syncpacket.Killer(name=value, at_seconds=1.0),
        lambda: syncpacket.OpponentRecord(name=value, fights=1, wins=0, losses=1),
    ):
        with pytest.raises(ValueError) as raised:
            build()
        assert SHAPES[kind] not in str(raised.value).split("input_value")[0]


@pytest.mark.parametrize("kind", sorted(SHAPES))
def test_a_packet_holding_an_identifier_is_not_sent_constructed(kind: str) -> None:
    sent: list[object] = []
    packet = sync.packets_of([match(1)], {sync.character_key(ME): ["matches"]})[0]
    # The models refuse these in every name, so this packet is made past them
    # (model_construct), as a field the models do not check could carry one.
    item = packet.items[0]
    assert isinstance(item, syncpacket.MatchSummary)
    bad_ref = syncpacket.CharacterRef.model_construct(name=SHAPES[kind], realm="R", region="eu")
    bad = packet.model_copy(update={"items": [item.model_copy(update={"character": bad_ref})]})
    with pytest.raises(sync.SyncIdentifierError) as raised:
        sync.ingest(SITE, TOKEN, bad, send=lambda r: sent.append(r))  # type: ignore[arg-type,func-returns-value]
    assert sent == []
    assert SHAPES[kind] not in str(raised.value)


def test_a_recap_id_that_is_not_a_uuid_is_refused_constructed() -> None:
    packet = sync.packets_of([match(1)], {sync.character_key(ME): ["matches"]})[0]
    mid = packet.items[0]
    assert isinstance(mid, syncpacket.MatchSummary)
    good = {"matches": 1, "characters": 0, "recaps": [{"match_id": mid.match_id}]}
    for recap_id in ("../../etc", "<script>", "0" * 36, "x" * 64):
        body = good | {"recaps": [{"match_id": mid.match_id, "recap_id": recap_id}]}
        with pytest.raises(sync.SyncUnavailableError):
            sync.ingest(SITE, TOKEN, packet, send=_answer(200, body))
    ok = good | {
        "recaps": [{"match_id": mid.match_id, "recap_id": "0f0e0d0c-0b0a-4908-8706-050403020100"}]
    }
    assert sync.ingest(SITE, TOKEN, packet, send=_answer(200, ok)).recaps[0].recap_id


# ─── reports (M26-11) ────────────────────────────────────────────────────────

# The committed report fixtures (`web/fixtures/reports/`, provenance row in
# `web/fixtures/README.md`), each moved to this file's constructed character.
REPORTS = Path(__file__).resolve().parents[3] / "web" / "fixtures" / "reports"


def report(name: str) -> syncpacket.ReportItem:
    data = json.loads((REPORTS / f"{name}.json").read_text(encoding="utf-8"))
    return syncpacket.ReportItem.model_validate(data | {"character": ME.model_dump()})


def test_a_report_only_batch_is_one_reports_packet() -> None:
    """Codex on #894: a batch of reports alone built a packet with no scope."""
    items: list[syncpacket.SyncItem] = [report("doctor"), report("snap-list")]
    (packet,) = sync.packets_of(items, {sync.character_key(ME): ["reports"]})
    assert packet.scopes == ["reports"]
    assert [i.type for i in packet.items] == ["report", "report"]


def test_a_mixed_batch_puts_reports_in_packets_of_their_own() -> None:
    """The site's `sync_reports` takes the reports scope alone and
    `sync_ingest` everything else: a mixed batch is two packets."""
    items: list[syncpacket.SyncItem] = [report("doctor"), match(1), snapshot(), report("char-show")]
    packets = sync.packets_of(items, {sync.character_key(ME): list(sync.SCOPES)})
    assert [p.scopes for p in packets] == [["matches", "gear_talents"], ["reports"]]
    assert [i.type for i in packets[0].items] == ["match", "character"]
    assert [i.type for i in packets[1].items] == ["report", "report"]


def test_a_report_needs_the_reports_scope() -> None:
    with pytest.raises(sync.SyncError, match="reports"):
        sync.packets_of([report("doctor")], {sync.character_key(ME): ["matches", "gear_talents"]})


def test_reports_are_split_by_the_size_the_site_measures(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Each packet stays under `MAX_PACKET_BYTES` both as sent and as the
    site's `jsonb` text (`syncpacket.body_bytes`), which is the larger.

    The bound is lowered to a tenth (M26-32): the split re-measures a growing
    packet, so the real 900 KiB took 16 s. The report is the smaller
    `char-spells` one, so several fit in a packet and the gap between the
    bytes sent and the jsonb text (about 10%) decides where the split falls:
    a `packets_of` blind to `body_bytes` fails here. The test reads the bound
    back from the module."""
    monkeypatch.setattr(sync, "MAX_PACKET_BYTES", 90 * 1024)
    big = report("char-spells")
    size = syncpacket.body_bytes(big.model_dump(mode="json"))
    many = (sync.MAX_PACKET_BYTES // size) + 2
    items: list[syncpacket.SyncItem] = [big] * many
    packets = sync.packets_of(items, {sync.character_key(ME): ["reports"]})
    assert len(packets) >= 2
    assert sum(len(p.items) for p in packets) == many
    for p in packets:
        assert syncpacket.body_bytes(p.model_dump(mode="json")) <= sync.MAX_PACKET_BYTES
        assert len(sync.packet_bytes(p)) <= sync.MAX_PACKET_BYTES


def test_a_reports_packet_goes_to_sync_reports() -> None:
    seen: list[sync.RpcRequest] = []

    def send(request: sync.RpcRequest) -> httpsget.Reply:
        seen.append(request)
        return httpsget.Reply(200, b'{"reports": 1}')

    (packet,) = sync.packets_of([report("doctor")], {sync.character_key(ME): ["reports"]})
    got = sync.ingest(SITE, TOKEN, packet, send=send)
    assert got.reports == 1 and got.matches == 0 and got.characters == 0
    (request,) = seen
    assert request.url == f"{SITE.url}/rest/v1/rpc/sync_reports"
    (packet_m,) = sync.packets_of([match(1)], {sync.character_key(ME): ["matches"]})
    sync.ingest(SITE, TOKEN, packet_m, send=_answer(200, {"matches": 1, "characters": 0}))


def test_an_answer_of_the_other_function_is_refused() -> None:
    (reports,) = sync.packets_of([report("doctor")], {sync.character_key(ME): ["reports"]})
    with pytest.raises(sync.SyncUnavailableError):
        sync.ingest(SITE, TOKEN, reports, send=_answer(200, {"matches": 0, "characters": 0}))
    (matches,) = sync.packets_of([match(1)], {sync.character_key(ME): ["matches"]})
    with pytest.raises(sync.SyncUnavailableError):
        sync.ingest(SITE, TOKEN, matches, send=_answer(200, {"reports": 1}))


def test_a_report_is_remembered_by_character_and_kind_not_its_time() -> None:
    """A report is sent again only when its body changes; its key is not a
    snapshot's, so the two never stand for each other."""
    doctor = report("doctor")
    later = doctor.model_copy(update={"synced_at": datetime(2027, 1, 1, tzinfo=UTC)})
    assert sync.item_key(doctor) != sync.item_key(report("snap-list"))
    assert sync.item_key(doctor) != sync.item_key(snapshot())
    state = sync.SyncState().with_sent([doctor], "2026-12-14T00:00:00+00:00", SITE.url)
    assert not state.is_new(later, SITE.url)
    changed = syncpacket.ReportItem.model_validate(
        doctor.model_dump() | {"body": doctor.body | {"found_by": "environment"}}
    )
    assert state.is_new(changed, SITE.url)


def test_a_level_once_sent_is_not_followed_by_none_constructed() -> None:
    """M26-42: the same match read again from an older log has no level; a
    final one already sent with its level is not sent again that way, but a
    provisional one still gets its final."""

    def of(status: str, level: int | None) -> syncpacket.MatchSummary:
        return syncpacket.MatchSummary.model_validate(
            match(1).model_dump() | {"status": status, "level": level}
        )

    at = "2026-12-15T00:00:00+00:00"
    sent = sync.SyncState().with_sent([of("final", 29)], at, SITE.url)
    assert not sent.is_new(of("final", None), SITE.url)
    half = sync.SyncState().with_sent([of("provisional", 29)], at, SITE.url)
    assert half.is_new(of("final", None), SITE.url)
    after = half.with_sent([of("final", None)], at, SITE.url)
    assert not after.is_new(of("final", None), SITE.url)
    never = sync.SyncState().with_sent([of("final", None)], at, SITE.url)
    assert not never.is_new(of("final", None), SITE.url)
    assert never.is_new(of("final", 29), SITE.url)
