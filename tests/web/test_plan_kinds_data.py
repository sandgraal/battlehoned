"""Plan kinds that write only battlehoned's data folder (M27-10).

`web/supabase/migrations/*_plan_kinds_data.sql` widens the plan queue's kind
check and replaces `_valid_plan`; `battlehoned.syncplan` holds the same
shapes on the player's machine. Every body here is checked both ways: each
good body is taken by the database and by `syncplan.parse_plan`, and each
malformed one is refused by both. The database tests run every migration in
a Postgres container with `test_sync_migration.py`'s harness (skipped as it
is, without Docker or the pinned image); the Python ones and the SQL text
checks run everywhere.

Every body, player and name here is constructed.
"""

from __future__ import annotations

import json
import re
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any, get_args

import pytest
from test_sync_migration import MIGRATIONS, Postgres, _login, _q
from test_sync_migration import pg as pg  # the module-scoped container

from battlehoned import notestore, practicestore, profiles, syncplan
from battlehoned.cli import _cmd_log

ROOT = Path(__file__).resolve().parents[2]
MIGRATION = next(m for m in MIGRATIONS if m.name.endswith("_plan_kinds_data.sql"))
PLANS_TS = ROOT / "web" / "src" / "generated" / "plans.ts"
CHARACTER = "1/Constructeda"
PLAYER = "00000000-0000-4000-8000-0000000027aa"

# One good body (or more) of every new kind, constructed.
GOOD: list[tuple[str, Any]] = [
    ("note", {"character": CHARACTER, "text": "Twink at 29.\nBring the rod."}),
    ("note", {"character": CHARACTER, "text": None}),
    ("note", {"character": CHARACTER, "text": "Zoë é 中文"}),
    ("link", {"character": CHARACTER, "address": "https://forevertwinking.com/builds/abcd1234"}),
    ("link", {"character": CHARACTER, "address": "aBcD1234eFgH5678"}),
    ("link", {"character": CHARACTER, "forget": {"site": "warcraftlogs", "kind": "report"}}),
    (
        "practice_save",
        {
            "file": "WoWCombatLog-040126_021630.txt",
            "segment": 1,
            "gap": 10.0,
            "since": None,
            "until": None,
            "label": "opener",
        },
    ),
    (
        "practice_save",
        {"file": None, "segment": 3, "gap": None, "since": 0, "until": 1775000000, "label": None},
    ),
    (
        "practice_save",
        {"file": None, "segment": 2, "gap": 15, "since": None, "until": None, "label": None},
    ),
    ("practice_goal", {"metric": "gcd-busy", "spell": None, "target": "95%"}),
    ("practice_goal", {"metric": "uptime", "spell": "Corruption", "target": "80"}),
    ("practice_goal", {"metric": "longest-pause", "spell": None, "target": "2.5s"}),
    ("practice_goal", {"metric": "casts", "spell": "Shadow Bolt", "target": None}),
    (
        "talents_save",
        {
            "name": "pvp-29",
            "tree": 1,
            "nodes": [{"node": 1, "rank": 1, "entry": None}, {"node": 2, "rank": 3, "entry": 7}],
            "replace": False,
        },
    ),
    ("talents_save", {"name": "empty", "tree": 4, "nodes": [], "replace": True}),
    (
        "looks_save",
        {
            "name": "constructed-look",
            "race_id": 1,
            "body_type": 0,
            "class_id": 1,
            "choices": {"1": 2, "3": 4},
            "replace": False,
        },
    ),
    (
        "looks_save",
        {
            "name": "b",
            "race_id": 2,
            "body_type": 1,
            "class_id": None,
            "choices": {},
            "replace": True,
        },
    ),
    ("profile_save", {"profile": "keys", "presets": ["bindings", "macros"]}),
    ("snap_create", {"message": "before the patch", "screenshots": False}),
    ("snap_create", {"message": "", "screenshots": True}),
    ("market_sync", {}),
    ("share_save", {"text": "!E2!" + "Ab+/=" * 20}),
    ("share_save", {"text": "!WA:2!abc\ndef"}),
]

