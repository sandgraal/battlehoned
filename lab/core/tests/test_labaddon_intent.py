"""The lab-addon's intent log (M25-34, ADR-0047): the reader
(`labaddon.Intent`), the join to keys (`intentlog`) and `wowlab char binds`'s
`intent`.

No capture of this section exists yet: the owner's in-game run (M25-O1, owed)
gives one, and it cannot be made now. Until then it is graded on constructed
records (every test with `constructed` in its id), each spliced into the real
schema-5 capture `macos-71139/.../Sandgraal-Rizzen/SavedVariables/WowLab.lua`
(provenance row in `fixtures/README.md`), so everything around it is the
addon's own output. The real capture without the section is the older record
that must read as before. `test_live_*` reads the owner's install and runs
only with `-m live` and `WOWLAB_WOW_ROOT` set. Nothing else reads or writes a
real install; the user data directory is redirected.
"""

from __future__ import annotations

import json
import os
from pathlib import Path

import pytest
import test_labaddon_errors_resources as base

from wowlab_core import install, intentlog, keymap, labaddon, layout

# What Intent.lua writes, constructed: a failing spell, a spell with too few
# presses, a spell that never failed, and the addon's own "no reason given".
INTENT_CONSTRUCTED = """["intent"] = {
["on"] = true,
["since"] = 1765000000,
["secret"] = 2,
["dropped"] = 0,
["spells"] = {
{
["id"] = 172,
["presses"] = 40,
["successes"] = 28,
["failures"] = 12,
["reasons"] = {
{
["text"] = "Out of range.",
["count"] = 9,
},
{
["text"] = "no reason given",
["count"] = 3,
},
},
},
{
["id"] = 980,
["presses"] = 6,
["successes"] = 4,
["failures"] = 2,
["reasons"] = {
{
["text"] = "Spell is not ready yet.",
["count"] = 2,
},
},
},
{
["id"] = 707,
["presses"] = 60,
["successes"] = 60,
["failures"] = 0,
["reasons"] = {
},
},
},
},
"""


def intent_of(data: bytes) -> labaddon.Intent | None:
    record = base.parse(data)
    section = record.intent
    assert section is None or isinstance(section, labaddon.Intent)
    return section


def holds(spell: int, name: str) -> keymap.Holds:
    return keymap.Holds(type="spell", id=spell, sub_type="spell", name=name, subtext=None)


def row(key: str, command: str, held: keymap.Holds | None) -> keymap.KeyRow:
    return keymap.KeyRow(
        key=key,
        command=command,
        slot=1,
        page_note=None,
        holds=held,
        does="",
        sources=[],
        agreement=None,
        disagrees=False,
        note=None,
    )


KEYS = [
    row("1", "ACTIONBUTTON1", holds(172, "Corruption")),
    row("2", "ACTIONBUTTON2", holds(980, "Bane of Agony")),
    row("3", "ACTIONBUTTON3", holds(707, "Immolate")),
    row("4", "ACTIONBUTTON4", holds(1120, "Drain Soul")),
    row("5", "ACTIONBUTTON5", None),
]


# ─── the reader ──────────────────────────────────────────────────────────────


def test_the_real_capture_has_no_intent_and_reads_as_before() -> None:
    assert base.parse(base.REAL_FILE.read_bytes()).intent is None


def test_constructed_intent_reads() -> None:
    section = intent_of(base.spliced(INTENT_CONSTRUCTED))
    assert section is not None and section.on and section.since == 1765000000
    assert section.secret == 2
    assert [(s.id, s.presses, s.failures) for s in section.spells] == [
        (172, 40, 12),
        (980, 6, 2),
        (707, 60, 0),
    ]
    assert [(r.text, r.count) for r in section.spells[0].reasons] == [
        ("Out of range.", 9),
        ("no reason given", 3),
    ]


def test_constructed_a_switched_off_intent_with_counts_reads() -> None:
    off = INTENT_CONSTRUCTED.replace('["on"] = true', '["on"] = false')
    section = intent_of(base.spliced(off))
    assert section is not None and section.on is False and len(section.spells) == 3


def test_constructed_a_skipped_section_reads_absent() -> None:
    skipped = '["intent"] = {\n["absent"] = "switched off by the owner",\n},\n'
    assert isinstance(base.parse(base.spliced(skipped)).intent, labaddon.AbsentSection)


@pytest.mark.parametrize(
    "edit",
    [
        ('["presses"] = 40', '["presses"] = 41'),  # presses is not successes plus failures
        ('["count"] = 9', '["count"] = 99'),  # reasons count more failures than there were
        ('["id"] = 707', '["id"] = 172'),  # a spell listed twice
        ('["id"] = 172', '["id"] = 0'),  # not a spell id
        ('["failures"] = 12', '["failures"] = -1'),
    ],
    ids=["sum", "reasons", "twice", "zero-id", "negative"],
)
def test_constructed_a_record_the_addon_cannot_have_written_is_refused(
    edit: tuple[str, str],
) -> None:
    bad = INTENT_CONSTRUCTED.replace(*edit, 1)
    base.refused(base.spliced(bad))


def test_constructed_unknown_keys_are_kept_not_refused() -> None:
    more = INTENT_CONSTRUCTED.replace('["on"] = true,', '["on"] = true,\n["newer_key"] = 7,', 1)
    section = intent_of(base.spliced(more))
    assert section is not None and section.model_extra == {"newer_key": 7}


# ─── the join to keys ────────────────────────────────────────────────────────


