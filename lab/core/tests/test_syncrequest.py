"""`battlehoned.syncrequest` (M27-23): what a read request may ask, and the argv it becomes.

Every request here is **constructed**: the site's rows as `requests_pending`
returns them, with hostile arguments (paths out of the game folder, option
injection, control and formatting characters, oversize text). Nothing here
runs a command, reads an install or opens a socket; `test_cli_sync_requests.py`
runs the reads.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest

from battlehoned import syncrequest
from battlehoned.syncrequest import Opted, RequestError

FLAVOR = "_forever_"  # tests may name a flavor (L6)
ME = Opted(FLAVOR, "LABACCOUNTA", "1/Sandgraal-Rizzen")
ROOT = Path("/constructed/World of Warcraft")
SNAP = "20261201T120000.123456Z-0123abcd"
SHARE = "!WA:2!" + "A" * 40

GOOD: list[tuple[str, dict[str, Any]]] = [
    ("tree", {"flavor": None, "path": None, "explain": False}),
    ("tree", {"flavor": FLAVOR, "path": "WTF/Account", "explain": True}),
    ("explain", {"flavor": None, "path": "Interface/AddOns/Auctionator/Auctionator.toc"}),
    ("sv dump", {"flavor": None, "character": None, "file": "Purist", "path": None}),
    (
        "sv dump",
        {
            "flavor": FLAVOR,
            "character": ME.character,
            "file": "Battlehoned.lua",
            "path": 'X["a b"]',
        },
    ),
    ("cvar list", {"flavor": None, "scope": "global", "character": None}),
    ("cvar list", {"flavor": None, "scope": "account", "character": None}),
    ("cvar list", {"flavor": None, "scope": "character", "character": ME.character}),
    ("binds list", {"flavor": None, "character": None}),
    ("macros list", {"flavor": FLAVOR, "character": ME.character}),
    ("lookup", {"flavor": None, "text": "Linen Cloth", "kind": "item", "limit": 10}),
    ("lookup", {"flavor": None, "text": "-rf", "kind": None, "limit": 1}),
    ("share show", {"text": SHARE}),
    ("share diff", {"flavor": None, "texts": [SHARE, SHARE + "B"], "config": False}),
    ("share diff", {"flavor": None, "texts": [SHARE], "config": True}),
    ("talents decode", {"text": "CoQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}),
    ("snap show", {"id": SNAP}),
    ("snap show", {"id": "latest-user"}),
    ("snap diff", {"a": SNAP, "b": "latest"}),
]

TREE = {"flavor": None, "path": None, "explain": False}
SV = {"flavor": None, "character": None, "file": "Purist", "path": None}
BAD: list[tuple[str, str, dict[str, Any]]] = [
    ("tree-up", "tree", {**TREE, "path": "../../etc"}),
    ("tree-inner-up", "tree", {**TREE, "path": "WTF/../../x"}),
    ("tree-absolute", "tree", {**TREE, "path": "/etc/passwd"}),
    ("tree-drive", "tree", {**TREE, "path": "C:/Windows"}),
    ("tree-unc", "tree", {**TREE, "path": "\\\\host\\share"}),
    ("tree-backslash", "tree", {**TREE, "path": "WTF\\Config.wtf"}),
    ("tree-stream", "tree", {**TREE, "path": "WTF/Config.wtf:x"}),
    ("tree-dot", "tree", {**TREE, "path": "./WTF"}),
    ("tree-empty-part", "tree", {**TREE, "path": "WTF//Account"}),
    ("tree-escape", "tree", {**TREE, "path": "WTF/\x1b[2J"}),
    ("tree-bidi", "tree", {**TREE, "path": "WTF/a" + chr(0x202E) + "b"}),
    ("tree-install", "tree", {**TREE, "install": True}),
    ("tree-root", "tree", {**TREE, "root": "/elsewhere"}),
    ("tree-text-bool", "tree", {**TREE, "explain": "yes"}),
    ("tree-missing", "tree", {"flavor": None, "path": None}),
    ("explain-up", "explain", {"flavor": None, "path": ".."}),
    ("explain-absolute", "explain", {"flavor": None, "path": "/Users/x/.ssh/id_rsa"}),
    ("flavor-option", "tree", {**TREE, "flavor": "--root=/x"}),
    ("flavor-path", "tree", {**TREE, "flavor": "../x"}),
    ("flavor-slash", "tree", {**TREE, "flavor": "_a_/b"}),
    ("sv-path", "sv dump", {**SV, "file": "../../WTF/Config.wtf"}),
    ("sv-absolute", "sv dump", {**SV, "file": "/etc/passwd"}),
    ("sv-drive", "sv dump", {**SV, "file": "C:x.lua"}),
    ("sv-option", "sv dump", {**SV, "file": "--install-only"}),
    ("sv-dotfile", "sv dump", {**SV, "file": ".hidden"}),
    ("sv-combat-log", "sv dump", {**SV, "file": "Logs/WoWCombatLog.txt"}),
    ("sv-newline", "sv dump", {**SV, "path": "a\nb"}),
    ("sv-account", "sv dump", {**SV, "account": "LABACCOUNTB"}),
    # Other players never leave in a read (ADR-0036): the crew book, the
    # tooltip records and Spy's tables, in any casing, and Spy's own file.
    ("sv-crew-book", "sv dump", {**SV, "file": "Battlehoned.lua", "path": "BattlehonedCrewDB"}),
    (
        "sv-crew-players",
        "sv dump",
        {**SV, "file": "Battlehoned", "path": "BattlehonedCrewDB.players"},
    ),
    ("sv-crew-case", "sv dump", {**SV, "file": "Battlehoned", "path": "battlehonedcrewdb"}),
    ("sv-crew-inside", "sv dump", {**SV, "file": "Battlehoned", "path": '_G["BattlehonedCrewDB"]'}),
    ("sv-desk", "sv dump", {**SV, "file": "Battlehoned", "path": "BattlehonedDeskDB.players"}),
    ("sv-spy-path", "sv dump", {**SV, "file": "Purist", "path": "SpyPerCharDB"}),
    ("sv-spy-file", "sv dump", {**SV, "file": "Spy"}),
    ("sv-spy-lua", "sv dump", {**SV, "file": "SPY.lua"}),
    ("char-plain", "binds list", {"flavor": None, "character": "Sandgraal"}),
    ("char-up", "binds list", {"flavor": None, "character": "../.."}),
    ("char-dot", "binds list", {"flavor": None, "character": "./x"}),
    ("char-three", "binds list", {"flavor": None, "character": "a/b/c"}),
    ("char-tab", "macros list", {"flavor": None, "character": "1/a\tb"}),
    ("cvar-scope", "cvar list", {"flavor": None, "scope": "machine", "character": None}),
    ("cvar-char-no-scope", "cvar list", {"flavor": None, "scope": "global", "character": "1/a"}),
    ("cvar-scope-no-char", "cvar list", {"flavor": None, "scope": "character", "character": None}),
    ("lookup-fetch", "lookup", {"flavor": None, "text": "x", "kind": None, "limit": 1, "fetch": 1}),
    ("lookup-long", "lookup", {"flavor": None, "text": "x" * 101, "kind": None, "limit": 1}),
    ("lookup-blank", "lookup", {"flavor": None, "text": "   ", "kind": None, "limit": 1}),
    ("lookup-limit", "lookup", {"flavor": None, "text": "x", "kind": None, "limit": 51}),
    ("lookup-limit-text", "lookup", {"flavor": None, "text": "x", "kind": None, "limit": "5"}),
    ("lookup-kind", "lookup", {"flavor": None, "text": "x", "kind": "spell", "limit": 5}),
    ("share-short", "share show", {"text": "short"}),
    ("share-binary", "share show", {"text": SHARE + "\x00"}),
    ("share-unicode", "share show", {"text": SHARE + chr(0xE9)}),
    ("share-file", "share show", {"text": SHARE, "file": "/etc/passwd"}),
    ("share-long", "share show", {"text": "A" * (syncrequest.MAX_SHARE_CHARS + 1)}),
    ("diff-one", "share diff", {"flavor": None, "texts": [SHARE], "config": False}),
    ("diff-two-config", "share diff", {"flavor": None, "texts": [SHARE, SHARE], "config": True}),
    ("diff-three", "share diff", {"flavor": None, "texts": [SHARE] * 3, "config": False}),
    ("talents-space", "talents decode", {"text": "Co QA"}),
    ("talents-tree", "talents decode", {"text": "CoQA", "tree": 1}),
    ("snap-prefix", "snap show", {"id": SNAP[:12]}),
    ("snap-back", "snap show", {"id": "~1"}),
    ("snap-option", "snap diff", {"a": "--json", "b": SNAP}),
    ("args-list", "snap show", []),  # type: ignore[list-item]
]


def raw(command: str, args: Any, **over: Any) -> dict[str, Any]:
    """A request as `requests_pending` returns it (constructed)."""
    now = datetime.now(UTC)
    return {
        "id": str(uuid.uuid4()),
        "schema_version": 1,
        "command": command,
        "args": args,
        "created_at": (now - timedelta(minutes=5)).isoformat(),
        "expires_at": (now + timedelta(hours=23)).isoformat(),
    } | over


def test_the_allowlist_is_the_tickets_and_has_no_log_command() -> None:
    assert syncrequest.COMMANDS == (
        "tree",
        "explain",
        "sv dump",
        "cvar list",
        "binds list",
        "macros list",
        "lookup",
        "share show",
        "share diff",
        "talents decode",
        "snap show",
        "snap diff",
    )
    # No raw combat log line is ever a result (ADR-0050 decision 6).
    assert not [c for c in syncrequest.COMMANDS if c.startswith(("log", "crew", "live"))]


def test_every_command_has_a_good_and_a_bad_request() -> None:
    assert {c for c, _ in GOOD} == set(syncrequest.COMMANDS)
    assert {c for _, c, _ in BAD} == set(syncrequest.COMMANDS)


@pytest.mark.parametrize(
    ("command", "args"), GOOD, ids=[f"{c}-{i}" for i, (c, _) in enumerate(GOOD)]
)
def test_constructed_good_requests_are_taken(command: str, args: dict[str, Any]) -> None:
    request = syncrequest.parse_request(raw(command, args))
    assert request.command == command
    assert request.args.model_dump(mode="json") == args


@pytest.mark.parametrize(
    ("command", "args"), [(c, a) for _, c, a in BAD], ids=[f"constructed-{n}" for n, _, _ in BAD]
)
def test_constructed_injected_arguments_are_refused(command: str, args: Any) -> None:
    with pytest.raises(RequestError) as refused:
        syncrequest.parse_request(raw(command, args))
    assert refused.value.reason == "invalid"
    assert not refused.value.waiting
    words = str(refused.value)
    # The request's own text is never quoted back.
    for text in ("passwd", "Windows", "\x1b", chr(0x202E), "LABACCOUNTB", "ssh", "--root"):
        assert text not in words


@pytest.mark.parametrize(
    ("name", "over", "waiting"),
    [
        ("unknown-command", {"command": "log tail"}, True),
        ("write-command", {"command": "snap restore"}, True),
        ("newer-version", {"schema_version": 2}, True),
        ("no-id", {"id": "x"}, False),
        ("extra-field", {"player_id": str(uuid.uuid4())}, False),
        ("long-life", {"expires_at": timedelta(hours=30)}, False),
        ("naive-time", {"created_at": "2026-12-14T12:00:00"}, False),
        ("future", {"created_at": timedelta(hours=1)}, True),
    ],
)
def test_constructed_bad_envelopes_are_refused(
    name: str, over: dict[str, Any], waiting: bool
) -> None:
    # A timedelta counts from now, when the test runs. Counted at import, "an hour from now"
    # has passed by the time a suite of more than an hour gets here (Windows, 2026-12-26).
    now = datetime.now(UTC)
    fields = {k: (now + v).isoformat() if isinstance(v, timedelta) else v for k, v in over.items()}
    with pytest.raises(RequestError) as refused:
        syncrequest.parse_request(raw("snap show", {"id": SNAP}) | fields)
    assert refused.value.waiting is waiting


def test_constructed_oversize_arguments_are_refused() -> None:
    texts = ["A" * 100_000, "B" * 100_000]
    with pytest.raises(RequestError):
        syncrequest.parse_request(
            raw("share diff", {"flavor": None, "texts": texts, "config": False})
        )


def test_an_expired_request_is_expired() -> None:
    request = syncrequest.parse_request(raw("snap show", {"id": SNAP}))
    assert not syncrequest.expired(request)
    assert syncrequest.expired(request, now=datetime.now(UTC) + timedelta(hours=24))


# ─── the argv ────────────────────────────────────────────────────────────────


def argv_of(command: str, args: dict[str, Any], opted: list[Opted] | None = None) -> list[str]:
    request = syncrequest.parse_request(raw(command, args))
    return list(syncrequest.invocation(request, [ME] if opted is None else opted, ROOT).argv)


def test_values_are_joined_to_their_options_or_after_the_double_dash() -> None:
    assert argv_of("tree", {"flavor": None, "path": "WTF", "explain": True}) == [
        "tree",
        f"--root={ROOT}",
        f"--flavor={FLAVOR}",
        "--explain",
        "--json",
        "--",
        "WTF",
    ]
    assert argv_of("sv dump", {**SV, "character": ME.character, "path": "--x"}) == [
        "sv",
        "dump",
        "--install-only",
        "--account=LABACCOUNTA",
        f"--character={ME.character}",
        f"--root={ROOT}",
        f"--flavor={FLAVOR}",
        "--path=--x",
        "--json",
        "--",
        "Purist",
    ]
    assert argv_of("lookup", {"flavor": None, "text": "-rf", "kind": None, "limit": 3})[-2:] == [
        "--",
        "-rf",
    ]
    assert argv_of("snap diff", {"a": SNAP, "b": "latest"}) == [
        "snap",
        "diff",
        "--json",
        "--",
        SNAP,
        "latest",
    ]


@pytest.mark.parametrize(
    ("command", "args"), GOOD, ids=[f"{c}-{i}" for i, (c, _) in enumerate(GOOD)]
)
def test_no_argv_downloads_or_names_a_file_outside_the_run_folder(
    command: str, args: dict[str, Any]
) -> None:
    request = syncrequest.parse_request(raw(command, args))
    how = syncrequest.invocation(request, [ME], ROOT)
    assert "--fetch" not in how.argv
    assert not any(a.startswith(("--tree", "--build", "--install=", "--out")) for a in how.argv)
    assert "--install" not in how.argv
    assert "--yes" not in how.argv
    for word in how.argv:
        if word.startswith("--file="):
            assert "/" not in word and "\\" not in word
    assert how.argv[: len(command.split())] == tuple(command.split())
    assert "--json" in how.argv


def test_share_strings_go_in_files_never_in_the_argv() -> None:
    request = syncrequest.parse_request(
        raw("share diff", {"flavor": None, "texts": [SHARE, SHARE + "B"], "config": False})
    )
    how = syncrequest.invocation(request, [ME], ROOT)
    assert SHARE not in " ".join(how.argv)
    assert how.files == (("share-1.txt", SHARE), ("share-2.txt", SHARE + "B"))


def test_nothing_is_answered_without_a_character_opted_into_reports() -> None:
    request = syncrequest.parse_request(raw("snap show", {"id": SNAP}))
    with pytest.raises(RequestError) as refused:
        syncrequest.invocation(request, [], ROOT)
    assert refused.value.reason == "not_opted_in"


@pytest.mark.parametrize(
    ("command", "args"),
    [
        ("binds list", {"flavor": None, "character": "1/Constructedother"}),
        ("macros list", {"flavor": "_constructed_", "character": None}),
        ("sv dump", {**SV, "character": "2/Sandgraal-Rizzen"}),
        ("cvar list", {"flavor": None, "scope": "character", "character": "1/Constructedother"}),
        ("tree", {**TREE, "flavor": "_constructed_"}),
    ],
    ids=["binds-other-character", "macros-other-flavor", "sv-other-realm", "cvar-other", "tree"],
)
def test_constructed_request_for_a_character_not_opted_in_is_refused(
    command: str, args: dict[str, Any]
) -> None:
    request = syncrequest.parse_request(raw(command, args))
    with pytest.raises(RequestError) as refused:
        syncrequest.invocation(request, [ME], ROOT)
    assert refused.value.reason == "not_opted_in"


def test_an_account_read_is_the_opted_in_accounts_only() -> None:
    other = Opted(FLAVOR, "LABACCOUNTB", "1/Constructedother")
    # Two accounts opted in: an account read must name a character.
    with pytest.raises(RequestError) as refused:
        argv_of("binds list", {"flavor": None, "character": None}, [ME, other])
    assert refused.value.reason == "invalid"
    assert "--account=LABACCOUNTB" in argv_of(
        "binds list", {"flavor": None, "character": other.character}, [ME, other]
    )


# ─── the result ──────────────────────────────────────────────────────────────


def test_constructed_other_accounts_entries_are_left_out() -> None:
    body = {
        "items": [
            {"path": "WTF/Account/LABACCOUNTA/1/Sandgraal-Rizzen/x.lua", "size": 1},
            {"path": "WTF/Account/LABACCOUNTB/1/Constructedother/x.lua", "size": 1},
        ],
        "paths": ["_forever_/WTF/Account/labaccountb/SavedVariables/a.lua", "Interface/AddOns"],
        "plan_lines": ["changed WTF/Account/LABACCOUNTB/1/Constructedother/x.lua", "  key"],
    }
    clean = syncrequest.clean_result(
        body,
        install_root=ROOT,
        accounts=["LABACCOUNTA"],
        other_accounts={"LABACCOUNTA", "LABACCOUNTB"},
    )
    text = str(clean)
    assert "Constructedother" not in text and "LABACCOUNTB" not in text.upper()
    assert [i["path"] for i in clean["items"]] == ["WTF/Account/<ACCOUNT>/1/Sandgraal-Rizzen/x.lua"]
    assert clean["paths"] == ["Interface/AddOns"]
    assert clean["plan_lines"] == []


def test_constructed_report_that_names_another_account_is_refused() -> None:
    body = {"file": "WTF/Account/LABACCOUNTB/SavedVariables/Purist.lua", "values": []}
    with pytest.raises(RequestError) as refused:
        syncrequest.clean_result(
            body, install_root=ROOT, accounts=["LABACCOUNTA"], other_accounts={"LABACCOUNTB"}
        )
    assert refused.value.reason == "other_account"


def test_constructed_identifiers_and_paths_are_taken_out() -> None:
    body = {
        "message": "mail constructed@example.com, tag Constructed#1234, Player-1234-0ABCDEF0",
        "where": "/Users/constructeduser/Library/x",
        "Player-1234-0ABCDEF1": 1,
    }
    clean = syncrequest.clean_result(
        body, install_root=ROOT, accounts=["LABACCOUNTA"], other_accounts=set()
    )
    text = str(clean)
    for found in ("example.com", "#1234", "0ABCDEF0", "0ABCDEF1", "constructeduser"):
        assert found not in text


def test_a_result_over_the_cap_is_refused() -> None:
    body = {"rows": ["x" * 1000] * 600}
    with pytest.raises(RequestError) as refused:
        syncrequest.clean_result(body, install_root=ROOT, accounts=[], other_accounts=set())
    assert refused.value.reason == "too_large"


def test_a_result_that_is_no_report_is_failed() -> None:
    with pytest.raises(RequestError) as refused:
        syncrequest.clean_result(["x"], install_root=ROOT, accounts=[], other_accounts=set())
    assert refused.value.reason == "failed"


def test_constructed_deeply_nested_arguments_are_refused_not_a_crash() -> None:
    deep: Any = "x"
    for _ in range(100_000):
        deep = [deep]
    with pytest.raises(RequestError) as refused:
        syncrequest.parse_request(raw("snap show", {"id": deep}))
    assert refused.value.reason == "invalid"


# ─── other players ───────────────────────────────────────────────────────────

CREW_ROWS = {
    "file": "WTF/Account/LABACCOUNTA/SavedVariables/WowLab.lua",
    "path": None,
    "values": [
        {"id": 0, "parent": None, "style": "variable", "name": "BattlehonedDB", "value": 1},
        {"id": 1, "parent": None, "style": "variable", "name": "BattlehonedCrewDB", "value": 2},
        {"id": 2, "parent": 1, "style": "name", "name": "players", "value": 3},
        {"id": 3, "parent": 2, "style": "string", "name": None, "value": "Constructedmate"},
        {"id": 4, "parent": None, "style": "variable", "name": "BattlehonedDeskDB", "value": 5},
        {"id": 5, "parent": 4, "style": "name", "name": "note", "value": "constructed note"},
        {"id": 6, "parent": 0, "style": "name", "name": "schema", "value": 4},
    ],
}


def test_constructed_crew_rows_are_taken_out_of_a_dump() -> None:
    clean = syncrequest.clean_result(
        CREW_ROWS, install_root=ROOT, accounts=["LABACCOUNTA"], other_accounts=set()
    )
    assert [r["id"] for r in clean["values"]] == [0, 6]
    assert "Constructedmate" not in str(clean) and "constructed note" not in str(clean)


def test_constructed_crew_changes_are_taken_out_of_a_diff() -> None:
    body = {
        "changed": [
            {
                "path": "_forever_/WTF/Account/LABACCOUNTA/SavedVariables/WowLab.lua",
                "lua": [
                    {
                        "path": "BattlehonedCrewDB.players.x.note",
                        "before": "a",
                        "after": "Constructedmate",
                    },
                    {"path": 'SpyDB.kosData["Constructedfoe"]', "before": None, "after": "1"},
                    {"path": "BattlehonedDB.schema", "before": "3", "after": "4"},
                ],
            }
        ],
        "BattlehonedCrewDB": {"x": "Constructedmate"},
    }
    clean = syncrequest.clean_result(
        body, install_root=ROOT, accounts=["LABACCOUNTA"], other_accounts=set()
    )
    assert [c["path"] for c in clean["changed"][0]["lua"]] == ["BattlehonedDB.schema"]
    assert "Constructedmate" not in str(clean) and "Constructedfoe" not in str(clean)


def test_constructed_crew_leftover_is_withheld() -> None:
    """A crew value in a shape the strip does not know is refused whole."""
    body = {"rows": [["BattlehonedCrewDB.players", "Constructedmate"]]}
    with pytest.raises(RequestError) as refused:
        syncrequest.clean_result(body, install_root=ROOT, accounts=[], other_accounts=set())
    assert refused.value.reason == "withheld"


def test_the_crew_variables_are_every_crew_table_the_lab_addon_saves() -> None:
    toc = Path(__file__).resolve().parents[3] / "lab" / "addon" / "Battlehoned" / "Battlehoned.toc"
    saved = [
        name.strip()
        for line in toc.read_text(encoding="utf-8").splitlines()
        if line.startswith("## SavedVariables")
        for name in line.split(":", 1)[1].split(",")
    ]
    assert set(saved) == {
        "BattlehonedDB",
        "BattlehonedCrewDB",
        "BattlehonedDeskDB",
        "BattlehonedCharDB",
    }
    assert {"BattlehonedCrewDB", "BattlehonedDeskDB"} <= set(syncrequest.CREW_VARIABLES)


# M30-14: a file saved before the addon's rename still holds the old names, so
# all four are refused, whatever name the addon has now.
CREW_NAMES = ("BattlehonedCrewDB", "BattlehonedDeskDB", "WowLabCrewDB", "WowLabDeskDB")


@pytest.mark.parametrize("name", CREW_NAMES)
def test_constructed_the_old_and_new_crew_names_never_leave_in_a_read(name: str) -> None:
    assert name in syncrequest.CREW_VARIABLES
    args = {"flavor": None, "character": None, "file": "WowLab.lua", "path": "WowLabCharDB.gear"}
    assert syncrequest.parse_request(raw("sv dump", args)).command == "sv dump"
    with pytest.raises(RequestError):
        syncrequest.parse_request(raw("sv dump", args | {"path": f"{name}.players"}))
    body = {
        name: {"players": {"x": "Constructedmate"}},
        "changed": [{"lua": [{"path": f"{name}.players.x", "before": "Constructedmate"}]}],
    }
    clean = syncrequest.clean_result(body, install_root=ROOT, accounts=[], other_accounts=set())
    assert "Constructedmate" not in str(clean)
    with pytest.raises(RequestError):
        syncrequest.clean_result(
            {"rows": [[f"{name}.players", "Constructedmate"]]},
            install_root=ROOT,
            accounts=[],
            other_accounts=set(),
        )
