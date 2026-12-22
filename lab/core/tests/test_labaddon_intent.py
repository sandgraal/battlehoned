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

# What Intent.lua writes, constructed: a spell that fails often, one with too
# few attempts, one that rarely fails, Fear (what a macro casts), and a spell
# whose saved reason holds a C1 control character.
INTENT_CONSTRUCTED = """["intent"] = {
["on"] = true,
["since"] = 1765000000,
["secret"] = 2,
["dropped"] = 0,
["missed"] = 4,
["spells"] = {
{
["id"] = 172,
["attempts"] = 40,
["successes"] = 28,
["refused"] = 9,
["interrupted"] = 3,
["last"] = 1765000900,
["reasons"] = {
{
["text"] = "Out of range.",
["type"] = 267,
["count"] = 6,
},
{
["text"] = "no reason given",
["type"] = 0,
["count"] = 3,
},
},
},
{
["id"] = 980,
["attempts"] = 6,
["successes"] = 4,
["refused"] = 2,
["interrupted"] = 0,
["reasons"] = {
{
["text"] = "other reason",
["type"] = 5,
["count"] = 2,
},
},
},
{
["id"] = 707,
["attempts"] = 60,
["successes"] = 59,
["refused"] = 1,
["interrupted"] = 0,
["reasons"] = {
{
["text"] = "Out of range.",
["type"] = 267,
["count"] = 1,
},
},
},
{
["id"] = 5782,
["attempts"] = 25,
["successes"] = 25,
["refused"] = 0,
["interrupted"] = 0,
["reasons"] = {
},
},
{
["id"] = 348,
["attempts"] = 3,
["successes"] = 1,
["refused"] = 2,
["interrupted"] = 0,
["reasons"] = {
{
["text"] = "bad\u0085text",
["type"] = 0,
["count"] = 1,
},
{
["text"] = "Out of range.",
["type"] = 267,
["count"] = 1,
},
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


def holds(
    spell: int, name: str, kind: str = "spell", sub_type: str | None = "spell"
) -> keymap.Holds:
    return keymap.Holds(type=kind, id=spell, sub_type=sub_type, name=name, subtext=None)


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
    row("6", "ACTIONBUTTON6", holds(2, "Fear", kind="macro", sub_type=None)),
    row("7", "ACTIONBUTTON7", holds(9, "Pet attack", kind="petaction", sub_type=None)),
]


# ─── the reader ──────────────────────────────────────────────────────────────


def test_the_real_capture_has_no_intent_and_reads_as_before() -> None:
    assert base.parse(base.REAL_FILE.read_bytes()).intent is None


def test_constructed_intent_reads() -> None:
    section = intent_of(base.spliced(INTENT_CONSTRUCTED))
    assert section is not None and section.on and section.since == 1765000000
    assert (section.secret, section.missed) == (2, 4)
    assert [(s.id, s.attempts, s.refused, s.interrupted) for s in section.spells[:3]] == [
        (172, 40, 9, 3),
        (980, 6, 2, 0),
        (707, 60, 1, 0),
    ]
    assert [(r.text, r.type, r.count) for r in section.spells[0].reasons] == [
        ("Out of range.", 267, 6),
        ("no reason given", 0, 3),
    ]


def test_constructed_a_reason_with_a_c1_control_is_dropped_not_the_record() -> None:
    """The addon's text filter and the reader's agree (U+0080 to U+009F); a bad
    reason is dropped on its own."""
    section = intent_of(base.spliced(INTENT_CONSTRUCTED))
    assert section is not None
    bad = next(s for s in section.spells if s.id == 348)
    assert [r.text for r in bad.reasons] == ["Out of range."]
    assert bad.refused == 2


def test_constructed_a_switched_off_intent_with_counts_reads() -> None:
    off = INTENT_CONSTRUCTED.replace('["on"] = true', '["on"] = false')
    section = intent_of(base.spliced(off))
    assert section is not None and section.on is False and len(section.spells) == 5


def test_constructed_a_skipped_section_reads_absent() -> None:
    skipped = '["intent"] = {\n["absent"] = "switched off by the owner",\n},\n'
    assert isinstance(base.parse(base.spliced(skipped)).intent, labaddon.AbsentSection)


@pytest.mark.parametrize(
    "edit",
    [
        ('["attempts"] = 40', '["attempts"] = 41'),  # not successes plus refused plus interrupted
        ('["count"] = 6', '["count"] = 99'),  # reasons count more refusals than there were
        ('["id"] = 707', '["id"] = 172'),  # a spell listed twice
        ('["id"] = 172', '["id"] = 0'),  # not a spell id
        ('["refused"] = 9', '["refused"] = -1'),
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


# ─── the words ───────────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("figures", "state", "text"),
    [
        (
            (40, 28, 9, 3, "Out of range."),
            "failing",
            "Fails 22% of the time: 9 of 40 attempts the game reported were refused; "
            "3 interrupted (Out of range.)",
        ),
        (
            (6, 4, 2, 0, "other reason"),
            "few",
            "2 of 6 attempts the game reported were refused (too few attempts to give a rate) "
            "(other reason)",
        ),
        (
            (60, 59, 1, 0, "Out of range."),
            "fine",
            "Rarely fails: 1 of 60 attempts the game reported was refused (Out of range.)",
        ),
        ((25, 25, 0, 0, None), "fine", "No refusals in 25 attempts the game reported"),
        (
            (20, 19, 1, 0, None),
            "failing",
            "Fails 5% of the time: 1 of 20 attempts the game reported was refused",
        ),
        (
            (19, 0, 19, 0, None),
            "few",
            "19 of 19 attempts the game reported were refused (too few attempts to give a rate)",
        ),
    ],
)
def test_one_rule_gives_the_state_and_the_words(
    figures: tuple[int, int, int, int, str | None], state: str, text: str
) -> None:
    got_state, share, line = intentlog.words(*figures)
    assert (got_state, line) == (state, text)
    assert (share is None) == (state == "few")


def test_the_threshold_is_the_one_in_the_plan() -> None:
    plan = Path(__file__).resolve().parents[3].joinpath("docs", "LAB_PLAN.md").read_text("utf-8")
    assert f"`intentlog.MIN_ATTEMPTS` ({intentlog.MIN_ATTEMPTS})" in plan
    assert f"{round(intentlog.FAILING_FROM * 100)}%" in plan


# ─── the join to keys ────────────────────────────────────────────────────────


def test_constructed_each_key_gets_its_spell_s_counts() -> None:
    record = base.parse(base.spliced(INTENT_CONSTRUCTED))
    summary = intentlog.summarize(record, KEYS)
    assert summary is not None and summary.switch == "on"
    by_id = {s.spell_id: s for s in summary.spells}
    assert by_id[172].state == "failing" and by_id[172].top_reason == "Out of range."
    assert by_id[980].refused_share is None and by_id[980].state == "few"
    assert by_id[707].state == "fine"
    assert by_id[172].spell_name == "Corruption"
    by_key = {k.key: k for k in summary.keys}
    assert by_key["1"].spells == [172] and by_key["1"].why_none is None
    # A spell never counted says why; a key holding nothing gets no row.
    assert by_key["4"].spells == [] and "another rank" in (by_key["4"].why_none or "")
    assert "5" not in by_key
    assert "pet" in (by_key["7"].why_none or "")
    assert summary.minimum_attempts == intentlog.MIN_ATTEMPTS == 20
    assert summary.scope_note == intentlog.SCOPE_NOTE
    assert summary.missed == 4 and summary.secret == 2 and summary.dropped == 0
    assert summary.limits is not None and "4 events were not kept" in summary.limits
    assert "as of your last logout or /reload, counted since 2025-12-06" in summary.status


def test_constructed_a_macro_key_shows_the_spells_its_body_casts() -> None:
    record = base.parse(base.spliced(INTENT_CONSTRUCTED))
    summary = intentlog.summarize(record, KEYS)
    assert summary is not None
    by_key = {k.key: k for k in summary.keys}
    assert by_key["6"].via == "macro" and by_key["6"].spells == [5782]
    assert next(s for s in summary.spells if s.spell_id == 5782).spell_name == "Fear"
    # A macro naming nothing counted says so.
    other = intentlog.summarize(record, [row("8", "ACTIONBUTTON8", holds(1, "x", "macro", None))])
    assert other is not None and "macro" in (other.keys[0].why_none or "")


def test_constructed_a_spell_on_two_keys_shows_the_same_figures_beside_both() -> None:
    record = base.parse(base.spliced(INTENT_CONSTRUCTED))
    twice = [*KEYS, row("SHIFT-1", "ACTIONBUTTON6", holds(172, "Corruption"))]
    summary = intentlog.summarize(record, twice)
    assert summary is not None
    assert [k.spells for k in summary.keys if k.key in {"1", "SHIFT-1"}] == [[172], [172]]


def test_constructed_keys_with_no_intent_section_are_never_on_and_the_line_is_for_the_notes() -> (
    None
):
    record = base.parse(base.REAL_FILE.read_bytes())
    summary = intentlog.summarize(record, KEYS)
    assert summary is not None and summary.switch == "never"
    assert (summary.spells == [] and summary.keys == []) or all(
        k.spells == [] for k in summary.keys
    )
    assert "/wowlab intent on" in summary.how_to_turn_on
    assert intentlog.lines(summary) == []


def test_switched_on_with_nothing_counted_yet_is_on_not_never_constructed() -> None:
    empty = '["intent"] = {\n["on"] = true,\n["since"] = 1765000000,\n["spells"] = {\n},\n},\n'
    summary = intentlog.summarize(base.parse(base.spliced(empty)), KEYS)
    assert summary is not None and summary.switch == "on"


def test_switched_off_with_no_counts_is_never_constructed() -> None:
    off = '["intent"] = {\n["on"] = false,\n["spells"] = {\n},\n},\n'
    summary = intentlog.summarize(base.parse(base.spliced(off)), KEYS)
    assert summary is not None and summary.switch == "never"


def test_constructed_dormant_is_the_client_not_being_asked_and_never_off() -> None:
    dormant = (
        '["intent"] = {\n["on"] = true,\n["dormant"] = "the client has no CreateFrame",\n'
        '["spells"] = {\n},\n},\n'
    )
    summary = intentlog.summarize(base.parse(base.spliced(dormant)), KEYS)
    assert summary is not None and summary.switch == "dormant"
    assert "could not be asked" in summary.status and "off" not in summary.status.split(":")[0]


def test_no_record_gives_no_summary() -> None:
    assert intentlog.summarize(None, KEYS) is None


def test_constructed_the_lines_of_the_text_form() -> None:
    summary = intentlog.summarize(base.parse(base.spliced(INTENT_CONSTRUCTED)), KEYS)
    assert summary is not None
    out = intentlog.lines(summary)
    assert out[0].startswith("Cast intent is on: as of your last logout or /reload")
    assert out[1].startswith("4 events were not kept")
    assert any(line.startswith("  Corruption: Fails 22% of the time") for line in out)


# ─── wowlab char binds ───────────────────────────────────────────────────────


def test_constructed_char_binds_json_carries_intent(
    flavor: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("WOWLAB_NO_COLOR", "1")
    base.put(flavor, base.spliced(INTENT_CONSTRUCTED))
    body = json.loads(base.run("char", "binds", "--json").stdout)
    assert body["intent"]["switch"] == "on"
    assert {s["spell_id"] for s in body["intent"]["spells"]} >= {172, 980, 707}
    text = base.run("char", "binds").stdout
    assert "Cast intent is on: as of your last logout or /reload" in text
    assert "Fails 22% of the time: 9 of 40 attempts the game reported were refused" in text


def test_char_binds_never_on_says_nothing_until_asked_for_notes(flavor: Path) -> None:
    base.put(flavor, base.REAL_FILE.read_bytes())
    body = json.loads(base.run("char", "binds", "--json").stdout)
    assert body["intent"]["switch"] == "never"
    assert "/wowlab intent on" in body["intent"]["how_to_turn_on"]
    assert "/wowlab intent on" not in base.run("char", "binds").stdout
    assert "/wowlab intent on" in base.run("char", "binds", "--notes").stdout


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
