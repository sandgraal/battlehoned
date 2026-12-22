# ruff: noqa: F811
"""A character's realm from older combat logs, and kept (M30-02, from the
owner's first run: the newest three logs were quiet sessions that named only
other players, and the fourth named the character).

The logs are the real Forever capture's (`macos-71139`), copied: the quiet
ones are its lines that do not mention the character, so they are real lines
and name only other players."""

from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Any

import pytest
from test_cli_sync import (  # noqa: F401  (autouse fixtures)
    FOREVER,
    Site,
    ingests,
    login,
    opt_in,
    reports,
    root,
    run,
    site,
    user_data,
)

from battlehoned import combatlog, sync
from battlehoned.cli import _cmd_sync

OLD = "WoWCombatLog-080227_122158.txt"


def logs_dir(root: Path) -> Path:
    return root / FOREVER / "Logs"


def own_guid(text: str) -> str:
    found = re.search(r'(Player-[0-9]+-[0-9A-F]+),"Sandgraal-Rizzen', text)
    assert found is not None
    return found.group(1)


def quiet_logs(root: Path, count: int = 3, *, age: int = 100) -> list[Path]:
    """`count` logs newer than the real one that never name the character."""
    old = logs_dir(root) / OLD
    text = old.read_text(encoding="utf-8", errors="replace")
    guid = own_guid(text)
    lines = [ln for ln in text.splitlines() if guid not in ln and "Sandgraal" not in ln][:60]
    made = []
    base = old.stat().st_mtime
    for n in range(count):
        path = logs_dir(root) / f"WoWCombatLog-09{n:02d}00_000000.txt"
        path.write_text("\n".join(lines) + "\n", encoding="utf-8")
        os.utime(path, (base + age * (n + 1), base + age * (n + 1)))
        made.append(path)
    return made


def sent_realms(site: Site) -> set[str]:
    """The realms of the last send's items."""
    out: set[str] = set()
    for call in ingests(site)[-1:]:
        for item in call["body"]["packet"]["items"]:
            out.add(item["character"]["realm"])
    return out


def send() -> Any:
    done = run("--yes")
    assert done.exit_code == 0, done.output
    return done


@pytest.fixture
def opted(site: Site, reports: dict[str, Any]) -> None:
    login()
    opt_in("--on", "gear_talents")


def test_the_realm_is_found_in_the_fourth_newest_log_constructed(
    site: Site, root: Path, opted: None
) -> None:
    quiet_logs(root)
    send()
    assert sent_realms(site) == {"Roleplay PvP"}


def test_a_realm_found_is_kept_and_outlives_the_log_constructed(
    site: Site, root: Path, opted: None
) -> None:
    send()
    (kept,) = sync.read_state().realms
    assert kept.realm == "Roleplay PvP" and kept.flavor == FOREVER
    assert "Sandgraal" not in kept.model_dump_json().replace(kept.character, "")  # no GUID kept
    quiet_logs(root)
    (logs_dir(root) / OLD).unlink()
    sync.update_state(lambda s: s.without_sent(sync.read_device().url))  # type: ignore[union-attr]
    send()
    assert sent_realms(site) == {"Roleplay PvP"}


def test_a_newer_log_line_wins_over_the_kept_realm_constructed(
    site: Site, root: Path, opted: None
) -> None:
    send()
    old = logs_dir(root) / OLD
    text = old.read_text(encoding="utf-8", errors="replace")
    newer = logs_dir(root) / "WoWCombatLog-091200_000000.txt"
    newer.write_text(text.replace("Roleplay PvP", "Normal"), encoding="utf-8")
    os.utime(newer, (old.stat().st_mtime + 500, old.stat().st_mtime + 500))
    old.unlink()
    sync.update_state(lambda s: s.without_sent(sync.read_device().url))  # type: ignore[union-attr]
    send()
    assert sent_realms(site) == {"Normal"}
    assert [r.realm for r in sync.read_state().realms] == ["Normal"]


def test_an_older_log_does_not_replace_a_realm_kept_from_a_newer_one_constructed() -> None:
    state = sync.SyncState()
    new = sync.KeptRealm(
        install="/i", flavor="f", account="a", character="1/C", guid_sha256="a" * 64,
        realm="New", seen_ns=200,
    )  # fmt: skip
    older = new.model_copy(update={"realm": "Old", "seen_ns": 100})
    assert state.with_realm(new).with_realm(older).realms[0].realm == "New"
    assert state.with_realm(older).with_realm(new).realms[0].realm == "New"


def test_a_kept_realm_is_for_the_same_character_only_constructed() -> None:
    row = sync.KeptRealm(
        install="/i", flavor="f", account="a", character="1/C", guid_sha256="a" * 64,
        realm="R", seen_ns=1,
    )  # fmt: skip
    state = sync.SyncState().with_realm(row)
    assert state.kept_realm("/i", "f", "a", "1/C", "a" * 64) is not None
    assert state.kept_realm("/i", "f", "a", "1/C", "b" * 64) is None  # a new character, same name
    assert state.kept_realm("/other", "f", "a", "1/C", "a" * 64) is None


def test_a_state_file_without_the_field_still_loads_constructed(opted: None) -> None:
    body = json.loads(sync.state_path().read_text())
    body.pop("realms", None)
    sync.state_path().write_text(json.dumps(body))
    assert sync.read_state().realms == []


def test_the_budget_stops_the_search_and_says_so_once_constructed(
    site: Site, root: Path, opted: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    quiet_logs(root)
    monkeypatch.setattr(_cmd_sync, "_UNIT_NAME_BYTES", 1)  # only the newest three are read
    done = send()
    said = " ".join(done.output.split())
    assert sent_realms(site) == set()
    assert said.count("realm is not known") == 1
    assert "Fight anything for a minute" in said
    assert "its snapshot was not sent" not in said


def test_logs_are_taken_newest_first_in_age_order_and_never_skipped_in_the_middle_constructed(
    root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    made = quiet_logs(root, 4)
    folder = logs_dir(root)
    newest_first = list(reversed(combatlog.find_logs(folder)))
    assert len(newest_first) > len(made) >= 4
    budget = sum(p.stat().st_size for p in newest_first[:5]) - 1
    monkeypatch.setattr(_cmd_sync, "_UNIT_NAME_BYTES", budget)
    taken = [p for p, _ in _cmd_sync._unit_logs(folder, extended=True)]
    assert taken == newest_first[: len(taken)] and 3 <= len(taken) < len(newest_first)
    assert [p for p, _ in _cmd_sync._unit_logs(folder, extended=False)] == newest_first[:3]


def test_two_notes_for_every_character_become_one_sentence_constructed() -> None:
    lines = [
        "A-1: its snapshot was not sent: the character's realm is not known: x",
        "A-1: its reports were not sent: the character's realm is not known: x",
        "B-2: its snapshot was not sent: the character's realm is not known: x",
        "1 match in the combat logs could not be sent: the character's realm is not known",
        "something else",
    ]
    out = _cmd_sync._realm_once(lines)
    assert out[0] == "something else" and len(out) == 2
    assert "A-1, B-2" in out[1] and out[1].count("realm") == 1