NOTE = {"character": CHARACTER, "text": "x"}
SAVE = {"file": None, "segment": 1, "gap": None, "since": None, "until": None, "label": None}
GOAL = {"metric": "dps", "spell": None, "target": "10"}
TALENTS = {"name": "a", "tree": 1, "nodes": [], "replace": False}
NODE = {"node": 1, "rank": 1, "entry": None}
LOOK = {
    "name": "a",
    "race_id": 1,
    "body_type": 0,
    "class_id": None,
    "choices": {},
    "replace": False,
}
SNAP = {"message": "", "screenshots": False}

# Malformed bodies of every new kind, constructed: each is refused by both.
BAD: list[tuple[str, str, Any]] = [
    ("note-no-realm", "note", {"character": "Constructeda", "text": "x"}),
    ("note-extra-key", "note", {**NOTE, "flavor": "_x_"}),
    ("note-no-text-key", "note", {"character": CHARACTER}),
    ("note-empty", "note", {**NOTE, "text": ""}),
    ("note-blank", "note", {**NOTE, "text": " \n" + chr(0x3000) + " "}),
    ("note-long", "note", {**NOTE, "text": "x" * 2001}),
    ("note-tab", "note", {**NOTE, "text": "a\tb"}),
    ("note-bidi", "note", {**NOTE, "text": "a" + chr(0x202E) + "b"}),
    ("note-escape", "note", {**NOTE, "text": "a\u001b[31mb"}),
    ("note-number", "note", {**NOTE, "text": 7}),
    ("note-path-character", "note", {**NOTE, "character": "1/../x"}),
    (
        "link-both",
        "link",
        {"character": CHARACTER, "address": "abcdabcd", "forget": {"site": "a", "kind": "b"}},
    ),
    ("link-newline", "link", {"character": CHARACTER, "address": "https://a.example/\nx"}),
    ("link-empty", "link", {"character": CHARACTER, "address": ""}),
    ("link-long", "link", {"character": CHARACTER, "address": "a" * 2001}),
    (
        "link-forget-upper",
        "link",
        {"character": CHARACTER, "forget": {"site": "WCL", "kind": "report"}},
    ),
    ("link-forget-no-kind", "link", {"character": CHARACTER, "forget": {"site": "warcraftlogs"}}),
    (
        "link-forget-extra",
        "link",
        {"character": CHARACTER, "forget": {"site": "a", "kind": "b", "x": "c"}},
    ),
    ("practice-save-path", "practice_save", {**SAVE, "file": "../WTF/Config.wtf"}),
    ("practice-save-backslash", "practice_save", {**SAVE, "file": "a\\b.txt"}),
    ("practice-save-dotdot", "practice_save", {**SAVE, "file": ".."}),
    ("practice-save-segment-0", "practice_save", {**SAVE, "segment": 0}),
    ("practice-save-segment-float", "practice_save", {**SAVE, "segment": 1.5}),
    ("practice-save-segment-text", "practice_save", {**SAVE, "segment": "1"}),
    ("practice-save-gap-low", "practice_save", {**SAVE, "gap": 0.5}),
    ("practice-save-gap-high", "practice_save", {**SAVE, "gap": 601}),
    ("practice-save-gap-text", "practice_save", {**SAVE, "gap": "10"}),
    ("practice-save-since-negative", "practice_save", {**SAVE, "since": -1}),
    ("practice-save-label-long", "practice_save", {**SAVE, "label": "x" * 81}),
    ("practice-save-label-bidi", "practice_save", {**SAVE, "label": "a" + chr(0x2066) + "b"}),
    ("practice-save-missing-key", "practice_save", {k: v for k, v in SAVE.items() if k != "gap"}),
    ("practice-goal-metric", "practice_goal", {**GOAL, "metric": "haste"}),
    ("practice-goal-target-word", "practice_goal", {**GOAL, "target": "lots"}),
    ("practice-goal-target-negative", "practice_goal", {**GOAL, "target": "-5"}),
    ("practice-goal-target-number", "practice_goal", {**GOAL, "target": 95}),
    ("practice-goal-spell-newline", "practice_goal", {**GOAL, "spell": "a\nb"}),
    ("practice-goal-spell-empty", "practice_goal", {**GOAL, "spell": ""}),
    ("talents-name", "talents_save", {**TALENTS, "name": "-rf"}),
    ("talents-tree-negative", "talents_save", {**TALENTS, "tree": -1}),
    ("talents-tree-big", "talents_save", {**TALENTS, "tree": 1_000_000_000}),
    ("talents-replace-text", "talents_save", {**TALENTS, "replace": "yes"}),
    ("talents-node-twice", "talents_save", {**TALENTS, "nodes": [NODE, NODE]}),
    ("talents-node-extra", "talents_save", {**TALENTS, "nodes": [{**NODE, "x": 1}]}),
    ("talents-node-rank", "talents_save", {**TALENTS, "nodes": [{**NODE, "rank": 1000}]}),
    ("talents-node-entry-text", "talents_save", {**TALENTS, "nodes": [{**NODE, "entry": "7"}]}),
    ("talents-nodes-object", "talents_save", {**TALENTS, "nodes": {"1": 1}}),
    ("looks-body-type", "looks_save", {**LOOK, "body_type": 2}),
    ("looks-body-type-bool", "looks_save", {**LOOK, "body_type": True}),
    ("looks-choice-key", "looks_save", {**LOOK, "choices": {"a": 1}}),
    ("looks-choice-value", "looks_save", {**LOOK, "choices": {"1": "2"}}),
    ("looks-choices-list", "looks_save", {**LOOK, "choices": [[1, 2]]}),
    ("looks-name", "looks_save", {**LOOK, "name": "a b"}),
    ("profile-save-no-preset", "profile_save", {"profile": "keys", "presets": []}),
    ("profile-save-path", "profile_save", {"profile": "keys", "presets": ["WTF/Config.wtf"]}),
    ("profile-save-twice", "profile_save", {"profile": "keys", "presets": ["ui", "ui"]}),
    (
        "profile-save-subtree",
        "profile_save",
        {"profile": "keys", "presets": ["ui"], "subtree": ["WTF"]},
    ),
    ("profile-save-name", "profile_save", {"profile": "../keys", "presets": ["ui"]}),
    ("snap-reserved", "snap_create", {**SNAP, "message": "profile:keys"}),
    ("snap-reserved-deleted", "snap_create", {**SNAP, "message": "deleted-profile:keys"}),
    ("snap-long", "snap_create", {**SNAP, "message": "x" * 201}),
    ("snap-newline", "snap_create", {**SNAP, "message": "a\nb"}),
    ("snap-screenshots-number", "snap_create", {**SNAP, "screenshots": 1}),
    ("market-sync-extra", "market_sync", {"account": "X"}),
    ("market-sync-array", "market_sync", []),
    ("share-short", "share_save", {"text": "-"}),
    ("share-unicode", "share_save", {"text": "!WA:2!abcdé"}),
    ("share-escape", "share_save", {"text": "!WA:2!abc\u001b[2J"}),
    ("share-long", "share_save", {"text": "a" * (syncplan.MAX_SHARE_CHARS + 1)}),
    ("share-path", "share_save", {"file": "/etc/passwd"}),
    ("note-tag", "note", {**NOTE, "text": "flag " + chr(0xE0067) + chr(0xE007F)}),
    ("note-u0600", "note", {**NOTE, "text": "a" + chr(0x600) + "b"}),
    ("character-tag", "note", {**NOTE, "character": "1/Constructed" + chr(0xE0041)}),
    ("snap-tag", "snap_create", {**SNAP, "message": "x" + chr(0xE0041)}),
    ("link-format", "link", {"character": CHARACTER, "address": "abcd" + chr(0x110BD) + "efgh"}),
    ("share-quotes", "share_save", {"text": '"' * syncplan.MAX_SHARE_CHARS}),
    ("share-backslashes", "share_save", {"text": "\\" * 100_000}),
    ("share-line-feeds", "share_save", {"text": "!WA:2!" + "a\n" * 65_536}),
]


