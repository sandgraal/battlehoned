"""Read requests on the site (M27-23): `web/supabase/migrations/*_requests.sql`.

The requests table, its argument check (`_valid_request`), and the device's
two calls (`requests_pending`, `request_answer`). Every argument body is
checked both ways: each good one of `lab/core/tests/test_syncrequest.py` is
taken by the database and by `battlehoned.syncrequest`, and each hostile one
there is refused by both. The database tests run every migration in a
Postgres container with `test_sync_migration.py`'s harness (skipped as it
is, without Docker or the pinned image); the SQL text checks run everywhere.

Every request, player and result here is constructed.
"""

from __future__ import annotations

import importlib.util
import json
import re
import unicodedata
import uuid
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest
from test_sync_migration import MIGRATIONS, TABLES, Postgres, _login, _q
from test_sync_migration import pg as pg  # the module-scoped container

from battlehoned import syncrequest

ROOT = Path(__file__).resolve().parents[2]
MIGRATION = next(m for m in MIGRATIONS if m.name.endswith("_requests.sql"))
REQUESTS_TS = ROOT / "web" / "src" / "generated" / "requests.ts"
PLAYER = "00000000-0000-4000-8000-0000000027c1"
OTHER = "00000000-0000-4000-8000-0000000027c2"
SNAP = "20261201T120000.123456Z-0123abcd"


