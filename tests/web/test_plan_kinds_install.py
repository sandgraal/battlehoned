"""Plan kinds that change the install (M27-18).

`web/supabase/migrations/*_plan_kinds_install.sql` widens the plan queue's
kind check, replaces `_valid_plan`, and refuses an addon plan naming a folder
the player's own synced `addons list` report does not list;
`battlehoned.syncplan` holds the same shapes on the player's machine. Every
body here is checked both ways: each good body is taken by the database and
by `syncplan.parse_plan`, and each malformed one, a path outside the game
folder among them, is refused by both. The database tests run every
migration in a Postgres container with `test_sync_migration.py`'s harness
(skipped as it is, without Docker or the pinned image); the Python ones and
the SQL text checks run everywhere.

Every body, player and name here is constructed; the `addons list` report is
the report fixture's, under a constructed character.
"""

from __future__ import annotations

import json
import re
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from test_sync_migration import MIGRATIONS, Postgres, _ingest_reports, _login, _q, reports_packet
from test_sync_migration import pg as pg  # the module-scoped container

from battlehoned import snapshot, syncplan
from battlehoned.syncpacket import CharacterRef, ReportItem

ROOT = Path(__file__).resolve().parents[2]
MIGRATION = next(m for m in MIGRATIONS if m.name.endswith("_plan_kinds_install.sql"))
DATA_MIGRATION = next(m for m in MIGRATIONS if m.name.endswith("_plan_kinds_data.sql"))
PLANS_TS = ROOT / "web" / "src" / "generated" / "plans.ts"
ADDONS_LIST = ROOT / "web" / "fixtures" / "reports" / "addons-list.json"
CHARACTER = "1/Constructeda"
PLAYER = "00000000-0000-4000-8000-0000000027b1"
OTHER = "00000000-0000-4000-8000-0000000027b2"
SNAP = "20261201T120000.123456Z-0123abcd"
BASE = "20261130T080000.000001Z-89abcdef"
# An addon folder the fixture report lists, and one it does not.
KNOWN = "Auctionator"
UNKNOWN = "Constructednotinstalled"

MERGE = {
    "character": CHARACTER,
    "file": "GodMacro.lua",
    "source_character": None,
    "source_snapshot": SNAP,
    "base": None,
    "keys": [],
    "replace": False,
    "take": "theirs",
}
RESTORE = {"snapshot": SNAP, "paths": None}
ORPHANS = {"character": None, "addon": None}

GOOD: list[tuple[str, Any]] = [
    ("addons_pin", {"addon": KNOWN, "pinned": True}),
    ("addons_pin", {"addon": KNOWN.lower(), "pinned": False}),
    ("addons_update", {"addons": [KNOWN, "Questie"], "all": False}),
    ("addons_update", {"addons": [], "all": True}),
    ("addons_install", {"addon": KNOWN, "tag": None, "asset": None}),
    ("addons_install", {"addon": KNOWN, "tag": "bundle/v12.16.0+v1.1.7", "asset": "A-1.zip"}),
    ("sv_remove_orphans", ORPHANS),
    ("sv_remove_orphans", {"character": CHARACTER, "addon": "Purist"}),
    ("cvar_set", {"name": "checkAddonVersion", "value": "0"}),
    ("cvar_set", {"name": "checkAddonVersion", "value": "1"}),
    ("snap_restore", RESTORE),
    ("snap_restore", {"snapshot": SNAP, "paths": ["WTF/Config.wtf", "Interface/AddOns/A/a b.lua"]}),
    ("undo", {"expect": None}),
    ("undo", {"expect": "00000012-0a1b2c3d"}),
    ("addon_lab", {"action": "install"}),
    ("addon_lab", {"action": "remove"}),
    ("sv_merge", MERGE),
    ("sv_merge", {**MERGE, "base": BASE, "take": None}),
    (
        "sv_merge",
        {
            **MERGE,
            "source_snapshot": None,
            "keys": ['GodMacroCharDB["a b"]=GodMacroCharDB.c'],
            "replace": True,
        },
    ),
    ("sv_merge", {**MERGE, "source_snapshot": None, "source_character": "1/Constructedb"}),
    ("sv_merge", {**MERGE, "keys": ["x" * syncplan.MAX_SV_KEY_CHARS] * syncplan.MAX_SV_KEYS}),
]

