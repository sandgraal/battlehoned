"""The `crew` sync scope (M27-27; ADR-0036, ADR-0050 amendment of 2026-12-14).

CONSTRUCTED INPUT (AGENTS.md L8, the crew-book exception): the books are
`_crew_build`'s invented ones, synced into a crew database under a redirected
user data directory. The owner-run `@live` test of the crew book reader is
`test_crewdb_live.py`'s; nothing here reads a real install or the network.
"""

# ruff: noqa: F811 - `make` is test_crewdb's fixture, imported and requested by name

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

import pytest
import typer

sys.path.insert(0, str(Path(__file__).resolve().parent / "parser"))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from _crew_build import ACCOUNT, FLAVOR, KEY_A, KEY_B, KEY_C, KEY_D, NOTE, book, match, player
from test_bnet import no_network  # noqa: F401  (autouse: every socket refused)
from test_crewdb import make  # noqa: F401 - the fixture

from battlehoned import cli, crewdb, crewsync, redact, sync, syncpacket, syncplan

REF = syncpacket.CharacterRef(region="us", realm="Constructedrealm", name="Constructeda")


def _book() -> bytes:
    return book(
        {
            KEY_A: player(rating="bad", note=NOTE, met=3),
            KEY_B: player(rating="good", met=9, note=None),
            KEY_C: player(met=1),
        },
        current=[KEY_A],
    )


def _built(make: Any) -> list[tuple[str, str, dict[str, Any]]]:
    env = make(_book())
    env.sync()
    return crewsync.build(FLAVOR, ACCOUNT)


def test_build_constructed_book_holds_ratings_and_notes(make: Any) -> None:
    bodies = _built(make)
    kinds = [(k, s) for k, s, _ in bodies]
    assert ("crew list", "1") in kinds
    page = next(b for k, _, b in bodies if k == "crew list")
    by_key = {p["key"]: p for p in page["players"]}
    assert by_key[KEY_A]["rating"] == "bad" and by_key[KEY_A]["note"] == NOTE
    assert by_key[KEY_B]["rating"] == "good" and by_key[KEY_B]["note"] is None
    assert page["total"] == 3 and page["cut"] == 0
    # A rating or a note: its own `crew show`; a player with neither has none.
    shown = {s for k, s, _ in bodies if k == "crew show"}
    assert shown == {KEY_A, KEY_B}


def test_no_guid_chat_link_or_path_in_any_body(make: Any) -> None:
    for kind, subject, body in _built(make):
        text = json.dumps(body)
        for word in ("guid", "whisper", "links", "portrait", "message", "log_lines", "/", "\\"):
            assert word not in text.replace(NOTE, ""), (kind, word)
        assert syncpacket.body_problem(body) is None
        item = syncpacket.make_crew_item(
            kind, subject, REF, body, install_root="/constructed/install", accounts=[ACCOUNT]
        )
        assert item.kind == kind


