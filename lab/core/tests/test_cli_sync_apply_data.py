"""`wowlab sync apply` for the plan kinds that write only wowlab's data folder (M27-10).

The install, the site and the redirected folders are
`test_cli_sync_apply.py`'s (its fixtures, imported): the captured
launch-client tree in `tmp_path`, a **constructed** stand-in for the two RPC
functions, no network and no listening socket, and a fake process table.
The plans are constructed.

Each kind is run through its own command after the player's yes here, and
these tests prove three things of every kind: a yes writes wowlab's own data
folder and leaves the game folder byte for byte as it was (and the write
gate's journal empty); a no writes nothing and marks the plan declined; no
answer writes nothing and leaves the plan waiting. `talents save`, `looks
save` and `log practice-save` need game tables or a combat log the capture
does not have, so they are replaced by recorders that prove what they are
called with and that a no never calls them.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
from _share_build import elvui
from test_bnet import no_network  # noqa: F401  (autouse: every connection refused)
from test_cli_sync_apply import (
    SPEC,
    Site,
    make_plan,
    run,
    tree,
)
from test_cli_sync_apply import flavor as flavor
from test_cli_sync_apply import idle as idle
from test_cli_sync_apply import no_listening as no_listening
from test_cli_sync_apply import site as site
from test_cli_sync_apply import user_data as user_data

from wowlab_core import cli, guard, practicestore, sharestring, snapshot, syncplan


def _ok(done: Any) -> None:
    assert done.exit_code == 0, (done.stdout, done.stderr)


def _data_files(user_data: Path) -> dict[str, bytes]:
    """wowlab's data folder, but the sync state the run itself keeps."""
    return {
        str(p.relative_to(user_data)): p.read_bytes()
        for p in sorted(user_data.rglob("*"))
        if p.is_file() and "sync" not in p.relative_to(user_data).parts[0]
    }


# ─── each kind, run for real ─────────────────────────────────────────────────

NOTE = {"character": SPEC, "text": "Bring the fishing rod."}

REAL: list[tuple[str, dict[str, Any]]] = [
    ("note", NOTE),
    ("link", {"character": SPEC, "address": "https://forevertwinking.com/builds/dwhe4ngw2p"}),
    ("practice_goal", {"metric": "gcd-busy", "spell": None, "target": "90%"}),
    ("profile_save", {"profile": "keys", "presets": ["bindings"]}),
    ("snap_create", {"message": "before the patch", "screenshots": False}),
    ("share_save", {"text": elvui({"a": 1}, "profile", "Main")}),
]


@pytest.mark.parametrize(("kind", "body"), REAL, ids=[k for k, _ in REAL])
def test_yes_writes_only_wowlabs_data_folder_and_marks_it_applied(
    site: Site, flavor: Path, user_data: Path, kind: str, body: dict[str, Any]
) -> None:
    before = tree(flavor)
    plan = make_plan(kind, body)
    site.plans = [plan]
    done = run("sync", "apply", input="y\n")
    _ok(done)
    assert "If you did not queue this on the site yourself, answer no." in done.stdout
    assert site.marks == [(plan["id"], "applied")]
    assert "Plans: 1 applied, 0 declined, 0 left waiting, 0 refused." in done.stdout
    assert tree(flavor) == before
    assert guard.history() == ()
    assert _data_files(user_data)


@pytest.mark.parametrize(("kind", "body"), REAL, ids=[k for k, _ in REAL])
def test_no_writes_nothing_and_marks_it_declined(
    site: Site, flavor: Path, user_data: Path, kind: str, body: dict[str, Any]
) -> None:
    before, kept = tree(flavor), _data_files(user_data)
    plan = make_plan(kind, body)
    site.plans = [plan]
    done = run("sync", "apply", input="n\n")
    _ok(done)
    assert site.marks == [(plan["id"], "declined")]
    assert tree(flavor) == before
    assert _data_files(user_data) == kept


@pytest.mark.parametrize(("kind", "body"), REAL, ids=[k for k, _ in REAL])
def test_no_answer_writes_nothing_and_leaves_it_waiting(
    site: Site, flavor: Path, user_data: Path, kind: str, body: dict[str, Any]
) -> None:
    kept = _data_files(user_data)
    site.plans = [make_plan(kind, body)]
    done = run("sync", "apply", input="")
    _ok(done)
    assert site.marks == []
    assert "1 left waiting" in done.stdout
    assert _data_files(user_data) == kept