def test_constructed_each_key_gets_its_spell_s_counts() -> None:
    record = base.parse(base.spliced(INTENT_CONSTRUCTED))
    summary = intentlog.summarize(record, KEYS)
    assert summary is not None and summary.switch == "on"
    by_id = {s.spell_id: s for s in summary.spells}
    assert by_id[172].failure_share == 12 / 40 and by_id[172].top_reason == "Out of range."
    assert by_id[980].failure_share is None, "under the minimum there is no percentage"
    assert by_id[980].presses == 6 and by_id[980].failures == 2
    assert by_id[707].failures == 0 and by_id[707].top_reason is None
    assert by_id[172].spell_name == "Corruption"
    # A key whose spell was not counted, and a key holding nothing, get no line.
    assert [k.key for k in summary.keys] == ["1", "2", "3"]
    assert summary.minimum_presses == intentlog.MIN_PRESSES == 20
    assert summary.scope_note == intentlog.SCOPE_NOTE


def test_a_spell_on_two_keys_shows_the_same_figures_beside_both_constructed() -> None:
    record = base.parse(base.spliced(INTENT_CONSTRUCTED))
    twice = [*KEYS, row("SHIFT-1", "ACTIONBUTTON6", holds(172, "Corruption"))]
    summary = intentlog.summarize(record, twice)
    assert summary is not None
    assert [k.spell_id for k in summary.keys if k.key in {"1", "SHIFT-1"}] == [172, 172]


def test_no_intent_section_is_never_on() -> None:
    record = base.parse(base.REAL_FILE.read_bytes())
    summary = intentlog.summarize(record, KEYS)
    assert summary is not None and summary.switch == "never"
    assert summary.spells == [] and summary.keys == []
    assert "/wowlab intent on" in summary.how_to_turn_on
    assert intentlog.lines(summary)[0].startswith("Cast intent: not recorded.")


def test_switched_on_with_nothing_counted_yet_is_on_not_never_constructed() -> None:
    empty = '["intent"] = {\n["on"] = true,\n["since"] = 1765000000,\n["spells"] = {\n},\n},\n'
    summary = intentlog.summarize(base.parse(base.spliced(empty)), KEYS)
    assert summary is not None and summary.switch == "on" and summary.keys == []


def test_switched_off_with_no_counts_is_never_constructed() -> None:
    off = '["intent"] = {\n["on"] = false,\n["spells"] = {\n},\n},\n'
    summary = intentlog.summarize(base.parse(base.spliced(off)), KEYS)
    assert summary is not None and summary.switch == "never"


def test_no_record_gives_no_summary() -> None:
    assert intentlog.summarize(None, KEYS) is None


def test_the_words() -> None:
    record = base.parse(base.spliced(INTENT_CONSTRUCTED))
    summary = intentlog.summarize(record, KEYS)
    assert summary is not None
    by_id = {s.spell_id: s for s in summary.spells}
    assert intentlog.words(by_id[172]) == "Fails 30% of the time (12 of 40): Out of range."
    assert intentlog.words(by_id[980]) == (
        "2 failed of 6 presses (too few to give a rate): Spell is not ready yet."
    )
    assert intentlog.words(by_id[707]) == "Never failed in 60 presses"


# ─── wowlab char binds ───────────────────────────────────────────────────────


def test_constructed_char_binds_json_carries_intent(
    flavor: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("WOWLAB_NO_COLOR", "1")
    base.put(flavor, base.spliced(INTENT_CONSTRUCTED))
    out = base.run("char", "binds", "--json").stdout
    body = json.loads(out)
    assert body["intent"]["switch"] == "on"
    assert {s["spell_id"] for s in body["intent"]["spells"]} == {172, 980, 707}
    text = base.run("char", "binds").stdout
    assert "Cast intent (on): 3 spells" in text
    assert "Fails 30% of the time (12 of 40): Out of range." in text


def test_char_binds_without_the_section_says_how_to_turn_it_on(flavor: Path) -> None:
    base.put(flavor, base.REAL_FILE.read_bytes())
    body = json.loads(base.run("char", "binds", "--json").stdout)
    assert body["intent"]["switch"] == "never"
    assert "/wowlab intent on" in body["intent"]["how_to_turn_on"]
    assert "Cast intent: not recorded." in base.run("char", "binds").stdout


# `flavor` is the fixture of the errors and resources tests.
flavor = base.flavor


# ─── the owner's install (M25-O1) ────────────────────────────────────────────


@pytest.mark.live
def test_live_the_owner_s_intent_record_reads() -> None:
    """After the owner's session with `/wowlab intent on`, logged out: every
    character file reads, and at least one holds the section. Run by hand:
    `uv run pytest -m live <this file> -q -s`. An owner capture is still owed
    (it cannot be made before that session)."""
    value = os.environ.get(install.ENV_ROOT, "")
    if not value.strip():
        pytest.skip(f"set {install.ENV_ROOT} to the install to read")
    inst = install.discover(Path(value))
    seen = False
    for chosen in inst.flavors:
        lay = layout.Layout.for_flavor(chosen, inst.root)
        files = labaddon.survey(lay).characters
        unread = [f.error for f in files if f.error is not None and f.same_as is None]
        assert not unread, unread
        for f in files:
            section = getattr(f.record, "intent", None)
            if isinstance(section, labaddon.Intent):
                seen = True
                print(
                    f.character,
                    section.on,
                    [(s.id, s.presses, s.failures) for s in section.spells][:10],
                )
    assert seen, "no character file holds the intent record yet"
