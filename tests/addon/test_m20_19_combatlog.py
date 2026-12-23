"""M20-19: the combat-log switch (CombatLog.lua; ADR-0026, note of 2026-11-22).

Nothing here runs Lua (L3). Two halves:

1. Source pins. The functions that decide what happens to the log are pinned
   token for token (the rule itself, `run`, `resume` and `want`, as text; the
   rest by the SHA-256 of their rendered tokens), with Core.lua's timer and
   slash branch. Any edit to one of them fails here until the pin, and the
   model below, are changed with it.
2. A stub client. `Switch` is a line-for-line Python model of the pinned
   functions; `Client` stands in for the game (the log's state, the place,
   combat, the timers, Core.lua's out-of-combat rule for a timer). Each
   scenario the ticket names is played through the model: login in the
   world, zoning into an instance, a group turning into a raid, idling,
   combat resuming, a log already on, the call missing, and the rest.

M30-08: the log is on in every kind of instance (a dungeon and a raid
too), a raid group outside an instance still turns it off (the owner's rule
of 2026-11-22; every instance logs whatever the group), and the section
keeps the encounter events' list (`bosses`); the model plays those too.

The model proves the rule as pinned; whether the real client behaves as the
stub does (LoggingCombat for addons, its answer with no argument, the log
across /reload) is not yet confirmed, and the README and §21.3 say so.
"""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass, field
from pathlib import Path

import pytest
import test_lab_addon as g

COMBATLOG = g.ADDON / "CombatLog.lua"
CORE = g.ADDON / "Core.lua"

# ─── 1. pins ────────────────────────────────────────────────────────────────

# The rule, as text. M22-15, M30-08: on in any instance, where the idle time
# leaves it as it is; off in a raid group outside an instance (the owner's rule
# of 2026-11-22); in the open world on, off by the idle time.
WANT = (
    'function want ( trigger , where ) if where == "raid group" then return "off" end '
    'if where ~= "world" then '
    'if trigger == "idle" then return nil end return "on" end '
    'if trigger == "idle" then return "off" end if idled then return nil end return "on" end'
)
# In combat the only thing that reaches the client: a log the addon turned off
# for idling goes back on.
RESUME = (
    "function resume ( ) if not idled or handsOff then return end "
    "local on = logState ( ) if on == false then turnOn ( WHY_COMBAT ) "
    "elseif on == true then idled = false logOn = true end end"
)
RUN = (
    'function run ( trigger ) if trigger == "arrive" then idled = false '
    "arrivedAt = ns . Number ( time ( ) ) waiting = true "
    "if ns . Wake ( KEY , FIRST_DELAY , ENTER_EVENT ) then return end "
    'trigger = "start" end '
    'if trigger == "start" then started = true trigger = "enter" end '
    'if trigger == "calm" and not started and arrivedAt then '
    "local now = ns . Number ( time ( ) ) "
    "if now and now - arrivedAt >= FIRST_DELAY then started = true end end "
    "if not started then return end "
    'if trigger == "combat" then fighting = true active = ns . Number ( time ( ) ) resume ( ) '
    'elseif trigger == "calm" then fighting = false active = ns . Number ( time ( ) ) '
    'if waiting then waiting = false check ( "enter" ) end '
    "if retry then retry = false resume ( ) end "
    "if mine then armIdle ( ) end "
    'elseif trigger == "enter" then '
    "if fighting or inCombatNow ( ) then waiting = true else waiting = false "
    'check ( "enter" ) end '
    'elseif trigger == "idle" then local now = ns . Number ( time ( ) ) '
    "if fighting or not now or not active then return end "
    'if now - active >= idleMinutes * 60 then check ( "idle" ) '
    "elseif mine then armIdle ( ) end end end"
)
# The rest of what decides, by the SHA-256 of the rendered body. A change to
# one is a change to the model below: update both. M30-08: and the boss list's
# functions (`plain` to `noteBoss`), which the model's `note_boss` follows.
HASHED = {
    "check": "48c3ef998e7ce7b0115ef2ae748e67916b799a841cefafeb2c0c93ba28be792c",
    "turn": "f073007f681316f650e3cb30bf525da395e24805c5fd5767034c414db287fad3",
    "turnOn": "dfd05bf7fd1672fa8342d26b20dd1f5e00bef9ec12ed5fd9cb725f0513aedb12",
    "noted": "0e36c3a46268186517e100c77a6054ab15d24825a3db671dea83b79aaf47b5d1",
    "logState": "a63ff61238d5f4feb0384c777fd9fcae2080af2294d5fc7c9f9264caadf28931",
    "place": "4a904d5e4ca15d6373035ca72c7f78b2720bcabeae1eeb9bab18f7b4956d29a5",
    "inCombatNow": "7c30f6318c8fef757bc9fed6bd633d0d1bda542e749857a59bcfdfc629f82765",
    "readBack": "c395625d632dbaf2c51fb333674df6649a080205b92093dda2814e907f99f589",
    "record": "7604f342294a57b5775e85c0e65f4803fe52a1a0bbcf929e2abdd336dc6b1cb1",
    "gather": "00a30a8a6552707044ab293ece5f96df34817886b6c589608df679e2d9e5c085",
    "armIdle": "ef39d1fbe133b8ad1c63cc31107b705340ce70f4e03f2518420d909d34913fc5",
    "sayOnce": "5b67ebe8cec0ab4c95bc1b282db6c833fe7a44351c69088eb1fe86dfc3b02f56",
    "plain": "9d572ee1c709cdceeb65585644d5b931df983a142e900a1f203bee78c3a5996b",
    "cleanBoss": "f86ef0ac5797c56497ff6ddc1fb68b667c27fba0147b1ceb2ac26276ba18a0ab",
    "cleanBosses": "99c0190d9895de024151d75ae9987aab515a738aa408f6400ef9a19419a1c468",
    "takes": "a3fc6027cb0230906ec020fd8c3dcb39d4013090b92ff22d4272679fe0ffa5aa",
    "latestBoss": "c6074814ad21647e315cca0609a0a8fcdd74d617bf86c7257772a9bae777e3c0",
    "noteBoss": "4e1b83796dbc309b1e8536c90f9225423cd028916c1d26f5841acdadc1277487",
}
CORE_WAKE = (
    "function wake ( key , event ) local section = sectionByKey ( key ) "
    "if section and section . immediate and not inCombat then gather ( section , event ) end end"
)
CORE_NS_WAKE = (
    "function ns . Wake ( key , seconds , event ) if not timerAfter or type ( seconds ) ~= "
    '"number" or type ( event ) ~= "string" then return false end '
    "timerAfter ( seconds , function ( ) wake ( key , event ) end ) return true end"
)
TRIGGERS = (
    'local TRIGGERS = { PLAYER_ENTERING_WORLD = "arrive" , BATTLEHONED_COMBATLOG_ENTER = "start" , '
    'ZONE_CHANGED_NEW_AREA = "enter" , GROUP_ROSTER_UPDATE = "enter" , '
    'PLAYER_REGEN_DISABLED = "combat" , PLAYER_REGEN_ENABLED = "calm" , '
    'BATTLEHONED_COMBATLOG_IDLE = "idle" , }'
)
EVENTS = (
    "PLAYER_ENTERING_WORLD",
    "ZONE_CHANGED_NEW_AREA",
    "GROUP_ROSTER_UPDATE",
    "PLAYER_REGEN_DISABLED",
    "PLAYER_REGEN_ENABLED",
    "ENCOUNTER_START",
    "ENCOUNTER_END",
    "BOSS_KILL",
)


def _flow(path: Path) -> g._Flow:
    return g._Flow(path, g._tokens(path))