def test_reading_goes_through_the_read_only_open(
    make: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    env = make(_book())
    env.sync()
    before = env.db_sha()

    def refuse(*a: Any, **k: Any) -> None:
        raise AssertionError("a writer opened the crew database")

    monkeypatch.setattr(crewdb, "_open", refuse)
    assert crewsync.build(FLAVOR, ACCOUNT)
    assert env.db_sha() == before


def test_no_database_sends_nothing_unless_this_computer_sent_a_book(make: Any) -> None:
    make(_book())
    # A computer that never had a book cannot empty another computer's.
    assert crewsync.build(FLAVOR, ACCOUNT) == []
    ((kind, subject, body),) = crewsync.build(FLAVOR, ACCOUNT, emptied=True)
    assert (kind, subject, body["players"]) == ("crew list", "1", [])


def test_matches_kind(make: Any) -> None:
    env = make(
        book({KEY_A: player(), KEY_B: player()}, schema=2, matches=[match([KEY_A], [KEY_B])])
    )
    env.sync()
    bodies = {k: b for k, _, b in crewsync.build(FLAVOR, ACCOUNT)}
    assert bodies["crew matches"]["matches"][0]["foes"] == [KEY_B]


def test_list_pages_each_fit_the_cap(make: Any, monkeypatch: pytest.MonkeyPatch) -> None:
    env = make(_book())
    env.sync()
    rows = [
        crewdb.CrewRow(key=f"Constructed{n:05d}-Fakerealm", note="x" * 1900, rating="good")
        for n in range(900)
    ]
    monkeypatch.setattr(crewdb, "read", lambda *a, **k: rows)
    pages = [b for k, _, b in crewsync.build(FLAVOR, ACCOUNT) if k == "crew list"]
    assert len(pages) > 1
    assert all(syncpacket.body_bytes(p) <= syncpacket.MAX_REPORT_BYTES for p in pages)
    assert sum(len(p["players"]) for p in pages) + pages[0]["cut"] == 900
    assert [p["page"] for p in pages] == list(range(1, len(pages) + 1))


def test_identifier_in_a_note_is_redacted_before_it_goes(make: Any) -> None:
    env = make(book({KEY_A: player(note="mail me constructed@example.invalid")}))
    env.sync()
    (_, subject, body) = next(b for b in crewsync.build(FLAVOR, ACCOUNT) if b[0] == "crew list")
    item = syncpacket.make_crew_item(
        "crew list", subject, REF, body, install_root="/constructed/install"
    )
    assert "constructed@example.invalid" not in json.dumps(item.model_dump(mode="json"))
    assert redact.identifier_kinds(json.dumps(item.model_dump(mode="json"))) == []


def test_a_crew_item_needs_its_scope_and_travels_alone(make: Any) -> None:
    (kind, subject, body) = _built(make)[0]
    item = syncpacket.make_crew_item(kind, subject, REF, body, install_root="/constructed/install")
    key = sync.character_key(REF)
    with pytest.raises(sync.SyncError, match="crew"):
        sync.packets_of([item], {key: ["reports", "matches"]})
    (packet,) = sync.packets_of([item], {key: ["crew"]})
    assert packet.scopes == ["crew"]
    with pytest.raises(ValueError, match="alone"):
        syncpacket.SyncPacket(client_version="1.0", scopes=["crew", "reports"], items=[item])
    with pytest.raises(ValueError, match="crew"):
        syncpacket.SyncPacket(client_version="1.0", scopes=["reports"], items=[item])


def test_a_wrong_body_or_subject_is_refused(make: Any) -> None:
    (kind, subject, body) = _built(make)[0]
    root = "/constructed/install"
    with pytest.raises(ValueError):
        syncpacket.make_crew_item(kind, "", REF, body, install_root=root)
    with pytest.raises(ValueError):
        syncpacket.make_crew_item(kind, subject, REF, {**body, "extra": 1}, install_root=root)
    with pytest.raises(ValueError):
        syncpacket.make_crew_item("char show", "", REF, body, install_root=root)


def test_crew_packet_goes_to_sync_crew(monkeypatch: pytest.MonkeyPatch, make: Any) -> None:
    (kind, subject, body) = _built(make)[0]
    item = syncpacket.make_crew_item(kind, subject, REF, body, install_root="/constructed/x")
    packet = syncpacket.SyncPacket(client_version="1.0", scopes=["crew"], items=[item])
    called: list[str] = []

    def call(site: Any, function: str, args: Any, send: Any) -> Any:
        called.append(function)
        return {"crew": 1}

    monkeypatch.setattr(sync, "_call", call)
    site = sync.Site(
        url="https://constructedsite.supabase.co",
        key="sb_publishable_" + "c" * 20,
        url_from="config",
        key_from="config",
    )
    token = sync.DeviceToken("wld_" + "cd" * 32, site.url, "2026-12-14T00:00:00+00:00")
    assert sync.ingest(site, token, packet).crew == 1
    assert called == ["sync_crew"]


@pytest.mark.parametrize(
    ("kind", "body", "ok"),
    [
        ("crew_rate", {"player": KEY_A, "rating": "good"}, True),
        ("crew_rate", {"player": KEY_A, "rating": None}, True),
        ("crew_rate", {"player": KEY_A, "rating": "great"}, False),
        ("crew_note", {"player": KEY_A, "text": "a note"}, True),
        ("crew_note", {"player": KEY_A, "text": None}, True),
        ("crew_note", {"player": KEY_A, "text": "a|b"}, False),
        ("crew_note", {"player": KEY_A, "text": "x" * 2001}, False),
        ("crew_forget", {"player": KEY_A, "all": False}, True),
        ("crew_forget", {"player": None, "all": True}, True),
        ("crew_forget", {"player": KEY_A, "all": True}, False),
        ("crew_forget", {"player": None, "all": False}, False),
        ("crew_send", {}, True),
        ("crew_send", {"x": 1}, False),
        ("crew_sync", {}, True),
    ],
)
def test_crew_plan_kinds(kind: str, body: dict[str, Any], ok: bool) -> None:
    from test_syncplan import raw

    if ok:
        plan = syncplan.parse_plan(raw(kind, body))
        assert plan.kind in syncplan.CREW_KINDS
        assert syncplan.summary(plan)
    else:
        with pytest.raises(syncplan.PlanError):
            syncplan.parse_plan(raw(kind, body))


def test_page_one_names_every_item_of_the_book(make: Any) -> None:
    bodies = _built(make)
    page = next(b for k, s_, b in bodies if k == "crew list" and s_ == "1")
    named = {(r["kind"], r["subject"]) for r in page["keep"]}
    assert named == {(k, s_) for k, s_, _ in bodies}
    assert all(not b["keep"] for k, s_, b in bodies if k == "crew list" and s_ != "1")


def test_forget_all_still_sends_an_empty_page_one_so_the_site_clears(make: Any) -> None:
    env = make(_book())
    env.sync()
    crewdb.forget(FLAVOR, ACCOUNT, None)
    assert crewsync.build(FLAVOR, ACCOUNT) == []
    (item,) = crewsync.build(FLAVOR, ACCOUNT, emptied=True)
    assert item[:2] == ("crew list", "1")
    assert item[2]["players"] == [] and item[2]["keep"] == [{"kind": "crew list", "subject": "1"}]


def test_a_forgotten_player_leaves_keep_and_the_list(make: Any) -> None:
    env = make(_book())
    env.sync()
    assert crewdb.forget(FLAVOR, ACCOUNT, [KEY_A]) == 1
    bodies = crewsync.build(FLAVOR, ACCOUNT)
    page = next(b for k, _, b in bodies if k == "crew list")
    assert KEY_A not in {p["key"] for p in page["players"]}
    assert {"kind": "crew show", "subject": KEY_A} not in page["keep"]
    assert KEY_A not in {s_ for k, s_, _ in bodies if k == "crew show"}


def test_a_subject_must_be_what_the_body_names(make: Any) -> None:
    bodies = _built(make)
    root = "/constructed/install"
    kind, _, body = next(b for b in bodies if b[0] == "crew show")
    with pytest.raises(ValueError, match="subject"):
        syncpacket.make_crew_item(kind, "someone@example.invalid", REF, body, install_root=root)
    kind, _, body = next(b for b in bodies if b[0] == "crew list")
    with pytest.raises(ValueError, match="subject"):
        syncpacket.make_crew_item(kind, "2", REF, body, install_root=root)


def test_a_row_the_models_refuse_is_skipped_not_raised(
    make: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    env = make(_book())
    env.sync()
    real = crewsync.player_of

    def refuse_one(row: Any) -> Any:
        if row.key == KEY_B:
            return crewsync.CrewPlayer.model_validate({"key": ""})
        return real(row)

    monkeypatch.setattr(crewsync, "player_of", refuse_one)
    skipped: list[str] = []
    bodies = crewsync.build(FLAVOR, ACCOUNT, skipped=skipped)
    assert skipped and bodies
    page = next(b for k, _, b in bodies if k == "crew list")
    assert KEY_B not in {p["key"] for p in page["players"]}


def test_a_note_of_two_thousand_bytes_is_counted_in_bytes() -> None:
    from test_syncplan import raw

    ok = {"player": KEY_A, "text": "a" * 2000}
    syncplan.parse_plan(raw("crew_note", ok))
    too_long = {"player": KEY_A, "text": "é" * 1001}  # 1,001 characters, 2,002 bytes
    with pytest.raises(syncplan.PlanError):
        syncplan.parse_plan(raw("crew_note", too_long))
    with pytest.raises(syncplan.PlanError):
        syncplan.parse_plan(raw("crew_rate", {"player": "é" * 129, "rating": "good"}))


def test_a_page_one_makes_this_computer_send_its_crew_items_again(make: Any) -> None:
    bodies = _built(make)
    items = [
        syncpacket.make_crew_item(k, s_, REF, b, install_root="/constructed/install")
        for k, s_, b in bodies
    ]
    other = syncpacket.CharacterRef(region="us", realm="Constructedrealm", name="Constructedb")
    state = sync.SyncState().with_sent(items, "2026-12-15T12:00:00+00:00", "https://site.invalid")
    assert len(state.crew_sent_of(REF)) == len(items) and state.crew_sent_of(other) == []
    again = state.without_crew_of(REF, "https://site.invalid")
    assert again.crew_sent_of(REF) == []
    assert all(again.is_new(i, "https://site.invalid") for i in items)
    # Another site's memory and another character's are left alone.
    assert state.without_crew_of(other, "https://site.invalid") == state


@pytest.mark.parametrize(
    ("kind", "body"),
    [
        ("crew_rate", {"player": KEY_A, "rating": "good"}),
        ("crew_note", {"player": KEY_A, "text": "a note"}),
        ("crew_forget", {"player": None, "all": True}),
        ("crew_send", {}),
        ("crew_sync", {}),
    ],
)
def test_a_crew_plan_answered_no_runs_nothing(
    make: Any, monkeypatch: pytest.MonkeyPatch, kind: str, body: dict[str, Any]
) -> None:
    """`crew sync` asks nothing for a book that is not held, and every crew
    command writes the database before its own question: the plan asks first."""
    from test_syncplan import raw

    env = make(_book())
    env.sync()
    env.save(book({KEY_A: player(rating="bad"), KEY_D: player()}))  # something new to sync
    before, live = env.db_sha(), env.data()
    asked: list[str] = []

    def no(question: str, yes: bool) -> None:
        asked.append(question)
        raise typer.Exit(1)

    monkeypatch.setattr(cli._cmd_sync, "_confirm", no)
    plan = syncplan.parse_plan(raw(kind, body))
    with pytest.raises(typer.Exit):
        cli._cmd_sync._run_plan(plan, account=None, root=env.root, flavor=FLAVOR)
    assert asked == ["Apply this plan?"]
    assert env.db_sha() == before and env.data() == live