def test_market_sync_asks_then_runs(site: Site, flavor: Path) -> None:
    """The capture holds no Auctionator file: the command runs, finds none,
    and writes nothing, which is the plan applied."""
    before = tree(flavor)
    plan = make_plan("market_sync", {})
    site.plans = [plan]
    no = run("sync", "apply", input="n\n")
    _ok(no)
    assert "copy Auctionator's prices into your price history" in no.stdout
    assert site.marks == [(plan["id"], "declined")]
    site.plans = [again := make_plan("market_sync", {})]
    yes = run("sync", "apply", input="y\n")
    _ok(yes)
    assert site.marks[-1] == (again["id"], "applied")
    assert tree(flavor) == before


def test_the_note_is_the_plans_text_and_a_null_text_clears_it(site: Site, flavor: Path) -> None:
    site.plans = [make_plan("note", NOTE)]
    _ok(run("sync", "apply", input="y\n"))
    shown = run("char", "note", "show", "--character", SPEC)
    _ok(shown)
    assert shown.stdout == NOTE["text"] + "\n"
    site.plans = [cleared := make_plan("note", {"character": SPEC, "text": None})]
    done = run("sync", "apply", input="y\n")
    _ok(done)
    assert "remove the note kept for 1/Sandgraal-Rizzen" in done.stdout
    assert site.marks[-1] == (cleared["id"], "applied")
    assert run("char", "note", "show", "--character", SPEC).stdout.startswith("No note for")


def test_the_same_note_again_is_applied_without_a_question(site: Site, flavor: Path) -> None:
    site.plans = [make_plan("note", NOTE)]
    _ok(run("sync", "apply", input="y\n"))
    site.plans = [same := make_plan("note", NOTE)]
    done = run("sync", "apply", input="")
    _ok(done)
    assert "already says this; nothing would change" in done.stdout
    assert site.marks[-1] == (same["id"], "applied")


def test_a_goal_is_set_then_removed(site: Site, flavor: Path) -> None:
    site.plans = [make_plan("practice_goal", REAL[2][1])]
    _ok(run("sync", "apply", input="y\n"))
    assert practicestore.default_path().is_file()
    assert "gcd-busy" in practicestore.default_path().read_text(encoding="utf-8")
    site.plans = [make_plan("practice_goal", {"metric": "gcd-busy", "spell": None, "target": None})]
    done = run("sync", "apply", input="y\n")
    _ok(done)
    assert "remove the practice goal on gcd-busy" in done.stdout
    assert "Remove this goal?" in done.stderr


def test_the_snapshot_and_the_profile_land_in_the_store(site: Site, flavor: Path) -> None:
    site.plans = [make_plan("snap_create", REAL[4][1]), make_plan("profile_save", REAL[3][1])]
    _ok(run("sync", "apply", input="y\ny\n"))
    labels = [m.label for m in snapshot.SnapshotStore().list()]
    assert "before the patch" in labels
    assert any(label.startswith("profile:keys") for label in labels)


def test_the_share_string_is_kept_and_its_start_shown(site: Site, flavor: Path) -> None:
    text = REAL[5][1]["text"]
    site.plans = [make_plan("share_save", {"text": text})]
    done = run("sync", "apply", input="y\n")
    _ok(done)
    assert f"It starts {text[:40]}" in done.stdout
    kept = list(sharestring.default_folder().iterdir())
    assert len(kept) == 1 and kept[0].read_text(encoding="utf-8") == text + "\n"


def test_a_link_forget_drops_the_saved_address(site: Site, flavor: Path) -> None:
    site.plans = [make_plan("link", REAL[1][1])]
    _ok(run("sync", "apply", input="y\n"))
    site.plans = [
        dropped := make_plan(
            "link", {"character": SPEC, "forget": {"site": "forevertwinking", "kind": "build"}}
        )
    ]
    done = run("sync", "apply", input="y\n")
    _ok(done)
    assert "Drop it?" in done.stderr
    assert site.marks[-1] == (dropped["id"], "applied")


def test_a_snapshot_label_the_profiles_keep_is_refused_unasked(site: Site, flavor: Path) -> None:
    plan = make_plan("snap_create", {"message": "profile:keys", "screenshots": False})
    site.plans = [plan]
    done = run("sync", "apply", input="y\n")
    _ok(done)
    assert "refused, because its snap_create change is not one wowlab takes" in done.stdout
    assert "profile:keys" not in done.stdout
    assert site.marks == [(plan["id"], "declined")]
    assert snapshot.SnapshotStore().list() == ()


# ─── the kinds needing tables or a log: recorders ────────────────────────────


class Recorder:
    def __init__(self) -> None:
        self.calls: list[tuple[tuple[Any, ...], dict[str, Any]]] = []

    def __call__(self, *args: Any, **kwargs: Any) -> None:
        self.calls.append((args, kwargs))