# Malformed bodies of every new kind, constructed: each is refused by both.
BAD: list[tuple[str, str, Any]] = [
    ("pin-path", "addons_pin", {"addon": "../WTF", "pinned": True}),
    ("pin-dotdot", "addons_pin", {"addon": "..", "pinned": True}),
    ("pin-backslash", "addons_pin", {"addon": "a\\b", "pinned": True}),
    ("pin-text-bool", "addons_pin", {"addon": KNOWN, "pinned": "yes"}),
    ("pin-bidi", "addons_pin", {"addon": "A" + chr(0x202E) + "B", "pinned": True}),
    ("update-neither", "addons_update", {"addons": [], "all": False}),
    ("update-both", "addons_update", {"addons": [KNOWN], "all": True}),
    ("update-twice", "addons_update", {"addons": [KNOWN, KNOWN.upper()], "all": False}),
    ("update-path", "addons_update", {"addons": ["a/b"], "all": False}),
    ("update-many", "addons_update", {"addons": [f"A{i}" for i in range(201)], "all": False}),
    ("update-object", "addons_update", {"addons": {"a": 1}, "all": False}),
    (
        "install-repo",
        "addons_install",
        {"addon": KNOWN, "tag": None, "asset": None, "repo": "evil/evil"},
    ),
    (
        "install-file",
        "addons_install",
        {"addon": KNOWN, "tag": None, "asset": None, "file": "/tmp/x.zip"},
    ),
    ("install-asset-path", "addons_install", {"addon": KNOWN, "tag": None, "asset": "../a.zip"}),
    ("install-tag-newline", "addons_install", {"addon": KNOWN, "tag": "a\nb", "asset": None}),
    ("orphans-addon-path", "sv_remove_orphans", {**ORPHANS, "addon": "../x"}),
    ("orphans-addon-colon", "sv_remove_orphans", {**ORPHANS, "addon": "C:x"}),
    ("orphans-character", "sv_remove_orphans", {**ORPHANS, "character": "Constructeda"}),
    ("cvar-other", "cvar_set", {"name": "scriptErrors", "value": "1"}),
    ("cvar-case", "cvar_set", {"name": "CHECKADDONVERSION", "value": "1"}),
    ("cvar-value", "cvar_set", {"name": "checkAddonVersion", "value": "2"}),
    ("cvar-number", "cvar_set", {"name": "checkAddonVersion", "value": 1}),
    ("restore-latest", "snap_restore", {**RESTORE, "snapshot": "latest"}),
    ("restore-prefix", "snap_restore", {**RESTORE, "snapshot": SNAP[:12]}),
    ("restore-up", "snap_restore", {**RESTORE, "paths": ["../../etc/passwd"]}),
    ("restore-inner-up", "snap_restore", {**RESTORE, "paths": ["WTF/../../x"]}),
    ("restore-absolute", "snap_restore", {**RESTORE, "paths": ["/etc/passwd"]}),
    ("restore-drive", "snap_restore", {**RESTORE, "paths": ["C:/Windows/win.ini"]}),
    ("restore-unc", "snap_restore", {**RESTORE, "paths": ["\\\\host\\share\\x"]}),
    ("restore-backslash", "snap_restore", {**RESTORE, "paths": ["WTF\\Config.wtf"]}),
    ("restore-stream", "snap_restore", {**RESTORE, "paths": ["WTF/Config.wtf:x"]}),
    ("restore-dot", "snap_restore", {**RESTORE, "paths": ["./WTF/Config.wtf"]}),
    ("restore-empty-part", "snap_restore", {**RESTORE, "paths": ["WTF//Config.wtf"]}),
    ("restore-trailing", "snap_restore", {**RESTORE, "paths": ["WTF/"]}),
    ("restore-no-paths", "snap_restore", {**RESTORE, "paths": []}),
    ("restore-twice", "snap_restore", {**RESTORE, "paths": ["WTF/Config.wtf"] * 2}),
    ("restore-long", "snap_restore", {**RESTORE, "paths": ["a" * 513]}),
    ("restore-many", "snap_restore", {**RESTORE, "paths": [f"a{i}" for i in range(257)]}),
    ("restore-escape", "snap_restore", {**RESTORE, "paths": ["WTF/\x1b[2J"]}),
    (
        "restore-into-root",
        "snap_restore",
        {**RESTORE, "into_root": "/Applications/World of Warcraft"},
    ),
    ("undo-word", "undo", {"expect": "latest"}),
    ("undo-missing", "undo", {}),
    ("lab-other", "addon_lab", {"action": "update"}),
    ("lab-name", "addon_lab", {"action": "install", "name": "Questie"}),
    ("merge-file-path", "sv_merge", {**MERGE, "file": "../../../x.lua"}),
    ("merge-file-absolute", "sv_merge", {**MERGE, "file": "/tmp/x.lua"}),
    ("merge-file-drive", "sv_merge", {**MERGE, "file": "C:x.lua"}),
    ("merge-file-not-lua", "sv_merge", {**MERGE, "file": "Config.wtf"}),
    ("merge-two-sources", "sv_merge", {**MERGE, "source_character": "1/Constructedb"}),
    (
        "merge-base-alone",
        "sv_merge",
        {**MERGE, "source_snapshot": None, "keys": ["a=b"], "base": BASE},
    ),
    ("merge-replace-no-keys", "sv_merge", {**MERGE, "replace": True}),
    ("merge-replace-base", "sv_merge", {**MERGE, "keys": ["a"], "replace": True, "base": BASE}),
    ("merge-nothing", "sv_merge", {**MERGE, "source_snapshot": None}),
    ("merge-take", "sv_merge", {**MERGE, "take": "both"}),
    ("merge-force", "sv_merge", {**MERGE, "force_loader_check": True}),
    ("merge-keys-many", "sv_merge", {**MERGE, "keys": ["a"] * (syncplan.MAX_SV_KEYS + 1)}),
    ("merge-key-long", "sv_merge", {**MERGE, "keys": ["a" * (syncplan.MAX_SV_KEY_CHARS + 1)]}),
    ("merge-key-empty", "sv_merge", {**MERGE, "keys": [""]}),
    ("merge-key-newline", "sv_merge", {**MERGE, "keys": ["a\nb"]}),
    ("merge-key-number", "sv_merge", {**MERGE, "keys": [1]}),
    ("merge-snapshot-word", "sv_merge", {**MERGE, "source_snapshot": "latest"}),
    ("merge-character-path", "sv_merge", {**MERGE, "character": "1/../x"}),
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


def test_every_install_kind_has_a_good_and_a_bad_body() -> None:
    assert {kind for kind, _ in GOOD} == set(syncplan.INSTALL_KINDS)
    assert {kind for _, kind, _ in BAD} == set(syncplan.INSTALL_KINDS)
    assert (
        *syncplan.KINDS[:3],
        *syncplan.DATA_KINDS,
        *syncplan.INSTALL_KINDS,
        *syncplan.CREW_KINDS,
    ) == syncplan.KINDS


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
    for raw in ("passwd", "Windows", "evil", "\x1b", chr(0x202E)):
        assert raw not in str(refused.value)


def test_a_snapshot_id_is_the_stores_full_id() -> None:
    assert snapshot._ID_RE.match(SNAP) and snapshot._ID_RE.match(BASE)


def test_the_generated_types_name_every_install_kind() -> None:
    text = PLANS_TS.read_text(encoding="utf-8")
    listed = re.search(r"GENERATED_PLAN_KINDS = \[(.*?)\] as const;", text, re.S)
    install = re.search(r"INSTALL_PLAN_KINDS = \[(.*?)\] as const;", text, re.S)
    assert listed is not None and install is not None
    assert re.findall(r'"([^"]+)"', listed.group(1)) == list(syncplan.KINDS[3:])
    assert re.findall(r'"([^"]+)"', install.group(1)) == list(syncplan.INSTALL_KINDS)
    for kind in syncplan.INSTALL_KINDS:
        assert re.search(rf"^  {kind}: \w", text, re.M), kind


# ─── the SQL text ────────────────────────────────────────────────────────────


def test_the_kind_check_lists_exactly_the_plan_kinds() -> None:
    text = MIGRATION.read_text(encoding="utf-8")
    block = re.search(r"add constraint plans_kind_check check \(kind in \((.*?)\)\);", text, re.S)
    assert block is not None
    # The crew migration (M27-27) widens it again.
    assert re.findall(r"'([^']*)'", block.group(1)) == list(
        syncplan.KINDS[: -len(syncplan.CREW_KINDS)]
    )


def test_valid_plan_routes_exactly_the_install_kinds() -> None:
    text = MIGRATION.read_text(encoding="utf-8")
    block = re.search(
        r"elsif kind in \((.*?)\) then\s+return public\._valid_plan_install", text, re.S
    )
    assert block is not None
    assert re.findall(r"'([^']*)'", block.group(1)) == list(syncplan.INSTALL_KINDS)


def test_it_sorts_after_the_data_kinds_migration() -> None:
    names = [m.name for m in MIGRATIONS]
    assert names.index(MIGRATION.name) > names.index(DATA_MIGRATION.name)
    assert MIGRATION.name == "20261215130000_plan_kinds_install.sql"


# ─── the database ────────────────────────────────────────────────────────────


def _addons_report(name: str) -> ReportItem:
    item = json.loads(ADDONS_LIST.read_text(encoding="utf-8"))
    item["character"] = CharacterRef(name=name, realm="Constructed Realm", region="us").model_dump()
    return ReportItem.model_validate(item)


@pytest.fixture(scope="module")
def player(pg: Postgres) -> str:
    pg.run(f"insert into auth.users (id) values ('{PLAYER}'), ('{OTHER}');")
    token = _login(pg, PLAYER)
    assert _ingest_reports(pg, token, reports_packet(_addons_report("Constructeda"))) == {
        "reports": 1
    }
    _login(pg, OTHER)
    return PLAYER


def _insert(kind: str, body: Any) -> str:
    return (
        f"insert into public.plans (kind, body) values ({_q(kind)}, {_q(json.dumps(body))}::jsonb)"
        " returning id;"
    )


def test_the_fixture_report_lists_the_known_addon_only() -> None:
    names = [a["name"] for a in json.loads(ADDONS_LIST.read_text("utf-8"))["body"]["addons"]]
    assert KNOWN in names and "Questie" in names and UNKNOWN not in names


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


@pytest.mark.parametrize(
    ("kind", "body"),
    [
        ("addons_pin", {"addon": UNKNOWN, "pinned": True}),
        ("addons_install", {"addon": UNKNOWN, "tag": None, "asset": None}),
        ("addons_update", {"addons": [KNOWN, UNKNOWN], "all": False}),
    ],
    ids=["pin", "install", "update"],
)
def test_constructed_unknown_addon_is_refused_by_the_database(
    pg: Postgres, player: str, kind: str, body: Any
) -> None:
    error = pg.fails(_insert(kind, body), role="authenticated", uid=player)
    assert "unknown addon" in error
    assert UNKNOWN not in error  # the plan's text is never quoted back


def test_another_players_report_does_not_make_an_addon_known(pg: Postgres, player: str) -> None:
    """OTHER synced no report; the addon PLAYER's report lists is unknown to them."""
    error = pg.fails(
        _insert("addons_pin", {"addon": KNOWN, "pinned": True}), role="authenticated", uid=OTHER
    )
    assert "unknown addon" in error
    # Kinds that name no addon need no report.
    plan = pg.value(
        _insert("cvar_set", {"name": "checkAddonVersion", "value": "0"}),
        role="authenticated",
        uid=OTHER,
    )
    pg.run(f"delete from public.plans where id = '{plan}';")


def test_the_new_helpers_are_not_granted_to_anon(pg: Postgres) -> None:
    for fn in (
        "public._valid_plan_install(text, jsonb)",
        "public._plan_game_path(jsonb)",
        "public._plans_known_addon()",
    ):
        granted = pg.value(f"select has_function_privilege('anon', '{fn}', 'execute');")
        assert granted == "f", fn


# Names whose case folding differs between Python and Postgres (constructed):
# only A to Z are folded on both sides, so each pair is distinct to both, and
# an ASCII pair is the same name to both.
FOLD_PAIRS: list[tuple[str, list[str], bool]] = [
    ("dotted-capital-i", [chr(0x130), "i" + chr(0x307)], True),
    ("dotted-capital-i-and-i", [chr(0x130), "i"], True),
    ("sharp-s", [chr(0xDF), "SS"], True),
    ("kelvin-sign", [chr(0x212A), "k"], True),
    ("ascii", ["Questie", "QUESTIE"], False),
]


@pytest.mark.parametrize(
    ("names", "distinct"), [(n, d) for _, n, d in FOLD_PAIRS], ids=[i for i, _, _ in FOLD_PAIRS]
)
def test_constructed_case_pairs_are_judged_alike_by_battlehoned(
    names: list[str], distinct: bool
) -> None:
    body = {"addons": names, "all": False}
    if distinct:
        assert syncplan.parse_plan(_raw("addons_update", body)).kind == "addons_update"
    else:
        with pytest.raises(syncplan.PlanError):
            syncplan.parse_plan(_raw("addons_update", body))


@pytest.mark.parametrize(
    ("names", "distinct"), [(n, d) for _, n, d in FOLD_PAIRS], ids=[i for i, _, _ in FOLD_PAIRS]
)
def test_constructed_case_pairs_are_judged_alike_by_the_database(
    pg: Postgres, player: str, names: list[str], distinct: bool
) -> None:
    body = json.dumps({"addons": names, "all": False})
    taken = pg.value(
        f"select public._valid_plan('addons_update', {_q(body)}::jsonb);",
        role="authenticated",
        uid=player,
    )
    assert taken == ("t" if distinct else "f")