def _raw(kind: str, body: Any) -> dict[str, Any]:
    now = datetime.now(UTC)
    return {
        "id": str(uuid.uuid4()),
        "schema_version": 1,
        "kind": kind,
        "body": body,
        "created_at": now.isoformat(),
        "expires_at": (now + timedelta(hours=1)).isoformat(),
    }


# ─── Python ──────────────────────────────────────────────────────────────────


def test_every_data_kind_has_a_good_and_a_bad_body() -> None:
    assert {kind for kind, _ in GOOD} == set(syncplan.DATA_KINDS)
    assert {kind for _, kind, _ in BAD} == set(syncplan.DATA_KINDS)
    assert syncplan.KINDS[:3] == ("proposal", "addons", "profile")


@pytest.mark.parametrize(("kind", "body"), GOOD, ids=[f"{k}-{i}" for i, (k, _) in enumerate(GOOD)])
def test_constructed_good_bodies_are_taken_by_battlehoned(kind: str, body: Any) -> None:
    plan = syncplan.parse_plan(_raw(kind, body))
    assert plan.kind == kind
    assert syncplan.summary(plan)
    assert plan.body.model_dump(mode="json") == body


@pytest.mark.parametrize(
    ("kind", "body"), [(k, b) for _, k, b in BAD], ids=[f"constructed-{n}" for n, _, _ in BAD]
)
def test_constructed_bad_bodies_are_refused_by_battlehoned(kind: str, body: Any) -> None:
    with pytest.raises(syncplan.PlanError) as refused:
        syncplan.parse_plan(_raw(kind, body))
    assert not refused.value.waiting
    assert f"its {kind} change is not one battlehoned takes" in str(refused.value)