TALENTS = {
    "name": "pvp-29",
    "tree": 1,
    "nodes": [{"node": 1, "rank": 1, "entry": None}, {"node": 2, "rank": 3, "entry": 7}],
    "replace": True,
}
LOOK = {
    "name": "constructed-look",
    "race_id": 1,
    "body_type": 1,
    "class_id": 4,
    "choices": {"1": 2, "3": 4},
    "replace": False,
}


@pytest.mark.parametrize(
    ("kind", "body", "command", "expected"),
    [
        (
            "talents_save",
            TALENTS,
            "talents_save",
            (
                ("pvp-29", 1),
                {"rank": ["1=1", "2=3"], "entry": ["2=7"], "replace": True},
            ),
        ),
        (
            "looks_save",
            LOOK,
            "looks_save",
            (
                ("constructed-look", "1", "1"),
                {"choice": ["1=2", "3=4"], "class_": "4", "replace": False},
            ),
        ),
    ],
)
def test_a_saved_plan_or_look_is_asked_about_then_saved_through_its_command(
    site: Site,
    flavor: Path,
    monkeypatch: pytest.MonkeyPatch,
    kind: str,
    body: dict[str, Any],
    command: str,
    expected: tuple[tuple[Any, ...], dict[str, Any]],
) -> None:
    called = Recorder()
    monkeypatch.setattr(cli, command, called)
    site.plans = [declined := make_plan(kind, body)]
    done = run("sync", "apply", input="n\n")
    _ok(done)
    assert "Apply this plan?" in done.stderr
    assert called.calls == []
    assert site.marks == [(declined["id"], "declined")]
    site.plans = [applied := make_plan(kind, body)]
    done = run("sync", "apply", input="y\n")
    _ok(done)
    ((args, kwargs),) = called.calls
    want_args, want_kwargs = expected
    assert args == want_args
    assert {k: kwargs[k] for k in want_kwargs} == want_kwargs
    assert site.marks[-1] == (applied["id"], "applied")


def test_the_talent_plan_is_shown_before_the_question(
    site: Site, flavor: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(cli, "talents_save", Recorder())
    site.plans = [make_plan("talents_save", TALENTS)]
    done = run("sync", "apply", input="n\n")
    assert "save the talent plan pvp-29 (tree 1, 2 ranked nodes)" in done.stdout
    assert "node 2: rank 3, entry 7" in done.stdout


def test_practice_save_goes_through_its_command_with_the_default_gap(
    site: Site, flavor: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    called = Recorder()
    monkeypatch.setattr(cli, "log_practice_save", called)
    body = {"file": None, "segment": 2, "gap": None, "since": None, "until": None, "label": "x"}
    site.plans = [plan := make_plan("practice_save", body)]
    done = run("sync", "apply", input="")
    _ok(done)
    ((args, kwargs),) = called.calls
    assert args == (2,)
    assert kwargs["gap"] == 10.0 and kwargs["file"] is None and kwargs["label"] == "x"
    # The recorder asks nothing and fails nothing: what the command decided.
    assert site.marks == [(plan["id"], "applied")]


def test_a_plan_the_command_refuses_stays_waiting(
    site: Site, flavor: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A yes, then the local check refuses (the tables refuse the plan):
    nothing is saved and the plan waits until it expires."""

    def refuse(*args: Any, **kwargs: Any) -> None:
        raise cli.CliError("plan pvp-29 is refused by the tables; nothing was saved")

    monkeypatch.setattr(cli, "talents_save", cli._handled(refuse))
    site.plans = [make_plan("talents_save", TALENTS)]
    done = run("sync", "apply", input="y\n")
    _ok(done)
    assert site.marks == []
    assert "1 left waiting" in done.stdout


def test_a_data_plan_that_expires_during_the_question_writes_nothing(
    site: Site, flavor: Path, user_data: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import typer

    kept = _data_files(user_data)
    site.plans = [make_plan("note", NOTE)]
    over = {"now": False}
    real_expired = syncplan.expired

    def expired(p: Any, now: Any = None) -> bool:
        return True if over["now"] else real_expired(p, now)

    def yes_too_late(*args: object, **kwargs: object) -> bool:
        over["now"] = True
        return True

    monkeypatch.setattr(syncplan, "expired", expired)
    monkeypatch.setattr(typer, "confirm", yes_too_late)
    done = run("sync", "apply")
    assert "expired while the question waited" in done.stderr, (done.stdout, done.stderr)
    assert _data_files(user_data) == kept
    assert site.marks == []