def _sha(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def combatlog_pin_problems(path: Path = COMBATLOG) -> list[str]:
    """Why CombatLog.lua (or an edited copy) is not the pinned switch."""
    flow = _flow(path)
    rendered = g._render(flow.tokens)
    problems = []
    for label, pin in (("want", WANT), ("resume", RESUME), ("run", RUN)):
        if g._body(flow, label) != pin:
            problems.append(f"{label} is not the pinned one")
    for label, digest in HASHED.items():
        if _sha(g._body(flow, label)) != digest:
            problems.append(f"{label} is not the pinned one (update the model with the pin)")
    if TRIGGERS not in rendered:
        problems.append("the events' triggers are not the pinned ones")
    for name, value in (("IDLE_MINUTES", "10"), ("FIRST_DELAY", "15")):
        if rendered.count(f"local {name} = {value}") != 1:
            problems.append(f"{name} is not {value}")
    # LoggingCombat is called in three places only: logState, turn's switch
    # and the existence test in gather.
    named = [t for t in flow.tokens if t.kind == "name" and t.text == "LoggingCombat"]
    if len(named) != 3:
        problems.append("LoggingCombat is reached other than by logState, turn and the gather")
    return problems


def test_m20_19_the_switch_is_the_pinned_one() -> None:
    assert combatlog_pin_problems() == []


def test_m20_19_constructed_edits_fail_the_pins(tmp_path: Path) -> None:
    """Constructed: an edit to the rule, to the in-combat path, to the switch
    call or to the idle default fails the pins."""
    real = COMBATLOG.read_text(encoding="utf-8")
    edits = [
        ('        return "off"\n', '        return "on"\n'),
        ("        resume()\n", '        resume()\n        check("enter")\n'),
        ("local IDLE_MINUTES = 10\n", "local IDLE_MINUTES = 1\n"),
        ("    pcall(LoggingCombat, on)\n", "    pcall(LoggingCombat, true)\n"),
        ('        idled = trigger == "idle"\n', "        idled = true\n"),
        ("    if told[name] then\n", "    if false then\n"),
    ]
    for n, (old, new) in enumerate(edits):
        assert old in real, old
        edited = tmp_path / f"CombatLog-{n}.lua"
        edited.write_text(real.replace(old, new, 1), encoding="utf-8")
        assert combatlog_pin_problems(edited), old


def test_m20_19_core_wake_and_slash_branch() -> None:
    flow = _flow(CORE)
    assert g._body(flow, "wake") == CORE_WAKE
    assert g._body(flow, "ns.Wake") == CORE_NS_WAKE
    slash = g._body(flow, "BATTLEHONED")
    assert 'elseif command == "combatlog" then' in slash
    assert "combatLogCommand ( key , extra )" in slash
    command = g._body(flow, "combatLogCommand")
    # On and off pause and resume the switch in its own record; a section
    # switched off with /battlehoned skip stays off until unskip.
    assert 'ns . CombatLogSwitch ( word == "on" )' in command
    assert (
        'if word == "on" then wake ( "combatlog" , "BATTLEHONED_COMBATLOG_ENTER" ) end' in command
    )
    assert "skipCommand" not in command
    assert 'if section . off and word ~= "" then' in command


def test_m20_19_section_spec() -> None:
    text = COMBATLOG.read_text(encoding="utf-8")
    spec = text[text.index("ns.Section({") :]
    for event in EVENTS:
        assert f'"{event}"' in spec, event
    assert "immediate = true" in spec
    assert "on_world" not in spec  # never gathered by a pass, /battlehoned save or logout
    assert g._keys_in(COMBATLOG) == ["combatlog"]


# ─── 2. the stub client and the model ───────────────────────────────────────

IDLE_MINUTES = 10
FIRST_DELAY = 15
WHY_WORLD = "open world"
WHY_COMBAT = "combat in the open world"
WHY_INSTANCE = "entered an instance"  # M30-08: now the reason for "on" in any other kind
WHY_DUNGEON = "entered a dungeon"
WHY_RAID_INSTANCE = "entered a raid"
WHY_RAID = "in a raid group"  # off in a raid group outside an instance
WHY_IDLE = "no combat for the idle time"
WHY_BATTLEGROUND = "entered a battleground"  # M22-15
WHY_ARENA = "entered an arena"
# IsInInstance's second answer, as the switch reads it (M22-15, M30-08).
INSTANCE_PLACES = {
    "pvp": "battleground",
    "arena": "arena match",
    "party": "dungeon",
    "raid": "raid instance",
}
WHY_ON = {
    "world": WHY_WORLD,
    "battleground": WHY_BATTLEGROUND,
    "arena match": WHY_ARENA,
    "dungeon": WHY_DUNGEON,
    "raid instance": WHY_RAID_INSTANCE,
    "instance": WHY_INSTANCE,
}
MAX_BOSSES = 40
BOSS_NAME_MAX = 128
BOSS_KILL_END_SECONDS = 60
BOSS_OPEN_SECONDS = 1800
BOSS_EVENTS = {"ENCOUNTER_START": "start", "ENCOUNTER_END": "end", "BOSS_KILL": "kill"}
TRIGGER = {
    "PLAYER_ENTERING_WORLD": "arrive",
    "BATTLEHONED_COMBATLOG_ENTER": "start",
    "ZONE_CHANGED_NEW_AREA": "enter",
    "GROUP_ROSTER_UPDATE": "enter",
    "PLAYER_REGEN_DISABLED": "combat",
    "PLAYER_REGEN_ENABLED": "calm",
    "BATTLEHONED_COMBATLOG_IDLE": "idle",
}


class Secret:
    """A value the client marks secret (issecretvalue answers true); the
    addon may not read it."""


@dataclass
class Client:
    """The game, as the switch sees it. `log` is the combat log's state;
    `answers` False makes LoggingCombat() say neither true nor false;
    `obeys` False leaves the log as it is when asked to switch it. M21-11:
    `has_is_logging` gives the client C_ChatInfo.IsLoggingCombat, which says
    the log's state (`is_logging_answers` False: neither true nor false) and
    `acl_flag`, its advanced flag (None: neither). M22-15: `instance_type`
    is IsInInstance's second answer inside an instance ("pvp" a
    battleground, "arena" an arena, "party" a dungeon, ...)."""

    log: bool = False
    has_logging: bool = True
    answers: bool = True
    obeys: bool = True
    instance: bool = False
    instance_type: str | None = None
    raid: bool = False  # a raid group: off outside an instance, no effect inside one
    has_raid_fn: bool = True  # IsInRaid exists (asked only outside an instance)
    lockdown: bool = False
    acl: str | None = "1"
    has_is_logging: bool = False
    is_logging_answers: bool = True
    acl_flag: bool | None = None
    has_timer: bool = True
    has_secret_test: bool = True  # M30-08: the client's issecretvalue
    now: int = 1_000_000
    core_in_combat: bool = False  # Core.lua's inCombat, from the REGEN events
    timers: list[tuple[int, str]] = field(default_factory=list)
    switch_calls: list[bool] = field(default_factory=list)  # LoggingCombat(on)
    calls_in_combat: list[str] = field(default_factory=list)
    chat: list[str] = field(default_factory=list)

    def call(self, name: str) -> None:
        if self.core_in_combat:
            self.calls_in_combat.append(name)

    def logging_combat(self, on: bool | None = None) -> bool | None:
        self.call("LoggingCombat" if on is None else f"LoggingCombat({str(on).lower()})")
        if on is not None:
            self.switch_calls.append(on)
            if self.obeys:
                self.log = on
        return self.log if self.answers else None

    def is_logging_combat(self) -> tuple[bool | None, bool | None]:
        self.call("IsLoggingCombat")
        return (self.log if self.is_logging_answers else None), self.acl_flag


class Switch:
    """CombatLog.lua's pinned functions, line for line, over a stub client."""

    def __init__(self, client: Client, carried: dict[str, object] | None = None) -> None:
        self.c = client
        self.state: dict[str, object] | None = carried  # ns.state.combatlog
        self.off = False  # section.off (`/battlehoned skip combatlog`)
        self.switches = 0
        self.last_at: int | None = None
        self.last_to: str | None = None
        self.last_why: str | None = None
        self.idle_minutes = IDLE_MINUTES
        self.mine = False
        self.paused = False
        self.loaded = False
        self.started = False
        self.own_seen = False
        self.hands_off = False
        self.dormant: str | None = None
        self.refused_in_combat = 0
        self.retry = False
        self.idled = False
        self.waiting = False
        self.active: int | None = None
        self.idle_timer_at: int | None = None
        self.arrived_at: int | None = None
        self.fighting = False
        self.away = False  # M30-08: the last check was in an instance
        self.bosses: list[dict[str, object]] = []  # M30-08
        self.log_on: bool | None = None
        self.advanced: bool | None = None
        self.state_from: str | None = None  # M21-11
        self.advanced_from: str | None = None  # M21-11
        self.told: set[str] = set()

    # Core.lua --------------------------------------------------------------

    def fire(self, event: str, *payload: object) -> None:
        """The client fires `event`: Core's own combat flag first (Core.lua's
        handlers register before the section's), then the section's
        immediate gather."""
        if event == "PLAYER_REGEN_DISABLED":
            self.c.core_in_combat = True
        elif event == "PLAYER_REGEN_ENABLED":
            self.c.core_in_combat = False
        if not self.off:
            self.gather(event, *payload)

    def wake(self, seconds: float, event: str) -> bool:
        if not self.c.has_timer:
            return False
        self.c.timers.append((self.c.now + int(seconds), event))
        return True

    def advance(self, seconds: int) -> None:
        """Time passes; each timer due runs Core's `wake`, out of combat only."""
        end = self.c.now + seconds
        while True:
            due = sorted(t for t in self.c.timers if t[0] <= end)
            if not due:
                break
            at, event = due[0]
            self.c.timers.remove(due[0])
            self.c.now = at
            if not self.c.core_in_combat and not self.off:
                self.gather(event)
        self.c.now = end

    # CombatLog.lua ---------------------------------------------------------

    def say_once(self, name: str, text: str) -> None:
        if name in self.told:
            return
        self.told.add(name)
        self.c.chat.append(text)

    def read_back(self) -> None:
        held = self.state
        if not isinstance(held, dict) or "absent" in held:
            return
        if isinstance(held.get("idle_minutes"), int):
            self.idle_minutes = held["idle_minutes"]  # type: ignore[assignment]
        was = self.paused
        self.paused = held.get("paused") is True
        if was and not self.paused:
            self.started = True
            self.waiting = True
            self.fighting = self.in_combat_now()
        if self.loaded:
            return
        self.loaded = True
        for key, attr in (
            ("switches", "switches"),
            ("last_at", "last_at"),
            ("last_to", "last_to"),
            ("last_why", "last_why"),
        ):
            if held.get(key) is not None:
                setattr(self, attr, held[key])
        self.mine = held.get("mine") is True
        self.bosses = clean_bosses(held.get("bosses"))

    def log_state(self) -> bool | None:
        self.state_from = None
        # M21-11: the documented C_ChatInfo.IsLoggingCombat first.
        if self.c.has_is_logging:
            on_is, _ = self.c.is_logging_combat()
            if isinstance(on_is, bool):
                self.state_from = "IsLoggingCombat"
                return on_is
        on = self.c.logging_combat()
        if isinstance(on, bool):
            self.state_from = "LoggingCombat"
            return on
        return None

    def place(self) -> str | None:
        self.c.call("IsInInstance")
        if self.c.instance:
            return INSTANCE_PLACES.get(self.c.instance_type or "", "instance")
        if not self.c.has_raid_fn:
            return None
        self.c.call("IsInRaid")
        return "raid group" if self.c.raid else "world"

    def in_combat_now(self) -> bool:
        return self.c.lockdown

    def advanced_on(self) -> bool | None:
        self.advanced_from = None
        # M21-11: IsLoggingCombat's second return first.
        if self.c.has_is_logging:
            _, flag = self.c.is_logging_combat()
            if isinstance(flag, bool):
                self.advanced_from = "IsLoggingCombat"
                return flag
        self.c.call("C_CVar.GetCVar")
        value = {"1": True, "0": False}.get(self.c.acl or "")
        if value is not None:
            self.advanced_from = "setting"
        return value

    def noted(self, to: str, why: str) -> None:
        self.switches += 1
        self.last_at = self.c.now
        self.last_to = to
        self.last_why = why
        self.c.chat.append(f"combat log {to} ({why}).")

    def arm_idle(self) -> None:
        now = self.c.now
        if self.active is None:
            self.active = now
        due = self.active + self.idle_minutes * 60
        if self.idle_timer_at is not None and now < self.idle_timer_at <= due:
            return
        wait = max(due - now, 1)
        if self.wake(wait, "BATTLEHONED_COMBATLOG_IDLE"):
            self.idle_timer_at = now + wait

    def turn(self, on: bool) -> bool:
        self.c.logging_combat(on)
        if self.log_state() == on:
            self.log_on = on
            return True
        if self.fighting:
            self.refused_in_combat += 1
            self.retry = True
            return False
        self.dormant = "the game did not switch the combat log when asked"
        self.say_once("refused", "the game did not switch the combat log when asked")
        return False

    def turn_on(self, why: str) -> None:
        if not self.turn(True):
            return
        self.mine = True
        self.own_seen = True
        self.idled = False
        self.active = self.c.now
        self.noted("on", why)
        self.arm_idle()
        if self.fighting:
            return
        self.advanced = self.advanced_on()
        if self.advanced is False:
            self.say_once("advanced", "Advanced Combat Logging is off")

    def want(self, trigger: str, where: str) -> str | None:
        if where == "raid group":
            return "off"
        if where != "world":
            return None if trigger == "idle" else "on"
        if trigger == "idle":
            return "off"
        if self.idled:
            return None
        return "on"

    def check(self, trigger: str) -> None:
        on = self.log_state()
        if on is None:
            self.dormant = "LoggingCombat gave no state"
            self.say_once("no state", "the game did not say whether the combat log is on")
            return
        self.log_on = on
        if self.mine and on:
            self.own_seen = True
        elif self.mine and not on:
            self.mine = False
            if self.own_seen:
                self.hands_off = True
                self.say_once("hands off", "the combat log was turned off outside Battlehoned")
        where = self.place()
        if where is None:
            return
        if where != "world":
            self.idled = False
        elif self.away:
            self.active = self.c.now
        self.away = where not in ("world", "raid group")
        if self.hands_off:
            return
        wanted = self.want(trigger, where)
        if wanted == "on" and not on:
            self.turn_on(WHY_ON.get(where, WHY_WORLD))
        elif wanted == "on" and self.mine:
            self.arm_idle()
        elif wanted == "on":
            self.say_once(
                "already on", "the combat log was already on, not turned on by Battlehoned"
            )
        elif wanted == "off" and on and self.mine and self.turn(False):
            self.mine = False
            self.idled = trigger == "idle"
            self.noted("off", WHY_RAID if where == "raid group" else WHY_IDLE)

    def resume(self) -> None:
        if not self.idled or self.hands_off:
            return
        on = self.log_state()
        if on is False:
            self.turn_on(WHY_COMBAT)
        elif on is True:
            self.idled = False
            self.log_on = True

    def run(self, trigger: str) -> None:
        if trigger == "arrive":
            self.idled = False
            self.arrived_at = self.c.now
            self.waiting = True
            if self.wake(FIRST_DELAY, "BATTLEHONED_COMBATLOG_ENTER"):
                return
            trigger = "start"
        if trigger == "start":
            self.started = True
            trigger = "enter"
        if (
            trigger == "calm"
            and not self.started
            and self.arrived_at is not None
            and self.c.now - self.arrived_at >= FIRST_DELAY
        ):
            self.started = True
        if not self.started:
            return
        if trigger == "combat":
            self.fighting = True
            self.active = self.c.now
            self.resume()
        elif trigger == "calm":
            self.fighting = False
            self.active = self.c.now
            if self.waiting:
                self.waiting = False
                self.check("enter")
            if self.retry:
                self.retry = False
                self.resume()
            if self.mine:
                self.arm_idle()
        elif trigger == "enter":
            if self.fighting or self.in_combat_now():
                self.waiting = True
            else:
                self.waiting = False
                self.check("enter")
        elif trigger == "idle":
            if self.fighting or self.active is None:
                return
            if self.c.now - self.active >= self.idle_minutes * 60:
                self.check("idle")
            elif self.mine:
                self.arm_idle()

    def record(self) -> dict[str, object]:
        rec = {
            "idle_minutes": self.idle_minutes,
            "switches": self.switches,
            "last_at": self.last_at,
            "last_to": self.last_to,
            "last_why": self.last_why,
            "mine": self.mine,
            "paused": self.paused or None,
            "log_on": self.log_on,
            "hands_off": self.hands_off,
            "advanced": self.advanced,
            "state_from": self.state_from,
            "advanced_from": self.advanced_from,
            "dormant": self.dormant,
            "refused_in_combat": self.refused_in_combat or None,
            "bosses": [dict(b) for b in self.bosses] or None,
        }
        return {k: v for k, v in rec.items() if v is not None}

    # The encounter events (M30-08) ------------------------------------------

    def plain(self, value: object) -> object:
        if self.c.has_secret_test and isinstance(value, Secret):
            return None
        return value

    def takes(self, boss: dict[str, object], closed: bool) -> bool:
        """`takes`: one time rule for the end and the kill."""
        now = self.c.now
        if "ended_at" not in boss:
            started = boss.get("started_at")
            return _number(started) and 0 <= now - started <= BOSS_OPEN_SECONDS  # type: ignore[operator]
        ended = boss["ended_at"]
        return closed and _number(ended) and 0 <= now - ended <= BOSS_KILL_END_SECONDS  # type: ignore[operator]

    def latest_boss(self, code: object, closed: bool) -> dict[str, object] | None:
        for boss in reversed(self.bosses):
            if boss["id"] == code and self.takes(boss, closed):
                return boss
        return None

    def note_boss(
        self,
        kind: str,
        id: object = None,
        name: object = None,
        difficulty: object = None,
        size: object = None,
        success: object = None,
    ) -> None:
        code = self.plain(id)
        if not _number(code):
            return
        now = self.c.now
        fresh = False
        if kind == "start":
            boss: dict[str, object] = {"id": code, "started_at": now}
            fresh = True
        elif kind == "end":
            found = self.latest_boss(code, False)
            if found is None:
                seen = self.latest_boss(code, True)
                if (
                    seen is not None
                    and seen.get("killed") is True
                    and "success" not in seen
                    and "started_at" not in seen
                ):
                    found = seen
                else:
                    found = {"id": code}
                    fresh = True
            boss = found
            boss["ended_at"] = now
            flag = self.plain(success)
            if flag is True or (_number(flag) and flag == 1):
                boss["success"] = True
            elif flag is False or (_number(flag) and flag == 0):
                boss["success"] = False
        else:
            found = self.latest_boss(code, True)
            if found is not None and found.get("success") is False:
                found = None
            if found is None:
                found = {"id": code, "ended_at": now}
                fresh = True
            boss = found
            boss["killed"] = True
        text = self.plain(name)
        if (
            "name" not in boss
            and isinstance(text, str)
            and 1 <= len(text.encode("utf-8")) <= BOSS_NAME_MAX
        ):
            boss["name"] = text
        level = self.plain(difficulty)
        if "difficulty" not in boss and _number(level):
            boss["difficulty"] = level
        group = self.plain(size)
        if "size" not in boss and _number(group):
            boss["size"] = group
        if fresh:
            self.bosses.append(boss)
            while len(self.bosses) > MAX_BOSSES:
                self.bosses.pop(0)

    def gather(self, event: str, *payload: object) -> None:
        self.read_back()
        kind = BOSS_EVENTS.get(event)
        if kind:
            if not self.paused:
                self.note_boss(kind, *payload)
            self.state = self.record()
            return
        if self.dormant or self.paused:
            self.state = self.record()
            return
        if not self.c.has_logging:
            self.dormant = "LoggingCombat missing: the combat log is not switched"
            self.say_once("missing", "this game gives addons no combat-log switch")
            self.state = self.record()
            return
        trigger = TRIGGER.get(event)
        if trigger:
            self.run(trigger)
        self.state = self.record()

    # CombatLog.lua's commands ------------------------------------------------

    def command_switch(self, on: bool) -> None:
        """ns.CombatLogSwitch: writes the pause into the record only."""
        held = self.state
        if not isinstance(held, dict) or "absent" in held:
            return
        if on:
            held.pop("paused", None)
            # Core's combatLogCommand: wake("combatlog", ENTER), out of combat.
            if not self.c.core_in_combat and not self.off:
                self.gather("BATTLEHONED_COMBATLOG_ENTER")
        else:
            held["paused"] = True

    # Scenario helpers ------------------------------------------------------

    def login(self) -> None:
        """Entering the world, then the 15 s until the first check."""
        self.fire("PLAYER_ENTERING_WORLD")
        self.advance(FIRST_DELAY)

    def reload(self) -> Switch:
        """A /reload: a new Lua state with the record the write carried (the
        carry keeps these keys); the log is unchanged and the old session's
        timers die with it."""
        held = self.state or {}
        keep = ("switches", "last_at", "last_to", "last_why", "idle_minutes", "mine", "paused")
        carried: dict[str, object] = {
            k: held[k] for k in keep if k in held and held[k] is not False
        }
        if clean_bosses(held.get("bosses")):
            carried["bosses"] = clean_bosses(held.get("bosses"))
        self.c.timers.clear()
        self.c.chat.clear()
        return Switch(self.c, carried)


def _number(value: object) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def clean_bosses(value: object) -> list[dict[str, object]]:
    """`cleanBosses`: a list rebuilt from checked values only, at most
    MAX_BOSSES entries, each with a numeric id."""
    out: list[dict[str, object]] = []
    if not isinstance(value, list):
        return out
    for entry in value:
        if not isinstance(entry, dict) or not _number(entry.get("id")):
            continue
        boss: dict[str, object] = {"id": entry["id"]}
        for key in ("difficulty", "size", "started_at", "ended_at"):
            if _number(entry.get(key)):
                boss[key] = entry[key]
        if isinstance(entry.get("name"), str) and 1 <= len(entry["name"].encode()) <= BOSS_NAME_MAX:
            boss["name"] = entry["name"]
        for key in ("success", "killed"):
            if isinstance(entry.get(key), bool):
                boss[key] = entry[key]
        out.append(boss)
        if len(out) >= MAX_BOSSES:
            break
    return out


def _switch(**client: object) -> Switch:
    return Switch(Client(**client))  # type: ignore[arg-type]


def test_m20_19_model_constants_match_the_source() -> None:
    text = COMBATLOG.read_text(encoding="utf-8")
    for name, value in (
        ("WHY_WORLD", WHY_WORLD),
        ("WHY_COMBAT", WHY_COMBAT),
        ("WHY_INSTANCE", WHY_INSTANCE),
        ("WHY_DUNGEON", WHY_DUNGEON),
        ("WHY_RAID_INSTANCE", WHY_RAID_INSTANCE),
        ("WHY_IDLE", WHY_IDLE),
        ("WHY_BATTLEGROUND", WHY_BATTLEGROUND),
        ("WHY_ARENA", WHY_ARENA),
    ):
        assert f'local {name} = "{value}"' in text, name
    rendered = g._render(g._tokens(COMBATLOG))
    # M22-15, M30-08: the instance kinds the log goes on in, and their reasons.
    assert (
        'local INSTANCE_PLACES = { pvp = "battleground" , arena = "arena match" , '
        'party = "dungeon" , raid = "raid instance" , }' in rendered
    )
    assert (
        'local WHY_ON = { [ "world" ] = WHY_WORLD , [ "battleground" ] = WHY_BATTLEGROUND , '
        '[ "arena match" ] = WHY_ARENA , [ "dungeon" ] = WHY_DUNGEON , '
        '[ "raid instance" ] = WHY_RAID_INSTANCE , [ "instance" ] = WHY_INSTANCE , }' in rendered
    )
    # A record from before M30-08 may carry the old off reasons: still known.
    for why in (
        WHY_BATTLEGROUND,
        WHY_ARENA,
        WHY_DUNGEON,
        WHY_RAID_INSTANCE,
        WHY_INSTANCE,
        WHY_RAID,
        WHY_IDLE,
    ):
        assert f'[ "{why}" ] = true' in rendered, why
    assert "local MAX_BOSSES = 40" in rendered and "local BOSS_NAME_MAX = 128" in rendered
    assert "local BOSS_KILL_END_SECONDS = 60" in rendered
    assert "local BOSS_OPEN_SECONDS = 1800" in rendered
    for event, kind in BOSS_EVENTS.items():
        assert f'{event} = "{kind}"' in rendered, event
    rendered = g._render(g._tokens(COMBATLOG))
    for event, trigger in TRIGGER.items():
        assert f'{event} = "{trigger}"' in rendered, event


# ─── scenarios ──────────────────────────────────────────────────────────────


def test_m20_19_login_in_the_world_turns_the_log_on_after_the_window() -> None:
    s = _switch()
    s.fire("PLAYER_ENTERING_WORLD")
    s.fire("ZONE_CHANGED_NEW_AREA")  # inside the 15 s: nothing
    s.advance(FIRST_DELAY - 1)
    assert s.c.switch_calls == []
    s.advance(1)
    assert s.c.switch_calls == [True]
    assert s.c.log is True
    assert s.c.chat == [f"combat log on ({WHY_WORLD})."]
    assert s.state is not None
    assert s.state["switches"] == 1 and s.state["mine"] is True
    assert s.state["last_to"] == "on" and s.state["last_why"] == WHY_WORLD


def test_m20_19_skip_in_the_window_stops_the_first_call() -> None:
    s = _switch()
    s.fire("PLAYER_ENTERING_WORLD")
    s.off = True  # `/battlehoned combatlog off` (the section's skip) in the 15 s
    s.advance(60)
    assert s.c.switch_calls == []


def test_m30_08_zoning_into_an_instance_keeps_the_log_on_and_says_nothing() -> None:
    """M30-08: a dungeon door no longer ends the log (it did until then)."""
    s = _switch()
    s.login()
    s.c.instance, s.c.instance_type = True, "party"
    s.fire("PLAYER_ENTERING_WORLD")
    s.advance(FIRST_DELAY)
    assert s.c.switch_calls == [True]
    assert s.c.log is True and s.c.chat == [f"combat log on ({WHY_WORLD})."]
    s.c.instance = False
    s.login()
    assert s.c.switch_calls == [True] and s.c.log is True


def test_m30_08_a_dungeon_a_raid_and_any_other_instance_turn_the_log_on() -> None:
    for kind, why in (
        ("party", WHY_DUNGEON),
        ("raid", WHY_RAID_INSTANCE),
        ("scenario", WHY_INSTANCE),
        (None, WHY_INSTANCE),  # an instance whose kind the client did not give
    ):
        s = _switch()
        s.login()
        s.advance(IDLE_MINUTES * 60)  # idled off in the open world
        assert s.c.log is False
        s.c.instance, s.c.instance_type = True, kind
        s.fire("ZONE_CHANGED_NEW_AREA")
        assert s.c.log is True, kind
        assert s.c.chat[-1] == f"combat log on ({why})."
        assert s.state is not None and s.state["last_why"] == why


def test_m30_08_short_zone_changes_at_a_dungeon_door_switch_nothing() -> None:
    """In and out of the door, over and over, with the log on throughout: no
    switch, no line, no timer piling up."""
    s = _switch()
    s.login()
    said = len(s.c.chat)
    for n in range(10):
        s.c.instance, s.c.instance_type = n % 2 == 0, "party"
        s.fire("ZONE_CHANGED_NEW_AREA")
    assert s.c.switch_calls == [True] and len(s.c.chat) == said
    assert len([t for t in s.c.timers if t[1] == "BATTLEHONED_COMBATLOG_IDLE"]) == 1
    assert s.state is not None and s.state["switches"] == 1


def test_m30_08_time_in_an_instance_is_not_idle_time_on_leaving_it() -> None:
    """A long quiet stay in a dungeon: the idle clock restarts when the open
    world is reached, so the log is not switched off a second after the door."""
    s = _switch()
    s.login()
    s.c.instance, s.c.instance_type = True, "party"
    s.fire("ZONE_CHANGED_NEW_AREA")
    s.advance(3 * IDLE_MINUTES * 60)  # no combat for three idle times
    assert s.c.log is True
    s.c.instance = False
    s.fire("ZONE_CHANGED_NEW_AREA")
    s.advance(IDLE_MINUTES * 60 - 2)
    assert s.c.log is True
    s.advance(2)
    assert s.c.log is False and s.c.chat[-1] == f"combat log off ({WHY_IDLE})."


def test_m30_08_the_idle_time_leaves_an_instance_logged() -> None:
    s = _switch()
    s.login()
    s.c.instance, s.c.instance_type = True, "raid"
    s.fire("ZONE_CHANGED_NEW_AREA")
    s.advance(5 * IDLE_MINUTES * 60)
    assert s.c.log is True and s.c.switch_calls == [True]
    assert [t for t in s.c.timers if t[1] == "BATTLEHONED_COMBATLOG_IDLE"] == []


def test_m30_08_a_raid_group_outside_an_instance_turns_it_off_and_instances_ignore_it() -> None:
    """The owner's rule of 2026-11-22 stands: off in a raid group in the open
    world. Every instance logs whatever the group is."""
    s = _switch()
    s.login()
    s.c.raid = True
    s.fire("GROUP_ROSTER_UPDATE")
    assert s.c.log is False and s.c.chat[-1] == f"combat log off ({WHY_RAID})."
    s.c.raid = False
    s.fire("GROUP_ROSTER_UPDATE")
    assert s.c.log is True
    # In a raid group, a dungeon (or a battleground) is logged all the same.
    s.c.raid = True
    s.fire("GROUP_ROSTER_UPDATE")
    assert s.c.log is False
    s.c.instance, s.c.instance_type = True, "party"
    s.fire("ZONE_CHANGED_NEW_AREA")
    assert s.c.log is True and s.c.chat[-1] == f"combat log on ({WHY_DUNGEON})."
    s.fire("GROUP_ROSTER_UPDATE")
    assert s.c.log is True
    s.c.instance_type = "raid"
    s.fire("ZONE_CHANGED_NEW_AREA")
    assert s.c.log is True and s.c.switch_calls == [True, False, True, False, True]


def test_m30_08_a_missing_isinraid_cannot_stop_the_log_inside_an_instance() -> None:
    s = _switch(has_raid_fn=False)
    s.c.instance, s.c.instance_type = True, "party"
    s.fire("PLAYER_ENTERING_WORLD")
    s.advance(FIRST_DELAY)
    assert s.c.log is True and s.c.chat == [f"combat log on ({WHY_DUNGEON})."]
    # Outside an instance, with no IsInRaid, the place is not known: nothing is switched.
    s.c.instance = False
    s.fire("ZONE_CHANGED_NEW_AREA")
    assert s.c.switch_calls == [True]


def test_m30_08_off_still_pauses_everything_in_an_instance() -> None:
    s = _switch()
    s.login()
    s.advance(IDLE_MINUTES * 60)
    assert s.c.log is False
    s.command_switch(False)  # /battlehoned combatlog off
    s.c.instance, s.c.instance_type = True, "party"
    s.fire("ZONE_CHANGED_NEW_AREA")
    s.fire("ENCOUNTER_START", 2625, "Test Boss", 8, 5)
    assert s.c.log is False and s.c.switch_calls == [True, False]
    assert s.state is not None and s.state["paused"] is True and "bosses" not in s.state
    s.command_switch(True)  # `on`: checked at once
    assert s.c.log is True and s.c.chat[-1] == f"combat log on ({WHY_DUNGEON})."


def test_m20_19_idle_turns_it_off_and_the_next_fight_back_on() -> None:
    s = _switch()
    s.login()
    s.advance(IDLE_MINUTES * 60 - 1)
    assert s.c.log is True
    s.advance(1)
    assert s.c.log is False
    assert s.c.chat[-1] == f"combat log off ({WHY_IDLE})."
    # A zone change in the open world does not turn it back on.
    s.fire("ZONE_CHANGED_NEW_AREA")
    assert s.c.log is False
    # The next fight does, with nothing else asked in combat.
    s.fire("PLAYER_REGEN_DISABLED")
    assert s.c.log is True
    assert s.c.chat[-1] == f"combat log on ({WHY_COMBAT})."
    assert s.c.calls_in_combat == ["LoggingCombat", "LoggingCombat(true)", "LoggingCombat"]


def test_m20_19_a_fight_restarts_the_idle_time() -> None:
    s = _switch()
    s.login()
    s.advance(9 * 60)
    s.fire("PLAYER_REGEN_DISABLED")
    s.advance(60)
    s.fire("PLAYER_REGEN_ENABLED")
    s.advance(9 * 60)
    assert s.c.log is True  # 9 min after the fight ended
    s.advance(60)
    assert s.c.log is False


def test_m20_19_a_fight_with_the_log_on_asks_the_client_nothing() -> None:
    s = _switch()
    s.login()
    s.fire("PLAYER_REGEN_DISABLED")
    s.c.instance = True  # a zone change in combat waits for the end of the fight
    s.fire("ZONE_CHANGED_NEW_AREA")
    s.advance(IDLE_MINUTES * 60 + 5)  # the idle timer ends in combat: dropped
    assert s.c.calls_in_combat == []
    assert s.c.log is True
    s.fire("PLAYER_REGEN_ENABLED")
    assert s.c.log is True and s.c.switch_calls == [True]  # the instance wants it on too
    assert s.c.chat == [f"combat log on ({WHY_WORLD})."]


def test_m20_19_a_log_already_on_is_the_players_and_never_turned_off() -> None:
    s = _switch(log=True)
    s.login()
    assert s.c.switch_calls == []
    assert s.c.chat == ["the combat log was already on, not turned on by Battlehoned"]
    s.c.instance = True
    s.fire("ZONE_CHANGED_NEW_AREA")
    s.c.instance = False
    s.fire("ZONE_CHANGED_NEW_AREA")
    s.advance(3 * IDLE_MINUTES * 60)
    assert s.c.switch_calls == []
    assert s.c.log is True
    assert s.c.chat == ["the combat log was already on, not turned on by Battlehoned"]  # once
    assert s.state is not None and s.state["mine"] is False


def test_m20_19_a_log_turned_off_outside_battlehoned_stays_off() -> None:
    s = _switch()
    s.login()
    s.c.log = False  # /combatlog by hand, or another addon
    s.fire("ZONE_CHANGED_NEW_AREA")
    s.fire("PLAYER_REGEN_DISABLED")
    s.fire("PLAYER_REGEN_ENABLED")
    s.fire("ZONE_CHANGED_NEW_AREA")
    assert s.c.switch_calls == [True]
    assert s.c.chat[-1] == "the combat log was turned off outside Battlehoned"
    assert s.state is not None and s.state["hands_off"] is True


def test_m20_19_the_call_missing_leaves_it_dormant_with_one_line() -> None:
    s = _switch(has_logging=False)
    s.login()
    s.fire("ZONE_CHANGED_NEW_AREA")
    s.fire("PLAYER_REGEN_DISABLED")
    assert s.c.switch_calls == []
    assert s.c.chat == ["this game gives addons no combat-log switch"]
    assert s.state is not None
    assert s.state["dormant"] == "LoggingCombat missing: the combat log is not switched"


def test_m20_19_a_refused_switch_leaves_it_dormant() -> None:
    s = _switch(obeys=False)
    s.login()
    s.fire("ZONE_CHANGED_NEW_AREA")
    assert s.c.switch_calls == [True]  # asked once, then never again
    assert s.c.chat == ["the game did not switch the combat log when asked"]
    assert s.state is not None
    assert s.state["dormant"] == "the game did not switch the combat log when asked"


def test_m20_19_no_state_from_the_client_leaves_it_dormant() -> None:
    s = _switch(answers=False)
    s.login()
    assert s.c.switch_calls == []
    assert s.state is not None and s.state["dormant"] == "LoggingCombat gave no state"


def test_m20_19_advanced_combat_logging_off_is_said_once() -> None:
    s = _switch(acl="0")
    s.login()
    s.advance(IDLE_MINUTES * 60)
    s.fire("PLAYER_REGEN_DISABLED")
    s.fire("PLAYER_REGEN_ENABLED")
    s.c.instance = True
    s.fire("ZONE_CHANGED_NEW_AREA")
    s.c.instance = False
    s.fire("ZONE_CHANGED_NEW_AREA")
    assert s.c.chat.count("Advanced Combat Logging is off") == 1
    assert s.state is not None and s.state["advanced"] is False


def test_m20_19_a_reload_keeps_the_count_and_its_own_log() -> None:
    s = _switch()
    s.login()
    s.c.instance = True
    s.fire("ZONE_CHANGED_NEW_AREA")
    s.c.instance = False
    s.fire("ZONE_CHANGED_NEW_AREA")
    # /reload: the log stays on [verify]; the carried record says it is the
    # addon's, and the old session's timers are gone.
    again = s.reload()
    again.login()
    assert again.c.timers, "no idle timer after the reload"
    again.c.instance = True
    again.fire("ZONE_CHANGED_NEW_AREA")
    assert again.state is not None
    assert again.state["switches"] == 1  # the log stays on in the instance
    assert again.c.chat == []


def test_m20_19_after_a_reload_its_own_log_still_idles_off() -> None:
    s = _switch()
    s.login()
    again = s.reload()
    again.login()
    again.advance(IDLE_MINUTES * 60 - 1)
    assert again.c.log is True
    again.advance(1)
    assert again.c.log is False


def test_m20_19_a_longer_idle_time_set_mid_session_still_idles_off() -> None:
    s = _switch()
    s.login()
    s.advance(60)
    assert s.state is not None
    s.state["idle_minutes"] = 30  # /battlehoned combatlog idle 30
    s.advance(29 * 60 - 1)
    assert s.c.log is True
    s.advance(1)
    assert s.c.log is False
    assert len(s.c.timers) <= 1


def test_m20_19_zone_changes_do_not_pile_up_idle_timers() -> None:
    s = _switch()
    s.login()
    for _ in range(20):
        s.fire("ZONE_CHANGED_NEW_AREA")
    assert len([t for t in s.c.timers if t[1] == "BATTLEHONED_COMBATLOG_IDLE"]) == 1


def test_m20_19_a_dormant_session_keeps_what_was_carried() -> None:
    carried: dict[str, object] = {
        "switches": 7,
        "last_to": "on",
        "last_why": WHY_WORLD,
        "idle_minutes": 25,
        "mine": True,
    }
    s = Switch(Client(has_logging=False), carried)
    s.login()
    assert s.state is not None
    assert s.state["dormant"] == "LoggingCombat missing: the combat log is not switched"
    for key, value in carried.items():
        assert s.state[key] == value, key
    again = s.reload()
    assert again.state is not None and again.state["switches"] == 7


def test_m20_19_off_then_on_keeps_mine_and_the_count() -> None:
    s = _switch()
    s.login()
    s.command_switch(False)  # /battlehoned combatlog off
    s.c.instance = True
    s.fire("ZONE_CHANGED_NEW_AREA")
    assert s.c.log is True  # paused: left as it is
    assert s.state is not None and s.state["paused"] is True and s.state["mine"] is True
    again = s.reload()
    again.login()
    assert again.c.switch_calls == [True]
    again.command_switch(True)  # /battlehoned combatlog on: checked at once
    assert again.c.log is True  # still the addon's log: on in the instance too
    assert again.state is not None and again.state["switches"] == 1


def test_m20_19_on_checks_at_once_and_in_combat_when_the_fight_ends() -> None:
    s = _switch()
    s.login()
    s.command_switch(False)  # /battlehoned combatlog off
    s.c.log = False  # turned off by hand while paused
    s.command_switch(True)  # /battlehoned combatlog on: checked now
    assert s.c.log is False  # turned off outside Battlehoned: left off
    t = _switch()
    t.login()
    t.command_switch(False)
    t.c.instance = True
    t.fire("ZONE_CHANGED_NEW_AREA")
    assert t.c.log is True  # paused: left on
    t.fire("PLAYER_REGEN_DISABLED")
    t.command_switch(True)  # in combat: Core's wake is dropped
    assert t.c.log is True and t.c.calls_in_combat == []
    t.fire("PLAYER_REGEN_ENABLED")
    assert t.c.log is True  # the owed check: on in an instance, nothing to switch
    assert t.c.switch_calls == [True]


def test_m20_19_on_after_a_pause_in_a_fight_asks_whether_it_is_still_a_fight() -> None:
    s = _switch()
    s.login()
    s.fire("PLAYER_REGEN_DISABLED")
    s.command_switch(False)  # paused in the fight: run never sees its end
    s.fire("PLAYER_REGEN_ENABLED")
    s.c.instance = True
    s.c.lockdown = True  # a new fight when `on` is typed
    s.c.core_in_combat = True
    s.command_switch(True)
    assert s.c.log is True  # in combat: nothing switched
    s.c.lockdown = False
    s.fire("PLAYER_REGEN_ENABLED")
    assert s.c.log is True and s.c.switch_calls == [True]


def test_m20_19_a_retry_after_the_fight_follows_the_place() -> None:
    s = _switch()
    s.login()
    s.advance(IDLE_MINUTES * 60)
    s.c.obeys = False
    s.fire("PLAYER_REGEN_DISABLED")
    s.c.instance = True
    s.fire("ZONE_CHANGED_NEW_AREA")
    s.c.obeys = True
    s.fire("PLAYER_REGEN_ENABLED")
    # The owed check comes first and turns it on for the instance; the
    # retry then finds nothing idled: one switch, with the place's reason.
    assert s.c.log is True and s.c.chat[-1] == f"combat log on ({WHY_INSTANCE})."
    assert s.c.switch_calls.count(True) == 3  # login, the refused one, the check
    assert s.c.chat.count(f"combat log on ({WHY_COMBAT}).") == 0


def test_m20_19_a_refusal_in_combat_is_tried_again_after_the_fight() -> None:
    s = _switch()
    s.login()
    s.advance(IDLE_MINUTES * 60)
    assert s.c.log is False
    s.c.obeys = False
    s.fire("PLAYER_REGEN_DISABLED")
    assert s.state is not None and s.state["refused_in_combat"] == 1
    assert "dormant" not in s.state
    s.c.obeys = True
    s.fire("PLAYER_REGEN_ENABLED")
    assert s.c.log is True
    assert s.c.chat[-1] == f"combat log on ({WHY_COMBAT})."


def test_m20_19_a_restart_ends_the_log_without_hands_off() -> None:
    """The carried record says the log was the addon's, but the client was
    restarted: the log is off at the first check. Not the player's hand."""
    s = Switch(Client(log=False), {"switches": 2, "mine": True})
    s.login()
    assert s.c.log is True
    assert s.state is not None and s.state["hands_off"] is False
    assert s.state["switches"] == 3


def test_m20_19_without_a_timer_the_first_check_runs_at_once() -> None:
    s = _switch(has_timer=False)
    s.fire("PLAYER_ENTERING_WORLD")
    assert s.c.log is True


def test_m20_19_a_fight_through_the_window_checks_when_it_ends() -> None:
    s = _switch()
    s.fire("PLAYER_ENTERING_WORLD")
    s.fire("PLAYER_REGEN_DISABLED")
    s.advance(FIRST_DELAY + 5)  # the first check's timer ends in combat: dropped
    assert s.c.switch_calls == []
    s.fire("PLAYER_REGEN_ENABLED")
    assert s.c.log is True


def test_m20_19_a_loading_screen_in_combat_checks_when_the_fight_ends() -> None:
    """After login: a loading screen into an instance whose 15 s timer ends
    in combat is checked once the fight is over (the log stays on)."""
    s = _switch()
    s.login()
    s.c.instance = True
    s.fire("PLAYER_ENTERING_WORLD")
    s.fire("PLAYER_REGEN_DISABLED")
    s.advance(FIRST_DELAY + 5)
    assert s.c.log is True and s.c.calls_in_combat == []
    s.fire("PLAYER_REGEN_ENABLED")
    assert s.c.log is True and s.c.switch_calls == [True]


@pytest.mark.parametrize("minutes", [1, 30, 120])
def test_m20_19_the_idle_time_is_the_saved_setting(minutes: int) -> None:
    s = Switch(Client(), {"idle_minutes": minutes})
    s.login()
    s.advance(minutes * 60 - 1)
    assert s.c.log is True
    s.advance(1)
    assert s.c.log is False


# ─── what the addon prints ──────────────────────────────────────────────────


def test_m20_19_every_chat_line_is_in_the_source() -> None:
    """The model's chat lines are the start of the source's lines."""
    text = COMBATLOG.read_text(encoding="utf-8")
    for line in (
        "the combat log was already on, not turned on by Battlehoned; Battlehoned leaves it on and will "
        "not turn it off.",
        "the combat log was turned off outside Battlehoned; Battlehoned leaves it off until the next "
        "/reload or login.",
        "this game gives addons no combat-log switch, so Battlehoned does not turn the combat log",
        "the game did not switch the combat log when asked, so Battlehoned leaves it alone",
        "Advanced Combat Logging is off; battlehoned reads more from the log with it on.",
    ):
        assert line in text, line
    # Neither the player's hand nor a menu path is claimed.
    for claim in ("you turned", "as you set it", "game options"):
        assert claim not in text.split("local _, ns = ...")[1], claim
    assert 'ns.Say("combat log " .. to .. " (" .. why .. ").")' in text


def test_m21_11_the_documented_call_says_the_state_and_the_flag() -> None:
    """M21-11: with C_ChatInfo.IsLoggingCombat the switch reads the state and
    the advanced flag from it; LoggingCombat only switches, and in combat
    the client is asked what it was asked before, by the other name."""
    s = _switch(has_is_logging=True, acl_flag=True, acl="0")
    s.login()
    assert s.c.log is True
    assert s.state is not None
    assert s.state["state_from"] == "IsLoggingCombat"
    assert s.state["advanced"] is True and s.state["advanced_from"] == "IsLoggingCombat"
    s.advance(IDLE_MINUTES * 60)
    assert s.c.log is False
    s.fire("PLAYER_REGEN_DISABLED")
    assert s.c.log is True
    assert s.c.calls_in_combat == ["IsLoggingCombat", "LoggingCombat(true)", "IsLoggingCombat"]


def test_m21_11_a_documented_call_that_says_nothing_falls_back() -> None:
    s = _switch(has_is_logging=True, is_logging_answers=False, acl_flag=None, acl="1")
    s.login()
    assert s.c.log is True
    assert s.state is not None
    assert s.state["state_from"] == "LoggingCombat"
    assert s.state["advanced"] is True and s.state["advanced_from"] == "setting"


# ─── M22-15: battlegrounds and arenas ───────────────────────────────────────


def _enter(s: Switch, kind: str | None, *, raid: bool = False) -> None:
    """A loading screen into an instance of `kind` (IsInInstance's second
    answer), then the 15 s to the check."""
    s.c.instance = kind is not None
    s.c.instance_type = kind
    s.c.raid = raid
    s.fire("PLAYER_ENTERING_WORLD")
    s.advance(FIRST_DELAY)


def _idle_off(s: Switch) -> None:
    """Login in the open world, then the idle time: the log is off, the
    addon's own switch-off (so the place you arrive in turns it on)."""
    s.login()
    s.advance(IDLE_MINUTES * 60)
    assert s.c.log is False


def test_m22_15_a_battleground_turns_the_log_on_and_leaving_it_follows_the_place() -> None:
    """From the open world (idled off) into a battleground (a raid group
    there): on, one line. Back to the open world: it stays on, no line.
    Into a battleground again: already on, nothing to say."""
    s = _switch()
    _idle_off(s)
    _enter(s, "pvp", raid=True)
    assert s.c.log is True and s.c.chat[-1] == f"combat log on ({WHY_BATTLEGROUND})."
    said = len(s.c.chat)
    _enter(s, None)
    assert s.c.log is True and len(s.c.chat) == said  # the open world: still on
    _enter(s, "pvp", raid=True)
    assert len(s.c.chat) == said  # already on, and Battlehoned's: nothing to say
    _enter(s, None, raid=True)  # the premade's raid group, back in the world
    assert s.c.log is False and s.c.chat[-1] == f"combat log off ({WHY_RAID})."
    assert s.c.chat.count(f"combat log on ({WHY_BATTLEGROUND}).") == 1
    assert s.state is not None and s.state["last_why"] == WHY_RAID


def test_m22_15_an_arena_a_dungeon_and_a_raid_each_turn_it_on() -> None:
    s = _switch()
    _idle_off(s)
    _enter(s, "arena")
    assert s.c.log is True and s.c.chat[-1] == f"combat log on ({WHY_ARENA})."
    for kind, why in (
        ("party", WHY_DUNGEON),
        ("raid", WHY_RAID_INSTANCE),
        ("scenario", WHY_INSTANCE),
    ):
        s = _switch()
        _idle_off(s)
        _enter(s, kind, raid=kind == "raid")
        assert s.c.log is True and s.c.chat[-1] == f"combat log on ({why}).", kind
    s = _switch()
    _idle_off(s)
    s.c.instance = True  # an instance with no kind given is an instance too
    s.fire("ZONE_CHANGED_NEW_AREA")
    assert s.c.log is True and s.c.chat[-1] == f"combat log on ({WHY_INSTANCE})."


def test_m22_15_a_zone_change_into_a_battleground_from_a_dungeon_changes_nothing() -> None:
    s = _switch()
    s.login()
    s.c.instance, s.c.instance_type = True, "party"
    s.fire("ZONE_CHANGED_NEW_AREA")
    assert s.c.log is True
    s.c.instance_type = "pvp"
    s.fire("ZONE_CHANGED_NEW_AREA")
    assert s.c.log is True and s.c.switch_calls == [True]
    assert s.c.chat == [f"combat log on ({WHY_WORLD})."]


def test_m22_15_the_idle_time_leaves_a_match_logged_and_asks_nothing_more() -> None:
    s = _switch()
    _idle_off(s)
    _enter(s, "pvp", raid=True)
    s.advance(3 * IDLE_MINUTES * 60)
    assert s.c.log is True
    assert s.c.chat[-1] == f"combat log on ({WHY_BATTLEGROUND})."
    # No idle timer is asked for again until the next fight.
    assert [t for t in s.c.timers if t[1] == "BATTLEHONED_COMBATLOG_IDLE"] == []
    s.fire("PLAYER_REGEN_DISABLED")
    s.fire("PLAYER_REGEN_ENABLED")
    assert len([t for t in s.c.timers if t[1] == "BATTLEHONED_COMBATLOG_IDLE"]) == 1
    # Back in the open world after the idle time: it goes off for idling.
    _enter(s, None)
    s.advance(IDLE_MINUTES * 60)
    assert s.c.log is False and s.c.chat[-1] == f"combat log off ({WHY_IDLE})."


def test_m22_15_entering_a_battleground_in_combat_checks_when_the_fight_ends() -> None:
    s = _switch()
    _idle_off(s)
    s.c.instance, s.c.instance_type = True, "pvp"
    s.fire("PLAYER_ENTERING_WORLD")
    s.fire("PLAYER_REGEN_DISABLED")
    s.advance(FIRST_DELAY + 5)  # the check's timer ends in combat: dropped
    assert s.c.log is False and s.c.calls_in_combat == []
    s.fire("PLAYER_REGEN_ENABLED")
    assert s.c.log is True and s.c.chat[-1] == f"combat log on ({WHY_BATTLEGROUND})."


def test_m22_15_a_players_own_log_in_a_battleground_is_left_alone() -> None:
    s = _switch(log=True)
    s.login()
    _enter(s, "pvp", raid=True)
    _enter(s, "party")
    assert s.c.switch_calls == [] and s.c.log is True
    assert s.c.chat == ["the combat log was already on, not turned on by Battlehoned"]


def test_m30_08_the_status_line_names_every_place() -> None:
    text = COMBATLOG.read_text(encoding="utf-8")
    assert (
        '"the combat-log switch is on: on in the open world and in every instance '
        "(battlegrounds, arenas, dungeons, raids), off in a raid group outside an instance "
        'and after "' in text
    )
    assert '" min with no combat in the open world; "' in text
    # Nothing in the file still says a dungeon or a raid switches it off.
    assert "off in dungeons" not in text and "a raid group outside a battleground" not in text
    assert "boss events" not in text and '" boss fights kept"' in text


def test_m30_08_the_help_line_names_every_place() -> None:
    """`/battlehoned` help says what the switch does since M30-08 (2026-12-21)."""
    text = CORE.read_text(encoding="utf-8")
    found = re.search(r'say\(\s*("/battlehoned combatlog on\|off.*?")\s*\)', text, re.DOTALL)
    assert found, "the /battlehoned combatlog on|off help line is missing"
    sentence = re.sub(r'"\s*\.\.\s*"', "", found.group(1))
    assert sentence == (
        "\"/battlehoned combatlog on|off  switches Battlehoned's automatic combat log (on in the open "
        "world and in every instance: battlegrounds, arenas, dungeons, raids; off in a raid group outside an instance and when idle "
        'in the open world), at once; /battlehoned combatlog  its state."'
    )


# ─── M30-08: the boss fights ────────────────────────────────────────────────


def test_m30_08_a_boss_fight_is_kept_with_its_marker_fields() -> None:
    s = _switch()
    s.login()
    s.c.now += 100
    s.fire("ENCOUNTER_START", 2625, "Test Boss", 8, 5)
    s.c.now += 240
    s.fire("BOSS_KILL", 2625, "Test Boss")
    s.fire("ENCOUNTER_END", 2625, "Test Boss", 8, 5, 1)
    assert s.state is not None
    start = s.c.now - 240
    assert s.state["bosses"] == [
        {
            "id": 2625,
            "name": "Test Boss",
            "difficulty": 8,
            "size": 5,
            "started_at": start,
            "ended_at": s.c.now,
            "success": True,
            "killed": True,
        }
    ]
    assert s.c.switch_calls == [True]  # recording a boss never touches the log
    assert s.c.calls_in_combat == []


def test_m30_08_a_kill_before_its_end_with_no_start_is_one_kill() -> None:
    """BOSS_KILL, then ENCOUNTER_END, with no ENCOUNTER_START (a /reload in
    the fight): one entry, not two kills. A later pull of the same boss is
    still its own entry."""
    s = _switch()
    s.login()
    s.fire("BOSS_KILL", 9, "Boss")
    s.c.now += 5
    s.fire("ENCOUNTER_END", 9, "Boss", 8, 5, 1)
    assert s.state is not None
    (only,) = s.state["bosses"]  # type: ignore[misc]
    assert only["killed"] is True and only["success"] is True and only["difficulty"] == 8
    s.fire("ENCOUNTER_END", 9, "Boss", 8, 5, 1)  # the same end again is a new entry
    assert len(s.state["bosses"]) == 2  # type: ignore[arg-type]


def test_m30_08_a_kill_only_entry_from_long_before_does_not_absorb_a_later_end() -> None:
    """A kill-only entry left from before a /reload, an hour old, is not this
    end's: the end is its own entry."""
    s = _switch()
    s.login()
    s.fire("BOSS_KILL", 9, "Boss")
    s.c.now += BOSS_KILL_END_SECONDS + 1
    s.fire("ENCOUNTER_END", 9, "Boss", 8, 5, 1)
    assert s.state is not None and len(s.state["bosses"]) == 2  # type: ignore[arg-type]


def test_m30_08_two_kill_only_events_an_hour_apart_are_two_entries() -> None:
    s = _switch()
    s.login()
    s.fire("BOSS_KILL", 9, "Boss")
    s.c.now += 3600
    s.fire("BOSS_KILL", 9, "Boss")
    assert s.state is not None
    assert [b["killed"] for b in s.state["bosses"]] == [True, True]  # type: ignore[union-attr]


def test_m30_08_an_old_wipe_is_never_marked_killed_by_a_later_kill() -> None:
    s = _switch()
    s.login()
    s.fire("ENCOUNTER_START", 9, "Boss", 8, 5)
    s.fire("ENCOUNTER_END", 9, "Boss", 8, 5, 0)
    s.c.now += 3600
    s.fire("BOSS_KILL", 9, "Boss")
    assert s.state is not None
    wipe, kill = s.state["bosses"]  # type: ignore[misc]
    assert wipe["success"] is False and "killed" not in wipe and kill["killed"] is True
    # Even a kill a few seconds after a wipe is not the wipe's.
    t = _switch()
    t.login()
    t.fire("ENCOUNTER_START", 9, "Boss", 8, 5)
    t.fire("ENCOUNTER_END", 9, "Boss", 8, 5, 0)
    t.c.now += 5
    t.fire("BOSS_KILL", 9, "Boss")
    assert t.state is not None and len(t.state["bosses"]) == 2  # type: ignore[arg-type]


def test_m30_08_an_end_then_a_kill_within_the_window_is_one_fight() -> None:
    s = _switch()
    s.login()
    s.fire("ENCOUNTER_START", 9, "Boss", 8, 5)
    s.c.now += 100
    s.fire("ENCOUNTER_END", 9, "Boss", 8, 5, 1)
    s.c.now += 3
    s.fire("BOSS_KILL", 9, "Boss")
    assert s.state is not None
    (only,) = s.state["bosses"]  # type: ignore[misc]
    assert only["success"] is True and only["killed"] is True


def test_m30_08_a_start_left_open_before_a_reload_and_a_kill_a_day_later_are_two() -> None:
    s = _switch()
    s.login()
    s.fire("ENCOUNTER_START", 9, "Boss", 8, 5)
    again = s.reload()
    again.login()
    again.c.now += 86400
    again.fire("BOSS_KILL", 9, "Boss")
    again.fire("ENCOUNTER_END", 9, "Boss", 8, 5, 1)
    assert again.state is not None
    opened, kill = again.state["bosses"]  # type: ignore[misc]
    assert "ended_at" not in opened and kill["killed"] is True and kill["success"] is True


def test_m30_08_a_reload_in_the_middle_of_a_fight_keeps_it_one_entry() -> None:
    """The open entry is carried; the end after the reload (within the open
    bound) closes it, so the fight is one entry with its start and its end."""
    s = _switch()
    s.login()
    s.fire("ENCOUNTER_START", 9, "Boss", 8, 5)
    again = s.reload()
    again.login()
    again.c.now += 120
    again.fire("ENCOUNTER_END", 9, "Boss", 8, 5, 1)
    assert again.state is not None
    (only,) = again.state["bosses"]  # type: ignore[misc]
    assert "started_at" in only and only["success"] is True


def test_m30_08_a_wipe_and_a_second_pull_are_two_entries() -> None:
    s = _switch()
    s.login()
    s.fire("ENCOUNTER_START", 7, "Boss", 15, 20)
    s.fire("ENCOUNTER_END", 7, "Boss", 15, 20, 0)
    s.fire("ENCOUNTER_START", 7, "Boss", 15, 20)
    s.fire("ENCOUNTER_END", 7, "Boss", 15, 20, 1)
    assert s.state is not None
    bosses = s.state["bosses"]
    assert isinstance(bosses, list) and [b["success"] for b in bosses] == [False, True]  # type: ignore[index]


def test_m30_08_an_end_with_no_start_is_kept_alone_and_a_kill_with_no_start_too() -> None:
    s = _switch()
    s.login()  # a /reload in the middle of the fight lost the start
    s.fire("ENCOUNTER_END", 9, "Boss", 8, 5, 1)
    s.fire("BOSS_KILL", 11, "Other")
    assert s.state is not None
    first, second = s.state["bosses"]  # type: ignore[misc]
    assert "started_at" not in first and first["success"] is True and first["ended_at"]
    assert second["killed"] is True and second["name"] == "Other"


def test_m30_08_secret_and_odd_values_are_dropped_never_stored() -> None:
    s = _switch()
    s.login()
    s.fire("ENCOUNTER_START", Secret(), "Boss", 8, 5)  # a secret id: no entry
    s.fire("ENCOUNTER_START", "2625", "Boss", 8, 5)  # not a number: no entry
    s.fire("ENCOUNTER_START", None)
    assert s.state is not None and "bosses" not in s.state
    s.fire("ENCOUNTER_START", 5, Secret(), Secret(), {"x": 1})
    s.fire("ENCOUNTER_START", 6, "x" * 129, True, "5")
    s.fire("ENCOUNTER_START", 8, "", 2)
    stored = s.state["bosses"]
    assert [sorted(b) for b in stored] == [  # type: ignore[union-attr]
        ["id", "started_at"],
        ["id", "started_at"],
        ["difficulty", "id", "started_at"],
    ]
    s.fire("ENCOUNTER_END", 5, "Boss", 8, 5, Secret())  # a secret `success`: not recorded
    assert "success" not in s.state["bosses"][0]  # type: ignore[index]


def test_m30_08_without_a_secret_test_the_values_are_read_as_given() -> None:
    s = _switch(has_secret_test=False)
    s.login()
    s.fire("ENCOUNTER_START", 5, "Boss", 8, 5)
    assert s.state is not None and s.state["bosses"][0]["name"] == "Boss"  # type: ignore[index]


def test_m30_08_the_list_is_bounded_and_keeps_the_newest() -> None:
    s = _switch()
    s.login()
    for n in range(MAX_BOSSES + 7):
        s.fire("ENCOUNTER_START", 1000 + n, "B", 8, 5)
    assert s.state is not None
    ids = [b["id"] for b in s.state["bosses"]]  # type: ignore[union-attr]
    assert len(ids) == MAX_BOSSES and ids[0] == 1007 and ids[-1] == 1000 + MAX_BOSSES + 6


def test_m30_08_bosses_are_recorded_when_the_switch_is_dormant() -> None:
    """The marker is independent of the log: a client with no LoggingCombat
    still gets its boss list."""
    s = _switch(has_logging=False)
    s.login()
    assert s.state is not None and "dormant" in s.state
    s.fire("ENCOUNTER_START", 5, "Boss", 8, 5)
    assert s.state["bosses"][0]["id"] == 5  # type: ignore[index]


def test_m30_08_the_list_is_carried_across_a_reload_and_cleaned() -> None:
    s = _switch()
    s.login()
    s.fire("ENCOUNTER_START", 5, "Boss", 8, 5)
    again = s.reload()
    again.login()
    assert again.state is not None and again.state["bosses"][0]["id"] == 5  # type: ignore[index]
    again.fire("ENCOUNTER_END", 5, "Boss", 8, 5, 1)  # the open entry from before is closed
    assert again.state["bosses"][0]["success"] is True and len(again.state["bosses"]) == 1  # type: ignore[index]
    # A carried list is rebuilt from checked values only.
    junk = [{"id": "x"}, 4, {"id": 3, "name": 9, "success": "yes", "size": 5, "extra": 1}]
    assert clean_bosses(junk) == [{"id": 3, "size": 5}]
    assert clean_bosses([{"id": 1, "name": "x" * 129}, {"id": 2, "name": ""}]) == [
        {"id": 1},
        {"id": 2},
    ]
    assert clean_bosses("not a list") == []


def test_m30_08_a_section_switched_off_records_no_boss() -> None:
    s = _switch()
    s.login()
    s.off = True  # /battlehoned skip combatlog
    s.fire("ENCOUNTER_START", 5, "Boss", 8, 5)
    assert s.state is not None and "bosses" not in s.state


def test_m30_08_an_old_record_is_read_as_before() -> None:
    """A record from before M30-08 (the old off reasons, no `bosses`) is
    carried and read back as it was."""
    carried: dict[str, object] = {
        "switches": 4,
        "last_to": "off",
        "last_why": WHY_INSTANCE,
        "mine": True,
    }
    s = Switch(Client(log=True), carried)
    s.login()
    assert s.state is not None and s.state["switches"] == 4 and "bosses" not in s.state
    assert s.state["last_why"] == WHY_INSTANCE and s.state["mine"] is True
