"""M30-19 (owner request, 2026-12-22): the settings page and the example crew
notes.

Nothing here runs Lua (L3). Two halves, as in test_m30_08_tooltip_colours.py:

1. Source pins on Crew.lua, Core.lua, CombatLog.lua, Diagnostics.lua and
   Settings.lua: the example is a local that is false at load and never
   saved, the lines are drawn by the same `tipDraw` as the real ones, the
   page's boxes call the same functions as the commands, a click does nothing
   in combat, a skipped section is greyed out and never flipped.
2. A model of `onTooltip` and `exampleKind` over a stub client: friendly,
   enemy, a real entry wins, the book off, in combat, secret values, missing
   functions, with the exact lines and colours.

CONSTRUCTED INPUT: every record and line is invented (no real player).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import test_lab_addon as g
import test_m22_04_tooltip_record as rec
import test_m30_08_tooltip_colours as tc

ADDON = g.ADDON
CREW = ADDON / g.CREW_FILE
SETTINGS = ADDON / "Settings.lua"

FRIEND_LINES = [
    ("* CREW * EXAMPLE, not a real record", tc.MAGENTA),
    ("Crew book: You rated good. Battlegrounds: 4 with you, 0 against.", tc.GREEN),
    ("Your note: example, healer who never leaves the flag", tc.CYAN),
    (
        f"Fought 3{rec.TIP_TIMES} · your kills 2, theirs 0 · matches won 4 of 4 (battlehoned, example)",
        tc.ORANGE,
    ),
]
ENEMY_LINES = [
    ("* CREW * EXAMPLE, not a real record", tc.MAGENTA),
    ("Crew book: You rated bad. Battlegrounds: 0 with you, 5 against.", tc.RED),
    ("Your note: example, always goes for the healer", tc.CYAN),
    (
        f"Fought 9{rec.TIP_TIMES} · your kills 1, theirs 6 · matches won 1 of 5 · Nemesis "
        "(battlehoned, example)",
        tc.RED,
    ),
]


def _crew() -> g._Flow:
    return g._Flow(CREW, g._tokens(CREW))


def _settings() -> g._Flow:
    return g._Flow(SETTINGS, g._tokens(SETTINGS))


# ─── 1. source pins ─────────────────────────────────────────────────────────


def test_m30_19_the_example_is_a_local_false_at_load_and_never_saved() -> None:
    flow = _crew()
    rendered = g._render(flow.tokens)
    assert rendered.count("local exampleOn = false") == 1
    # Assigned only in the two switch functions.
    for label in ("exampleTurnOn", "exampleTurnOff"):
        assert rec._text(flow, label).count("exampleOn =") == 1
    assert rendered.count("exampleOn =") == 2 + 1  # the declaration and those two
    # Not written to the book, the desk table or the character table.
    for label in ("exampleKind", "tipExample", "exampleTurnOn", "exampleTurnOff", "tipDraw"):
        body = rec._text(flow, label)
        assert g.BOOK not in body and g.DESK_DB not in body, label
        assert "BattlehonedDB" not in body and "BattlehonedCharDB" not in body, label


def test_m30_19_the_example_text_is_drawn_by_tip_draw_in_the_real_colours() -> None:
    flow = _crew()
    shown = rec._text(flow, "tipExample")
    assert "tipDraw ( EXAMPLE_MARKER , example . text , example . rating" in shown
    assert "GameTooltip" not in shown  # no second drawing code
    assert rec._text(flow, "tipShow").count("tipDraw (") == 1
    rendered = g._render(flow.tokens)
    assert rendered.count("tipDraw (") == 3  # its definition and the two callers
    # The marker says it is an example.
    assert 'local EXAMPLE_MARKER = TIP_MARKER .. " EXAMPLE, not a real record"' in rendered


def test_m30_19_the_example_texts_are_the_pinned_ones() -> None:
    text = CREW.read_text(encoding="utf-8")
    for line, _ in FRIEND_LINES[1:3] + ENEMY_LINES[1:3]:
        assert f'"{line}"' in text, line
    assert (
        'record = "Fought 3" .. TIP_TIMES .. TIP_SEP .. "your kills 2, theirs 0" .. TIP_SEP'
        in (" ".join(text.split()).replace("\n", " "))
        or '"Fought 3"' in text
    )
    for part in ("matches won 4 of 4 (battlehoned, example)", "Nemesis (battlehoned, example)"):
        assert part in text


def test_m30_19_the_hook_installs_for_the_example_without_the_book() -> None:
    flow = _crew()
    assert "if not crewOn ( ) and not exampleOn then return end" in rec._text(flow, "tipHook")
    # The book's own installer is unchanged: on and out of combat only.
    assert g._crew_gated(flow, next(h for h, lab in flow.labels.items() if lab == "hookTooltip"))
    # Turning the example on never turns the book on.
    on = rec._text(flow, "exampleTurnOn")
    assert "BattlehonedCrewDB" not in on and "crewOn" not in on
    assert "if crewBlocked ( ) then" in on  # refused in combat


def test_m30_19_the_example_reads_only_player_enemy_and_friend() -> None:
    body = rec._text(_crew(), "exampleKind")
    assert 'UnitIsPlayer ( "mouseover" )' in body
    assert 'UnitIsEnemy ( "mouseover" , "player" )' in body
    assert 'UnitIsFriend ( "mouseover" , "player" )' in body
    for name in ("UnitName", "UnitGUID", "UnitFullName", "UnitFactionGroup", "UnitClass"):
        assert name not in body
    # Each function tested for first, each answer tested for secret.
    for fn in ("UnitIsPlayer", "UnitIsEnemy", "UnitIsFriend"):
        assert f'type ( {fn} ) ~= "function"' in body
    assert body.count("secret (") >= 3


def test_m30_19_the_slash_command_and_the_page_use_the_same_functions() -> None:
    core = g._render(g._tokens(ADDON / "Core.lua"))
    assert 'string . lower ( key ) == "example" and extra == "" then ns . CrewExample ( )' in core
    crew = _crew()
    toggle = g._render(crew.tokens)
    assert (
        "function ns . CrewExample ( ) if exampleOn then exampleTurnOff ( ) else exampleTurnOn ( ) end end"
        in toggle
    )
    assert (
        "function ns . CrewExampleSwitch ( on ) if on == true then exampleTurnOn ( ) else exampleTurnOff ( ) end end"
        in toggle
    )


def test_m30_19_each_box_calls_the_same_function_as_its_command() -> None:
    page = g._render(g._tokens(SETTINGS))
    assert "ns . CrewBookSwitch ( crewBox : GetChecked ( ) == true )" in page
    assert 'ns . CombatLogBox ( "on" )' in page and 'ns . CombatLogBox ( "off" )' in page
    assert 'ns . ErrorsCommand ( "on" )' in page and 'ns . ErrorsCommand ( "off" )' in page
    assert "ns . CrewExampleSwitch ( exampleBox : GetChecked ( ) == true )" in page
    # The crew box goes through the command, so what the command says, and
    # the book's own rules, are kept; the page never touches the book.
    crew = g._render(_crew().tokens)
    assert (
        'function ns . CrewBookSwitch ( on ) if on == true then ns . CrewCommand ( "crew on" ) '
        'else ns . CrewCommand ( "crew off" ) end end'
    ) in crew
    for name in ("BattlehonedCrewDB", "BattlehonedDB", "BattlehonedCharDB", "BattlehonedDeskDB"):
        assert name not in page
    # The combat-log box runs the slash handler's own function.
    core = g._render(g._tokens(ADDON / "Core.lua"))
    assert 'if change == "on" or change == "off" then combatLogCommand ( change , "" ) end' in core
    assert "combatLogCommand ( key , extra )" in core


def test_m30_19_the_boxes_show_the_true_state_and_save_nothing() -> None:
    page = g._render(g._tokens(SETTINGS))
    for read in (
        "crewBox : SetChecked ( ns . CrewBookIsOn ( ) )",
        'logBox : SetChecked ( log == "on" )',
        'errorsBox : SetChecked ( errs == "on" )',
        "exampleBox : SetChecked ( ns . CrewExampleIsOn ( ) )",
        'panel : SetScript ( "OnShow" , refresh )',
    ):
        assert read in page, read
    assert page.count("refresh ( )") >= 5  # after each click, and once built
    # No event, no saved table, no stored copy of a setting.
    assert "ns . On (" not in page and "RegisterEvent" not in page
    assert "SavedVariables" not in SETTINGS.read_text(encoding="utf-8").replace("-- ", "")


def test_m30_19_a_click_changes_nothing_in_combat() -> None:
    flow = _settings()
    page = g._render(flow.tokens)
    # inCombat: a missing or failing function counts as combat.
    assert (
        'local function inCombat ( ) if type ( InCombatLockdown ) ~= "function" then return true end '
        "local ok , locked = pcall ( InCombatLockdown ) return not ok or locked ~= false end"
    ) in page
    # Every click handler asks first, then acts.
    clicks = page.split(':SetScript ( "OnClick"'.replace(":", " : "))[1:]
    assert len(clicks) == 4
    for click in clicks:
        assert click.lstrip().startswith(", function ( ) if not inCombat ( ) then"), click[:80]
    # The page itself is built out of combat only, and inside pcall.
    assert "if inCombat ( ) then return end pageTried = true" in page
    assert page.rstrip().endswith("pcall ( pageBuild )")


def test_m30_19_a_skipped_section_is_greyed_out_and_never_flipped() -> None:
    page = g._render(g._tokens(SETTINGS))
    assert (
        'if log == "on" or log == "off" then logBox : Enable ( ) else logBox : Disable ( ) end'
        in page
    )
    assert (
        'if errs == "on" or errs == "off" then errorsBox : Enable ( ) else errorsBox : Disable ( ) end'
        in page
    )
    assert "/battlehoned unskip" in SETTINGS.read_text(encoding="utf-8")
    names = {t.text for t in g._tokens(SETTINGS) if t.kind == "name"}
    assert not names & {"skip", "putSkip", "switchOff", "skipCommand", "BattlehonedCharDB"}
    core = g._render(g._tokens(ADDON / "Core.lua"))
    assert 'if section . off then return "skipped" end' in core


def test_m30_19_no_settings_api_means_no_page_and_no_error() -> None:
    flow = _settings()
    body = g._render(flow.tokens)
    # Every function is tested for before the page is built, and a missing
    # list builds nothing.
    order = [
        'type ( CreateFrame ) ~= "function" then return end',
        'type ( Settings . RegisterCanvasLayoutCategory ) == "function"',
        'type ( InterfaceOptions_AddCategory ) ~= "function" then return end',
    ]
    assert all(part in body for part in order)
    assert body.index(order[0]) < body.index("local panel = CreateFrame")
    assert body.index(order[2]) < body.index("local panel = CreateFrame")
    assert "if modern then" in body


# ─── 2. the model ───────────────────────────────────────────────────────────


@dataclass
class Unit:
    """The mouseover unit: what the stub client answers."""

    player: Any = True
    enemy: Any = False
    friend: Any = False


@dataclass
class World:
    book_on: bool = False
    combat: bool = False
    example: bool = False
    fns: dict[str, bool] = field(
        default_factory=lambda: {"UnitIsPlayer": True, "UnitIsEnemy": True, "UnitIsFriend": True}
    )
    unit: Unit = field(default_factory=Unit)
    real: list[tc.Line] = field(default_factory=list)  # what tipShow would draw


class Secret:
    """A secret value: any test of it is refused (the model asks first)."""


def _secret(v: object) -> bool:
    return isinstance(v, Secret)


def example_kind(w: World) -> str | None:
    """`exampleKind`, line for line."""
    if not w.example or w.combat:
        return None
    if not all(w.fns.values()):
        return None
    if _secret(w.unit.player) or w.unit.player is not True:
        return None
    if _secret(w.unit.enemy) or _secret(w.unit.friend):
        return None
    if w.unit.enemy is True:
        return "enemy"
    if w.unit.friend is True:
        return "friend"
    return None


def on_tooltip(w: World) -> list[tc.Line]:
    """`onTooltip`: the real lines win; otherwise the example, if it is on."""
    if not w.book_on and not w.example:
        return []
    if w.combat:
        return []
    drawn: list[tc.Line] = []
    if w.book_on:
        drawn = list(w.real)
    if not drawn and w.example:
        kind = example_kind(w)
        if kind == "friend":
            drawn = list(FRIEND_LINES)
        elif kind == "enemy":
            drawn = list(ENEMY_LINES)
    return drawn


def test_m30_19_a_friendly_player_gets_the_good_example() -> None:
    w = World(example=True, unit=Unit(friend=True))
    assert on_tooltip(w) == FRIEND_LINES


def test_m30_19_an_enemy_player_gets_the_bad_example_with_nemesis_in_red() -> None:
    w = World(example=True, unit=Unit(enemy=True))
    lines = on_tooltip(w)
    assert lines == ENEMY_LINES
    assert "Nemesis" in lines[-1][0] and lines[-1][1] == tc.RED


def test_m30_19_a_real_entry_keeps_its_real_lines() -> None:
    real = [("* CREW *", tc.MAGENTA), ("Your note: mine", tc.CYAN)]
    w = World(book_on=True, example=True, unit=Unit(friend=True), real=real)
    assert on_tooltip(w) == real


def test_m30_19_the_example_is_off_by_default_and_after_a_reload() -> None:
    # A fresh session: the local is false, whatever was on before.
    fresh = World(unit=Unit(friend=True))
    assert fresh.example is False and on_tooltip(fresh) == []


def test_m30_19_it_works_with_the_book_off() -> None:
    w = World(book_on=False, example=True, unit=Unit(enemy=True))
    assert on_tooltip(w) == ENEMY_LINES


def test_m30_19_in_combat_it_stays_quiet() -> None:
    w = World(example=True, combat=True, unit=Unit(friend=True))
    assert on_tooltip(w) == []


def test_m30_19_secret_values_and_missing_functions_give_no_lines() -> None:
    for unit in (
        Unit(player=Secret(), friend=True),
        Unit(enemy=Secret()),
        Unit(friend=Secret()),
        Unit(player=False, friend=True),
        Unit(),  # neither friend nor enemy
    ):
        assert on_tooltip(World(example=True, unit=unit)) == [], unit
    for missing in ("UnitIsPlayer", "UnitIsEnemy", "UnitIsFriend"):
        w = World(example=True, unit=Unit(friend=True))
        w.fns[missing] = False
        assert on_tooltip(w) == [], missing


def test_m30_19_nothing_changes_in_the_saved_variables() -> None:
    """The model draws from constants and mutates nothing it was handed."""
    w = World(example=True, unit=Unit(friend=True))
    before = (w.book_on, w.combat, w.example, dict(w.fns), list(w.real))
    on_tooltip(w)
    assert before == (w.book_on, w.combat, w.example, dict(w.fns), list(w.real))