def _cases() -> ModuleType:
    """The constructed good and bad requests the Python tests use."""
    path = ROOT / "lab" / "core" / "tests" / "test_syncrequest.py"
    spec = importlib.util.spec_from_file_location("m27_23_request_cases", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


CASES = _cases()
GOOD: list[tuple[str, dict[str, Any]]] = CASES.GOOD
BAD: list[tuple[str, str, Any]] = CASES.BAD


# ─── the SQL text ────────────────────────────────────────────────────────────


def test_the_command_check_lists_exactly_the_allowlist() -> None:
    text = MIGRATION.read_text(encoding="utf-8")
    block = re.search(r"requests_command_check check \(command in \((.*?)\)\)", text, re.S)
    assert block is not None
    assert re.findall(r"'([^']*)'", block.group(1)) == list(syncrequest.COMMANDS)
    for command in syncrequest.COMMANDS:
        assert f"'{command}'" in text.split("create function public._valid_request")[1]


def test_the_reasons_are_the_clients() -> None:
    text = MIGRATION.read_text(encoding="utf-8")
    for block in re.findall(r"reason (?:is null or reason )?(?:not )?in \((.*?)\)", text, re.S):
        assert re.findall(r"'([^']*)'", block) == list(syncrequest.REASONS)


def test_the_caps_are_the_clients() -> None:
    text = MIGRATION.read_text(encoding="utf-8")
    assert f">= {syncrequest.MAX_PENDING} then" in text
    assert f">= {syncrequest.MAX_PER_HOUR} then" in text
    assert f"octet_length(args::text) <= {syncrequest.MAX_ARGS_BYTES}" in text
    assert f"octet_length(result::text) <= {syncrequest.MAX_RESULT_BYTES}" in text
    assert str(syncrequest.MAX_SHARE_CHARS) in text


def test_it_sorts_after_the_install_plans() -> None:
    names = [m.name for m in MIGRATIONS]
    assert MIGRATION.name == "20261215140000_requests.sql"
    assert names.index(MIGRATION.name) > names.index("20261215130000_plan_kinds_install.sql")


def test_the_generated_types_name_every_command() -> None:
    text = REQUESTS_TS.read_text(encoding="utf-8")
    listed = re.search(r"REQUEST_COMMANDS = \[(.*?)\] as const;", text, re.S)
    reasons = re.search(r"REQUEST_REASONS = \[(.*?)\] as const;", text, re.S)
    assert listed is not None and reasons is not None
    assert re.findall(r'"([^"]+)"', listed.group(1)) == list(syncrequest.COMMANDS)
    assert re.findall(r'"([^"]+)"', reasons.group(1)) == list(syncrequest.REASONS)


# ─── the database ────────────────────────────────────────────────────────────


@pytest.fixture(scope="module")
def tokens(pg: Postgres) -> dict[str, str]:
    pg.run(f"insert into auth.users (id) values ('{PLAYER}'), ('{OTHER}');")
    return {PLAYER: _login(pg, PLAYER), OTHER: _login(pg, OTHER)}


@pytest.fixture(autouse=True)
def empty(request: pytest.FixtureRequest) -> None:
    if "pg" in request.fixturenames:
        db: Postgres = request.getfixturevalue("pg")
        db.run("delete from public.requests;")


def _insert(command: str, args: Any) -> str:
    return (
        f"insert into public.requests (command, args) values "
        f"({_q(command)}, {_q(json.dumps(args))}::jsonb) returning id;"
    )


def _queue(pg: Postgres, player: str, command: str = "snap show", args: Any = None) -> str:
    body = {"id": SNAP} if args is None else args
    return pg.value(_insert(command, body), role="authenticated", uid=player)


def _pending(pg: Postgres, token: str) -> dict[str, Any]:
    out = pg.value(f"select public.requests_pending({_q(token)});", role="anon")
    return json.loads(out)  # type: ignore[no-any-return]


def _answer(
    pg: Postgres,
    token: str,
    request_id: str,
    outcome: str,
    result: Any = None,
    reason: str | None = None,
    *,
    ok: bool = True,
) -> str:
    res = "null" if result is None else f"{_q(json.dumps(result))}::jsonb"
    why = "null" if reason is None else _q(reason)
    sql = f"select public.request_answer({_q(token)}, '{request_id}', {_q(outcome)}, {res}, {why});"
    if ok:
        return pg.value(sql, role="anon")
    return pg.fails(sql, role="anon")


def test_the_table_has_row_level_security(pg: Postgres) -> None:
    assert pg.value("select relrowsecurity from pg_class where oid = 'public.requests'::regclass;")
    assert "requests" not in TABLES  # its own checks are here


@pytest.mark.parametrize(
    ("command", "args"), GOOD, ids=[f"{c}-{i}" for i, (c, _) in enumerate(GOOD)]
)
def test_constructed_good_requests_are_queued(
    pg: Postgres, tokens: dict[str, str], command: str, args: dict[str, Any]
) -> None:
    request_id = _queue(pg, PLAYER, command, args)
    (row,) = _pending(pg, tokens[PLAYER])["requests"]
    assert row["id"] == request_id
    # What the device reads back is a request battlehoned takes.
    assert syncrequest.parse_request(row).command == command


@pytest.mark.parametrize(
    ("command", "args"), [(c, a) for _, c, a in BAD], ids=[f"constructed-{n}" for n, _, _ in BAD]
)
def test_constructed_bad_requests_are_refused_by_the_database(
    pg: Postgres, tokens: dict[str, str], command: str, args: Any
) -> None:
    error = pg.fails(_insert(command, args), role="authenticated", uid=PLAYER)
    # Postgres refuses a U+0000 in any jsonb before a check sees it.
    assert "violates check constraint" in error or "unsupported Unicode escape" in error


@pytest.mark.parametrize("command", ["log tail", "snap restore", "sv merge", "crew list"])
def test_a_command_off_the_list_is_refused(
    pg: Postgres, tokens: dict[str, str], command: str
) -> None:
    error = pg.fails(_insert(command, {}), role="authenticated", uid=PLAYER)
    assert "violates check constraint" in error


def test_a_player_sets_only_the_command_and_the_arguments(
    pg: Postgres, tokens: dict[str, str]
) -> None:
    for column, value in (
        ("player_id", f"'{OTHER}'"),
        ("status", "'answered'"),
        ("result", "'{}'::jsonb"),
        ("expires_at", "now() + interval '30 days'"),
    ):
        sql = (
            f"insert into public.requests (command, args, {column}) values "
            f"('snap show', '{{\"id\": \"latest\"}}'::jsonb, {value});"
        )
        assert "permission denied" in pg.fails(sql, role="authenticated", uid=PLAYER)
    request_id = _queue(pg, PLAYER)
    error = pg.fails(
        f"update public.requests set status = 'answered' where id = '{request_id}';",
        role="authenticated",
        uid=PLAYER,
    )
    assert "permission denied" in error


def test_at_most_five_wait_and_thirty_an_hour(pg: Postgres, tokens: dict[str, str]) -> None:
    for _ in range(syncrequest.MAX_PENDING):
        _queue(pg, PLAYER)
    error = pg.fails(_insert("snap show", {"id": SNAP}), role="authenticated", uid=PLAYER)
    assert "too many pending requests" in error
    # Another player's queue is their own.
    _queue(pg, OTHER)
    # Answered ones still count toward the hour.
    for row in _pending(pg, tokens[PLAYER])["requests"]:
        _answer(pg, tokens[PLAYER], row["id"], "refused", reason="invalid")
    # Constructed: 25 more answered in the last hour, written past the trigger.
    pg.run(
        "set local session_replication_role = replica;"
        " insert into public.requests (player_id, command, args, status, answered_at, reason)"
        f" select '{PLAYER}', 'snap show', '{{\"id\": \"latest\"}}'::jsonb, 'refused', now(),"
        " 'invalid' from generate_series(1, 25);"
    )
    error = pg.fails(_insert("snap show", {"id": SNAP}), role="authenticated", uid=PLAYER)
    assert "too many requests this hour" in error


def test_a_player_reads_only_their_own_requests(pg: Postgres, tokens: dict[str, str]) -> None:
    mine = _queue(pg, PLAYER)
    _queue(pg, OTHER)
    seen = pg.value("select id from public.requests;", role="authenticated", uid=PLAYER)
    assert seen == mine
    assert "permission denied" in pg.fails("select * from public.requests;", role="anon")


def test_a_device_answers_only_its_own_players_requests(
    pg: Postgres, tokens: dict[str, str]
) -> None:
    mine = _queue(pg, PLAYER)
    theirs = _queue(pg, OTHER)
    assert [r["id"] for r in _pending(pg, tokens[PLAYER])["requests"]] == [mine]
    # PLAYER's device cannot answer OTHER's request, nor write into it.
    error = _answer(pg, tokens[PLAYER], theirs, "answered", {"x": 1}, ok=False)
    assert "no such request" in error
    assert pg.value(f"select status from public.requests where id = '{theirs}';") == "pending"
    assert _answer(pg, tokens[PLAYER], mine, "answered", {"x": 1}) == "answered"
    assert (
        pg.value(
            "select result::text from public.requests where id = $$" + mine + "$$;",
            role="authenticated",
            uid=PLAYER,
        )
        == '{"x": 1}'
    )
    # OTHER sees none of PLAYER's result.
    assert (
        pg.value(
            f"select count(*) from public.requests where id = '{mine}';",
            role="authenticated",
            uid=OTHER,
        )
        == "0"
    )


def test_an_answer_is_given_once(pg: Postgres, tokens: dict[str, str]) -> None:
    request_id = _queue(pg, PLAYER)
    assert _answer(pg, tokens[PLAYER], request_id, "refused", reason="not_opted_in") == "refused"
    error = _answer(pg, tokens[PLAYER], request_id, "answered", {"x": 1}, ok=False)
    assert "not pending" in error
    assert _pending(pg, tokens[PLAYER])["requests"] == []


@pytest.mark.parametrize(
    ("outcome", "result", "reason"),
    [
        ("answered", None, None),
        ("answered", ["x"], None),
        ("answered", {"x": 1}, "invalid"),
        ("answered", {"x": "y" * (syncrequest.MAX_RESULT_BYTES + 1)}, None),
        ("refused", None, None),
        ("refused", {"x": 1}, "invalid"),
        ("refused", None, "because"),
        ("applied", None, None),
    ],
    ids=[
        "no-result",
        "not-an-object",
        "result-and-reason",
        "over-the-cap",
        "no-reason",
        "reason-and-result",
        "unknown-reason",
        "unknown-outcome",
    ],
)
def test_constructed_bad_answers_are_refused(
    pg: Postgres,
    tokens: dict[str, str],
    outcome: str,
    result: Any,
    reason: str | None,
) -> None:
    request_id = _queue(pg, PLAYER)
    _answer(pg, tokens[PLAYER], request_id, outcome, result, reason, ok=False)
    assert pg.value(f"select status from public.requests where id = '{request_id}';") == "pending"


def test_a_revoked_or_wrong_token_gets_nothing(pg: Postgres, tokens: dict[str, str]) -> None:
    request_id = _queue(pg, PLAYER)
    wrong = "wld_" + "0" * 64
    assert "invalid device token" in pg.fails(
        f"select public.requests_pending({_q(wrong)});", role="anon"
    )
    assert "invalid device token" in _answer(pg, wrong, request_id, "answered", {"x": 1}, ok=False)


def test_an_expired_request_is_never_returned_nor_answered(
    pg: Postgres, tokens: dict[str, str]
) -> None:
    request_id = _queue(pg, PLAYER)
    pg.run(
        "update public.requests set created_at = now() - interval '25 hours', "
        f"expires_at = now() - interval '1 hour' where id = '{request_id}';"
    )
    assert _answer(pg, tokens[PLAYER], request_id, "answered", {"x": 1}) == "expired"
    assert pg.value(f"select status from public.requests where id = '{request_id}';") == "expired"
    other = _queue(pg, PLAYER)
    pg.run(
        "update public.requests set created_at = now() - interval '25 hours', "
        f"expires_at = now() - interval '1 hour' where id = '{other}';"
    )
    assert _pending(pg, tokens[PLAYER])["requests"] == []
    assert pg.value(f"select status from public.requests where id = '{other}';") == "expired"


def test_a_page_stays_under_what_the_device_reads(pg: Postgres, tokens: dict[str, str]) -> None:
    big = "A" * syncrequest.MAX_SHARE_CHARS
    for _ in range(2):
        _queue(pg, PLAYER, "share show", {"text": big})
    page = _pending(pg, tokens[PLAYER])
    assert len(page["requests"]) == 1 and page["more"] is True
    assert len(json.dumps(page).encode()) < 256 * 1024


def test_deleting_the_player_removes_their_requests(pg: Postgres, tokens: dict[str, str]) -> None:
    gone = str(uuid.uuid4())
    pg.run(f"insert into auth.users (id) values ('{gone}');")
    _login(pg, gone)
    _queue(pg, gone)
    pg.run(f"delete from auth.users where id = '{gone}';")
    assert pg.value(f"select count(*) from public.requests where player_id = '{gone}';") == "0"


def test_the_helpers_are_not_granted_to_anon(pg: Postgres) -> None:
    for fn in (
        "public._valid_request(text, jsonb)",
        "public._request_flavor(jsonb)",
        "public._request_character(jsonb)",
        "public._request_share(jsonb)",
        "public._request_snapshot(jsonb)",
        "public._request_words(jsonb, integer, integer)",
        "public._requests_before_insert()",
    ):
        granted = pg.value(f"select has_function_privilege('anon', '{fn}', 'execute');")
        assert granted == "f", fn


# Every blank Python's str.strip takes out that a request's text may hold
# (the control, line and paragraph separators are refused before it): the
# space separators, by code point (constructed).
_BLANKS = [c for c in range(0x110000) if chr(c).isspace() and unicodedata.category(chr(c)) == "Zs"]


def test_the_blank_list_is_pythons() -> None:
    assert [0x20, 0xA0, 0x1680, *range(0x2000, 0x200B), 0x202F, 0x205F, 0x3000] == _BLANKS
    # Every other character str.isspace takes is refused by the text check.
    others = [c for c in range(0x110000) if chr(c).isspace() and c not in _BLANKS]
    assert all(unicodedata.category(chr(c)) in ("Cc", "Zl", "Zp") for c in others)


@pytest.mark.parametrize("blank", _BLANKS, ids=[f"U+{c:04X}" for c in _BLANKS])
def test_constructed_blank_text_is_refused_both_ways(
    pg: Postgres, tokens: dict[str, str], blank: int
) -> None:
    args = {"flavor": None, "text": chr(blank) * 3, "kind": None, "limit": 5}
    with pytest.raises(syncrequest.RequestError):
        syncrequest.parse_request(_raw("lookup", args))
    error = pg.fails(_insert("lookup", args), role="authenticated", uid=PLAYER)
    assert "violates check constraint" in error
    # One letter among the blanks is text, both ways.
    worded = {**args, "text": chr(blank) + "x" + chr(blank)}
    assert syncrequest.parse_request(_raw("lookup", worded)).command == "lookup"
    _queue(pg, PLAYER, "lookup", worded)


def _raw(command: str, args: Any) -> dict[str, Any]:
    raw: dict[str, Any] = CASES.raw(command, args)
    return raw


# ─── the lab-addon's old and new names (M30-14) ──────────────────────────────

NAMES_MIGRATION = next(m for m in MIGRATIONS if m.name.endswith("_requests_new_names.sql"))
# Spelled out, not taken from the package: a name dropped there fails here.
CREW_NAMES = (
    "WowLabCrewDB",
    "WowLabDeskDB",
    "BattlehonedCrewDB",
    "BattlehonedDeskDB",
    "SpyDB",
    "SpyPerCharDB",
)


def _rule(text: str) -> str:
    start = text.index("function public._valid_request(")
    return text[start : text.index("\n$$;", start)]


def test_the_database_refuses_every_name_the_client_does() -> None:
    assert set(syncrequest.CREW_VARIABLES) == set(CREW_NAMES)
    assert f"!~* '({'|'.join(CREW_NAMES)})'" in _rule(NAMES_MIGRATION.read_text(encoding="utf-8"))


def test_no_later_migration_replaces_the_rule_without_the_names() -> None:
    """The last definition of the rule is the one the database runs."""
    texts = [m.read_text(encoding="utf-8") for m in MIGRATIONS]
    last = [_rule(t) for t in texts if "function public._valid_request(" in t][-1]
    assert all(name in last for name in CREW_NAMES)


def test_the_new_rule_is_the_applied_one_with_two_names_more() -> None:
    """Nothing else changes: the refusal only grows."""
    before = _rule(MIGRATION.read_text(encoding="utf-8"))
    after = _rule(NAMES_MIGRATION.read_text(encoding="utf-8"))
    assert (
        after.replace("BattlehonedCrewDB|BattlehonedDeskDB|", "").replace(
            "battlehoned.syncrequest", "wowlab_core.syncrequest"
        )
        == before
    )


@pytest.mark.parametrize("spelled", [str, str.lower, str.upper])
@pytest.mark.parametrize("name", CREW_NAMES)
def test_constructed_a_value_path_naming_other_players_is_refused(
    pg: Postgres, tokens: dict[str, str], name: str, spelled: Any
) -> None:
    for path in (f"{spelled(name)}.players", f'x["{spelled(name)}"]'):
        args = {"flavor": None, "character": None, "file": "Battlehoned.lua", "path": path}
        error = pg.fails(_insert("sv dump", args), role="authenticated", uid=PLAYER)
        assert "violates check constraint" in error
        with pytest.raises(syncrequest.RequestError):
            syncrequest.parse_request(CASES.raw("sv dump", args))


def test_constructed_the_same_read_without_such_a_path_is_queued(
    pg: Postgres, tokens: dict[str, str]
) -> None:
    """Positive control for the refusals above."""
    for path in ("BattlehonedCharDB.gear", "WowLabCharDB.gear", None):
        args = {"flavor": None, "character": None, "file": "Battlehoned.lua", "path": path}
        assert _queue(pg, OTHER, "sv dump", args)


def test_the_rule_still_answers_signed_in_players_only(pg: Postgres) -> None:
    sql = "select public._valid_request('snap show', '{\"id\": \"latest\"}'::jsonb);"
    assert pg.value(sql, role="authenticated", uid=PLAYER) == "t"
    assert "permission denied" in pg.fails(sql, role="anon")
