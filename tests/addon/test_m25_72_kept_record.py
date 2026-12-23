"""M25-72: a short session keeps the last good record.

Source scans of the real addon; nothing here runs Lua (L3). The owner's run
on 71542 (2026-12-21): a session of about 9 s ended before the first pass,
the pass at logout read every on-world section as the client answered
nothing, and ns.Write replaced the whole earlier record. Each pin below is
one of the rules; each constructed edit of the real source must fail for its
own rule's reason. No name here is the owner's.
"""

from __future__ import annotations

from pathlib import Path

import test_lab_addon as g

CORE = g.ADDON / "Core.lua"

# The record to write for a section: none once a pass gathered it this
# session or it is switched off (a normal pass, even an empty one, wins; a
# skipped section keeps its owner reason), else the one kept at load.
KEPT_FOR = (
    "function keptFor ( section ) if section . gathered or section . off then return nil end "
    "return keptRecords [ section . key ] end"
)
# Write: the kept record first, then the session's, then the reason.
WRITE_PICK = (
    "else local keep = keptFor ( section ) "
    "record = keep and keep . record or ns . state [ section . key ] "
    'or ns . Absent ( section . not_gathered or "not gathered this session" )'
)
# The eligibility test of loadKept, whole: a section with a gather that is
# on the world, has no carry and is not off; a record of this schema with a
# time of its own, no reason, nothing blocked, and (identity) its again field.
ELIGIBLE = (
    "if section . on_world and section . gather and not section . carry and not section . off then"
)
USABLE = (
    'local usable = entry ~= nil and type ( record ) == "table" and record . absent == nil '
    "and record . blocked == nil and ( section . again_without == nil "
    "or record [ section . again_without ] ~= nil )"
)
SCHEMA_GUARD = 'if type ( saved ) ~= "table" or saved . schema ~= ns . SCHEMA then return end'
# The earlier session's own counts are not this session's.
CLEARED = ("record . events_unregistered = nil", "record . events_received = nil")
# The kept entry of `gathered`: the earlier time, and the marks it had.
KEPT_ENTRY = (
    "section = ns . String ( section . key ) , at = keep . at , kept = true , "
    "build = keep . build , at_logout = keep . at_logout , "
    "again_at_logout = keep . again_at_logout"
)


def kept_problems(path: Path) -> list[str]:
    flow = g._Flow(path, g._tokens(path))
    rendered = g._render(flow.tokens)
    load = g._body(flow, "loadKept")
    problems: list[str] = []
    if g._body(flow, "keptFor") != KEPT_FOR:
        problems.append("keptFor is not the pinned one: a gathered or off section may be kept")
    if WRITE_PICK not in g._body(flow, "ns.Write"):
        problems.append("ns.Write does not put the kept record before the session's own")
    if rendered.count("keptFor (") != 3:  # its definition, Write and gatheredList
        problems.append("keptFor is used other than by ns.Write and gatheredList")
    if SCHEMA_GUARD not in load:
        problems.append("loadKept does not refuse a file of another schema")
    if ELIGIBLE not in load:
        problems.append("loadKept does not limit kept sections to on-world ones with a gather")
    if USABLE not in load:
        problems.append("loadKept does not refuse an absent, blocked or incomplete record")
    for clear in CLEARED:
        if clear not in load:
            problems.append(f"loadKept does not clear {clear.split('.')[1].split(' ')[0]}")
    if rendered.count("keptRecords [ section . key ] = {") != 1:
        problems.append("keptRecords is set other than by loadKept")
    if KEPT_ENTRY not in g._body(flow, "gatheredList"):
        problems.append("`gathered` does not mark a kept section with its earlier time")
    # A kept record never counts as gathered: heavy sections and the logout
    # pass look at ns.state and `gathered` only.
    if "ns . state [ section . key ] = " in load or "section . gathered = " in load:
        problems.append("loadKept stores into the session's state or marks a section gathered")
    if "keptRecords [ section . key ]" not in g._body(flow, "gatherAtLogout"):
        problems.append("the logout pass does not leave a kept section unread")
    if "loadKept ( BattlehonedCharDB )" not in g._body(flow, 'ns.On("ADDON_LOADED")'):
        problems.append("loadKept is not run at ADDON_LOADED")
    return problems


def test_m25_72_the_kept_record_rules_are_pinned() -> None:
    assert kept_problems(CORE) == []


def test_m25_72_a_heavy_section_is_still_gathered_on_entering_the_world() -> None:
    """The heavy test reads the session's state, which a kept record never
    enters."""
    flow = g._core()
    assert (
        "if section . on_world and not section . off and not ( section . heavy "
        "and ns . state [ section . key ] ) then section . dirty = true end"
    ) in g._body(flow, 'ns.On("PLAYER_ENTERING_WORLD")')


def test_m25_72_logout_in_combat_still_gathers_nothing_and_writes_the_kept_record() -> None:
    flow = g._core()
    handler = g._body(flow, 'ns.On("PLAYER_LOGOUT")')
    assert 'if not inCombat then gatherAtLogout ( ) end ns . Write ( "logout" )' in handler


EDITS: dict[str, tuple[list[tuple[str, str]], str]] = {
    "a gathered section may be replaced by the kept record": (
        [("    if section.gathered or section.off then\n", "    if section.off then\n")],
        "keptFor is not the pinned one",
    ),
    "emptiness decides": (
        [
            (
                "    if section.gathered or section.off then\n",
                "    if section.off or (section.gathered and next(ns.state[section.key]) ~= nil) then\n",
            )
        ],
        "keptFor is not the pinned one",
    ),
    "a switched-off section is carried": (
        [("    if section.gathered or section.off then\n", "    if section.gathered then\n")],
        "keptFor is not the pinned one",
    ),
    "the session's record comes first": (
        [
            (
                "            record = keep and keep.record\n                or ns.state[section.key]\n",
                "            record = ns.state[section.key]\n                or keep and keep.record\n",
            )
        ],
        "before the session's own",
    ),
    "a customization carry is kept": (
        [("section.gather and not section.carry and", "section.gather and")],
        "on-world ones with a gather",
    ),
    "an absent record is kept": (
        [("                and record.absent == nil\n", "")],
        "absent, blocked or incomplete",
    ),
    "a record of another schema is kept": (
        [(" or saved.schema ~= ns.SCHEMA then", " then")],
        "another schema",
    ),
    "stale counts are carried": (
        [("                record.events_received = nil\n", "")],
        "does not clear",
    ),
    "the logout pass reads a kept section": (
        [(" and not keptRecords[section.key] then", " then")],
        "leave a kept section unread",
    ),
    "a kept section has the session's time": (
        [("                at = keep.at,\n", "                at = ns.Number(time()),\n")],
        "earlier time",
    ),
    "a kept record fills the session's state": (
        [
            (
                "                keptRecords[section.key] = {",
                "                ns.state[section.key] = record\n                keptRecords[section.key] = {",
            )
        ],
        "session's state",
    ),
}


def _edited(tmp_path: Path, edits: list[tuple[str, str]]) -> Path:
    text = CORE.read_text(encoding="utf-8")
    for old, new in edits:
        assert text.count(old) >= 1, old
        text = text.replace(old, new, 1)
    out = tmp_path / "Core.lua"
    out.write_text(text, encoding="utf-8")
    return out


def test_m25_72_each_rule_fails_its_own_edit(tmp_path: Path) -> None:
    for name, (edits, word) in EDITS.items():
        found = kept_problems(_edited(tmp_path, edits))
        assert any(word in problem for problem in found), (name, found)