def test_the_limits_are_the_commands_limits() -> None:
    assert syncplan.MAX_NOTE_CHARS == notestore.MAX_NOTE_CHARS
    assert syncplan.MAX_LABEL_CHARS == practicestore.MAX_LABEL
    assert syncplan.MAX_GAP_SECONDS == _cmd_log.MAX_GAP_SECONDS
    assert tuple(profiles.RESERVED_LABEL_PREFIXES) == syncplan.RESERVED_SNAP_PREFIXES
    assert get_args(syncplan.Metric) == get_args(practicestore.Metric.__value__)
    # Every preset a profile may be saved of has a name a plan carries.
    assert all(re.fullmatch(r"[a-z][a-z0-9_-]{0,31}", name) for name in profiles.presets())


def test_the_generated_types_name_every_data_kind() -> None:
    text = PLANS_TS.read_text(encoding="utf-8")
    listed = re.search(r"GENERATED_PLAN_KINDS = \[(.*?)\] as const;", text, re.S)
    assert listed is not None
    # The data kinds first; M27-18's install kinds follow them.
    assert re.findall(r'"([^"]+)"', listed.group(1))[: len(syncplan.DATA_KINDS)] == list(
        syncplan.DATA_KINDS
    )
    for kind in syncplan.DATA_KINDS:
        assert re.search(rf"^  {kind}: \w", text, re.M), kind


def test_the_refused_text_is_the_same_list_in_sql_and_python() -> None:
    """The migration's character class is every character `syncplan` refuses
    (Unicode categories Cc, Cf, Zl, Zp; surrogates never reach Postgres)."""
    text = MIGRATION.read_text(encoding="utf-8")
    block = re.search(r"return s !~ '\[(.*?)\]';", text)
    assert block is not None
    listed: set[int] = set()
    for one, low, high in re.findall(
        r"(?:\\u([0-9a-f]{4})|\\U([0-9a-f]{8}))(?:-\\[uU]([0-9a-f]{4,8}))?", block.group(1)
    ):
        start = int(one or low, 16)
        listed.update(range(start, int(high, 16) + 1 if high else start + 1))
    refused = set()
    for code in range(1, 0x110000):
        if 0xD800 <= code <= 0xDFFF:
            continue
        try:
            syncplan._clean(chr(code))
        except ValueError:
            refused.add(code)
    assert listed == refused


def test_a_refusal_never_quotes_the_plans_keys() -> None:
    secret = "Evil" + "x" * 5000
    for kind, body in (
        ("looks_save", {**LOOK, "choices": {secret: 1}}),
        ("note", {**NOTE, secret: 1}),
        ("talents_save", {**TALENTS, "nodes": [{**NODE, secret: 1}]}),
        ("link", {"character": CHARACTER, "forget": {"site": "a", "kind": "b", secret: 1}}),
    ):
        with pytest.raises(syncplan.PlanError) as refused:
            syncplan.parse_plan(_raw(kind, body))
        assert "Evil" not in str(refused.value)
        assert "<key>" in str(refused.value)
        assert len(str(refused.value)) < 200
    with pytest.raises(syncplan.PlanError) as refused:
        syncplan.parse_plan(
            _raw(
                "proposal",
                {"character": CHARACTER, "changes": [{"op": "bind", "key": "A", "command": "x"}]},
            )
        )
    assert "changes.0.bind.command" in str(refused.value)


def test_the_longest_share_string_battlehoned_takes_fits_the_body_cap() -> None:
    plain = "a" * syncplan.MAX_SHARE_CHARS
    syncplan.parse_plan(_raw("share_save", {"text": plain}))
    quoted = '"' * ((syncplan.MAX_BODY_BYTES - len('{"text": ""}')) // 2)
    syncplan.parse_plan(_raw("share_save", {"text": quoted}))
    with pytest.raises(syncplan.PlanError):
        syncplan.parse_plan(_raw("share_save", {"text": quoted + '"'}))


# ─── the SQL ─────────────────────────────────────────────────────────────────


def test_the_kind_check_lists_exactly_the_plan_kinds() -> None:
    text = MIGRATION.read_text(encoding="utf-8")
    block = re.search(r"add constraint plans_kind_check check \(kind in \((.*?)\)\);", text, re.S)
    assert block is not None
    # This migration's list: the kinds before M27-18's install kinds.
    assert re.findall(r"'([^']*)'", block.group(1)) == list(syncplan.KINDS[:13])


def test_it_sorts_after_the_plans_migration() -> None:
    names = [m.name for m in MIGRATIONS]
    plans = next(n for n in names if n.endswith("_plans.sql"))
    assert names.index(MIGRATION.name) > names.index(plans)


@pytest.fixture(scope="module")
def player(pg: Postgres) -> str:
    pg.run(f"insert into auth.users (id) values ('{PLAYER}');")
    _login(pg, PLAYER)  # a device login makes the players row
    return PLAYER


def _insert(kind: str, body: Any) -> str:
    return (
        f"insert into public.plans (kind, body) values ({_q(kind)}, {_q(json.dumps(body))}::jsonb)"
        " returning id;"
    )


@pytest.mark.parametrize(("kind", "body"), GOOD, ids=[f"{k}-{i}" for i, (k, _) in enumerate(GOOD)])
def test_constructed_good_bodies_are_queued(
    pg: Postgres, player: str, kind: str, body: Any
) -> None:
    plan = pg.value(_insert(kind, body), role="authenticated", uid=player)
    stored = pg.value(f"select body from public.plans where id = '{plan}';")
    # What the device reads back is still a body battlehoned takes.
    assert syncplan.parse_plan(_raw(kind, json.loads(stored))).kind == kind
    pg.run(f"delete from public.plans where id = '{plan}';")


@pytest.mark.parametrize(
    ("kind", "body"), [(k, b) for _, k, b in BAD], ids=[f"constructed-{n}" for n, _, _ in BAD]
)
def test_constructed_bad_bodies_are_refused_by_the_database(
    pg: Postgres, player: str, kind: str, body: Any
) -> None:
    error = pg.fails(_insert(kind, body), role="authenticated", uid=player)
    assert "violates check constraint" in error


def test_the_share_cap_is_the_databases(pg: Postgres, player: str) -> None:
    """At the cap, both take it; one byte over, both refuse it."""
    quoted = '"' * ((syncplan.MAX_BODY_BYTES - len('{"text": ""}')) // 2)
    plan = pg.value(_insert("share_save", {"text": quoted}), role="authenticated", uid=player)
    pg.run(f"delete from public.plans where id = '{plan}';")
    error = pg.fails(
        _insert("share_save", {"text": quoted + '"'}), role="authenticated", uid=player
    )
    assert "violates check constraint" in error


def test_an_unknown_kind_is_still_refused(pg: Postgres, player: str) -> None:
    for kind in ("cvar_set", "file", "undo"):
        error = pg.fails(_insert(kind, {}), role="authenticated", uid=player)
        assert "violates check constraint" in error


def test_the_first_three_kinds_still_take_their_bodies(pg: Postgres, player: str) -> None:
    for kind, body in (
        ("profile", {"profile": "keys"}),
        ("addons", {"character": CHARACTER, "addon": "Questie", "state": "enabled"}),
        ("proposal", {"character": CHARACTER, "changes": [{"op": "unbind", "key": "ALT-I"}]}),
    ):
        plan = pg.value(_insert(kind, body), role="authenticated", uid=player)
        pg.run(f"delete from public.plans where id = '{plan}';")
    assert "violates check constraint" in pg.fails(
        _insert("profile", {"profile": "-rf"}), role="authenticated", uid=player
    )
