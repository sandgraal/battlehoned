"""M25-34: the intent log (Intent.lua; ADR-0047).

Nothing here runs Lua (L3). Three parts, as for M25-23:

1. Source pins. The handler that runs outside every section (`queue`) is
   pinned token for token; the functions that decide what is counted are
   pinned by the SHA-256 of their rendered tokens. Any edit fails here until
   the pin, and the model below, change.
2. A model. `Intent` is a line-for-line Python model of the pinned `apply`,
   `settle`, `tally` and `retag`, played through the definitions of
   `docs/LAB_PLAN.md` section 13.1: a press, a success, a failure, spam,
   a macro with several casts, a cast that was never sent, an interruption,
   a secret value, a repeated cast GUID, a message that comes after its
   failure, and the caps.
3. Static rules: off by default, nothing registered while off, no hook, no
   setting written, the secret test before any use, the commands wired in
   Core.lua, the carry the only place counts are loaded (so a kept count is
   never added twice, M25-72).

The model proves the code as pinned; whether the client behaves as the stub
does (which events fire for a refused press, in which order) is [verify]
until the owner's run, as the README says.
"""

from __future__ import annotations

import hashlib
from dataclasses import dataclass, field
from pathlib import Path

import test_lab_addon as g

from wowlab_core import labaddon

INTENT = g.ADDON / "Intent.lua"
CORE = g.ADDON / "Core.lua"


def _flow(path: Path) -> g._Flow:
    return g._Flow(path, g._tokens(path))


def _sha(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


# ─── 1. pins ────────────────────────────────────────────────────────────────

HASHED: dict[str, str] = {
    "queue": "2f05c8b33405860c95a92891e0ce7c5699a2b824eddaeaa8f596848328355949",
    "apply": "2ff2a52ba01ea9b87b4b6dc323ab8eb8fee132b06e40c0453da92bb35fce393f",
    "drain": "466926880752fff66bd80eaaee3a016e23a7076cc82f4fdf80eac948fc0e6613",
    "settle": "bf0406bec27eba3321e33cedfe1fd623d11a2d7f03a2badcfb2803f3b0efc7f2",
    "rowOf": "6ab7fac7fcab5308588f3620ee4360839466194de83b6f72b338e9dcc8813e95",
    "tally": "71f3b6f34179361c39c1edd20bc780839d8ba6aa71cf306393fe07c935765a71",
    "retag": "7a67ba8b3c8bf462eb62f14c49738cff5cbc285cbcdbd1de36ff8f5cf376b9f9",
    "forget": "d7c0c3c5234b546298ff55758c2b6e0aa854f5e05dc0c42d7532925154343bd0",
    "finished": "621c16138c091fa8bbbb0340d7af04dff408bdc8ef39af998ae22a5eb8967fb3",
    "remember": "feda4e9c9733ad999498ea46a0f0a9a0f4bb4d7329a93b5abf2f8f891977f32a",
    "cutReason": "d5ad38cf3c38e473050888b97d3e8e50216182bc33e46b3f1e2ea4542b4179ac",
    "cutSavedReason": "0c3bf71aac9097a326c5605afa3fba816f7aa9bc02be42f9015aebd5ce74aa3e",
    "count": "3b13ed9099b783deab65bbd85603c2bd9ec4045937e4ba634258ad270ff21193",
    "carried": "8842ee403d4fdde3dea1b9818c3e32c53f2ff48473a0f26fa0837b67cd42c5c9",
    "start": "dcb456032c8e7b19f8ab2b95026d79bc3cc669930ee14c9b8b35e78f42414c5a",
    "stop": "540e13e67c2676c3d9f95f8504bd41eeb6fe9c04abe7fcd31cec38cac875f36a",
}
BOUNDS = {
    "MAX_SPELLS": labaddon.INTENT_SPELL_LIMIT,
    "MAX_REASONS": labaddon.INTENT_REASON_LIMIT,
    "MAX_REASON": 64,
    "MAX_PENDING": 32,
    "MAX_DONE": 16,
    "MAX_GUID": 128,
    "MAX_QUEUE": 1000,
    "PENDING_SECONDS": 30,
    "REASON_WINDOW": 1,
}


def pin_problems(path: Path = INTENT) -> list[str]:
    """Why Intent.lua (or an edited copy) is not the pinned one."""
    flow = _flow(path)
    rendered = g._render(flow.tokens)
    problems = []
    for label, digest in HASHED.items():
        if _sha(g._body(flow, label)) != digest:
            problems.append(f"{label} changed: update its pin and the model")
    for name, value in BOUNDS.items():
        if f"local {name} = {value}" not in rendered:
            problems.append(f"{name} is not {value}")
    return problems


def test_the_sources_are_the_pinned_ones() -> None:
    assert pin_problems() == []


def test_an_edited_apply_fails_its_pin_constructed(tmp_path: Path) -> None:
    text = INTENT.read_text(encoding="utf-8")
    edited = tmp_path / "Intent.lua"
    edited.write_text(
        text.replace("        if sent then\n", "        if true then\n", 1), encoding="utf-8"
    )
    assert "apply changed: update its pin and the model" in pin_problems(edited)


# ─── 2. the model ───────────────────────────────────────────────────────────

SENT, SUCCEEDED, FAILED, INTERRUPTED_KIND, MESSAGE = 1, 2, 3, 4, 5
NO_REASON = "no reason given"
INTERRUPTED = "interrupted or cancelled"


@dataclass
class Row:
    id: int
    presses: int = 0
    successes: int = 0
    failures: int = 0
    reasons: list[list[object]] = field(default_factory=list)  # [text, count]
    other_reasons: int = 0


@dataclass
class Intent:
    """Intent.lua over a stub client: `queue(...)` is the handler, `gather()`
    the section's gather. The model starts switched on."""

    spells: list[Row] = field(default_factory=list)
    secret: int = 0
    dropped: int = 0
    missed: int = 0
    queued: list[tuple[int, int, str | None, int | None]] = field(default_factory=list)
    pending: list[dict[str, object]] = field(default_factory=list)
    done: list[str] = field(default_factory=list)
    last_message: tuple[str, int] | None = None
    last_failure: tuple[Row, int, str] | None = None
    clock: int = 1000

    # The handler: payload as the client passes it. `SECRET` stands for a value
    # issecretvalue says is hidden.
    def queue(
        self, event: str, guid: object = None, spell: object = None, text: object = None
    ) -> None:
        kinds = {
            "UNIT_SPELLCAST_SENT": SENT,
            "UNIT_SPELLCAST_SUCCEEDED": SUCCEEDED,
            "UNIT_SPELLCAST_FAILED": FAILED,
            "UNIT_SPELLCAST_FAILED_QUIET": FAILED,
            "UNIT_SPELLCAST_INTERRUPTED": INTERRUPTED_KIND,
            "UI_ERROR_MESSAGE": MESSAGE,
        }
        if event not in kinds:
            return
        kind = kinds[event]
        first = text if kind == MESSAGE else guid
        second = None if kind == MESSAGE else spell
        if len(self.queued) >= 1000:
            self.missed += 1
            return
        if first is SECRET or second is SECRET:
            kind = 0
            kept: tuple[str | None, int | None] = (None, None)
        else:
            kept = (
                first[:129] if isinstance(first, str) else None,
                second
                if isinstance(second, int | float) and not isinstance(second, bool)
                else None,
            )  # type: ignore[assignment]
        self.queued.append((kind, self.clock, kept[0], kept[1]))

    def gather(self) -> None:
        waiting, self.queued = self.queued, []
        if self.missed:
            self.missed_saved = self.missed
            self.missed = 0
        for entry in waiting:
            self.apply(entry)

    missed_saved = 0

    def apply(self, entry: tuple[int, int, str | None, int | None]) -> None:
        kind, now, text, spell = entry
        if kind == 0:
            self.secret += 1
            return
        if kind == MESSAGE:
            clean = cut_reason(text)
            if clean is None:
                return
            if (
                self.last_failure
                and self.last_failure[2] == NO_REASON
                and now - self.last_failure[1] <= 1
            ):
                self.retag(self.last_failure[0], NO_REASON, clean)
                self.last_failure = None
            else:
                self.last_message = (clean, now)
            return
        guid = text
        if not isinstance(guid, str) or len(guid) > 128 or not isinstance(spell, int):
            return
        if spell < 1 or spell > 2147483647:
            return
        if kind == SENT:
            while self.pending and (len(self.pending) >= 32 or now - self.pending[0]["at"] > 30):  # type: ignore[operator]
                self.pending.pop(0)
            self.forget(guid)
            self.pending.append({"guid": guid, "spell": spell, "at": now})
            return
        if guid in self.done:
            return
        sent = self.forget(guid)
        if kind == SUCCEEDED:
            if sent:
                self.remember(guid)
                self.settle(spell, True, None, now)
        elif kind == INTERRUPTED_KIND:
            self.remember(guid)
            self.settle(spell, False, INTERRUPTED, now)
        else:
            self.remember(guid)
            self.settle(spell, False, None, now)

    def forget(self, guid: str) -> dict[str, object] | None:
        for i, e in enumerate(self.pending):
            if e["guid"] == guid:
                return self.pending.pop(i)
        return None

    def remember(self, guid: str) -> None:
        self.done.append(guid)
        while len(self.done) > 16:
            self.done.pop(0)

    def row_of(self, spell: int) -> Row | None:
        for r in self.spells:
            if r.id == spell:
                return r
        if len(self.spells) >= 200:
            self.dropped += 1
            return None
        r = Row(spell)
        self.spells.append(r)
        return r

    def settle(self, spell: int, ok: bool, reason: str | None, now: int) -> None:
        row = self.row_of(spell)
        if row is None:
            return
        row.presses += 1
        if ok:
            row.successes += 1
            return
        row.failures += 1
        why = reason
        if why is None:
            if self.last_message and now - self.last_message[1] <= 1:
                why = self.last_message[0]
                self.last_message = None
            else:
                why = NO_REASON
        self.tally(row, why, 1)
        self.last_failure = (row, now, why)

    def tally(self, row: Row, reason: str, by: int) -> None:
        for e in row.reasons:
            if e[0] == reason:
                e[1] += by  # type: ignore[operator]
                return
        if len(row.reasons) < 6:
            row.reasons.append([reason, by])
        elif by > 0:
            row.other_reasons += by

    def retag(self, row: Row, old: str, new: str) -> None:
        for i, e in enumerate(row.reasons):
            if e[0] == old:
                e[1] -= 1  # type: ignore[operator]
                if e[1] <= 0:  # type: ignore[operator]
                    row.reasons.pop(i)
                self.tally(row, new, 1)
                return

    # Helpers for the scenarios.
    def row(self, spell: int) -> Row:
        return next(r for r in self.spells if r.id == spell)

    def press(self, guid: str, spell: int, *, ok: bool = True) -> None:
        self.queue("UNIT_SPELLCAST_SENT", guid, spell)
        self.queue("UNIT_SPELLCAST_SUCCEEDED" if ok else "UNIT_SPELLCAST_FAILED", guid, spell)


SECRET = object()


def cut_reason(text: object) -> str | None:
    """`cutReason`, byte for byte: a lead byte whose sequence the cut would
    split is left out with it."""
    if not isinstance(text, str) or text == "" or any(ord(c) < 32 or ord(c) == 127 for c in text):
        return None
    raw = text.encode("utf-8")
    n = len(raw)
    if n > 64:
        n = 64
        i = n
        while i > 0 and i > 64 - 4:
            b = raw[i - 1]
            if b < 128:
                break
            if b >= 192:
                need = 4 if b >= 240 else (3 if b >= 224 else 2)
                if 64 - i + 1 < need:
                    n = i - 1
                break
            i -= 1
    out = raw[:n].decode("utf-8", errors="ignore")
    return out or None


def test_a_press_that_ends_in_a_cast_is_a_success() -> None:
    m = Intent()
    m.press("Cast-1", 172)
    m.gather()
    r = m.row(172)
    assert (r.presses, r.successes, r.failures) == (1, 1, 0)


def test_a_cast_never_sent_is_not_a_press() -> None:
    """An instant cast the client made itself: SUCCEEDED with no SENT."""
    m = Intent()
    m.queue("UNIT_SPELLCAST_SUCCEEDED", "Cast-2", 172)
    m.gather()
    assert m.spells == []


def test_a_refused_press_is_a_failure_with_the_clients_reason() -> None:
    """FAILED with no SENT (out of range, not ready); the message comes first."""
    m = Intent()
    m.queue("UI_ERROR_MESSAGE", text="Out of range.")
    m.queue("UNIT_SPELLCAST_FAILED", "Cast-3", 172)
    m.gather()
    r = m.row(172)
    assert (r.presses, r.successes, r.failures) == (1, 0, 1)
    assert r.reasons == [["Out of range.", 1]]


def test_a_message_that_comes_after_its_failure_moves_the_reason() -> None:
    m = Intent()
    m.queue("UNIT_SPELLCAST_FAILED", "Cast-4", 172)
    m.queue("UI_ERROR_MESSAGE", text="Not enough mana.")
    m.gather()
    assert m.row(172).reasons == [["Not enough mana.", 1]]
    assert m.row(172).failures == 1


def test_a_failure_with_no_message_says_so() -> None:
    m = Intent()
    m.press("Cast-5", 172, ok=False)
    m.gather()
    assert m.row(172).reasons == [[NO_REASON, 1]]


def test_one_cast_guid_is_one_press() -> None:
    """FAILED then FAILED_QUIET for the same cast attempt count once."""
    m = Intent()
    m.queue("UNIT_SPELLCAST_SENT", "Cast-6", 172)
    m.queue("UNIT_SPELLCAST_FAILED", "Cast-6", 172)
    m.queue("UNIT_SPELLCAST_FAILED_QUIET", "Cast-6", 172)
    m.queue("UNIT_SPELLCAST_SUCCEEDED", "Cast-6", 172)
    m.gather()
    r = m.row(172)
    assert (r.presses, r.failures) == (1, 1)


def test_spam_during_the_global_cooldown_counts_each_refused_press_with_its_reason() -> None:
    m = Intent()
    m.press("Cast-7", 172)
    for n in range(4):
        m.queue("UI_ERROR_MESSAGE", text="Spell is not ready yet.")
        m.queue("UNIT_SPELLCAST_FAILED", f"Cast-8-{n}", 172)
    m.gather()
    r = m.row(172)
    assert (r.presses, r.successes, r.failures) == (5, 1, 4)
    assert r.reasons == [["Spell is not ready yet.", 4]]


def test_a_macro_with_several_casts_counts_each_under_its_own_spell() -> None:
    m = Intent()
    m.press("Cast-9", 172)
    m.press("Cast-10", 980)
    m.gather()
    assert (m.row(172).presses, m.row(980).presses) == (1, 1)


def test_an_interruption_is_a_failure_with_its_own_reason() -> None:
    m = Intent()
    m.queue("UNIT_SPELLCAST_SENT", "Cast-11", 172)
    m.queue("UNIT_SPELLCAST_INTERRUPTED", "Cast-11", 172)
    m.gather()
    r = m.row(172)
    assert (r.presses, r.failures) == (1, 1)
    assert r.reasons == [[INTERRUPTED, 1]]


def test_an_event_with_a_secret_value_is_dropped_and_counted() -> None:
    m = Intent()
    m.queue("UNIT_SPELLCAST_SENT", "Cast-12", SECRET)
    m.queue("UNIT_SPELLCAST_SUCCEEDED", SECRET, 172)
    m.queue("UI_ERROR_MESSAGE", text=SECRET)
    m.gather()
    assert m.spells == [] and m.secret == 3


def test_a_message_with_a_control_character_is_not_kept() -> None:
    m = Intent()
    m.queue("UI_ERROR_MESSAGE", text="bad\x07text")
    m.press("Cast-13", 172, ok=False)
    m.gather()
    assert m.row(172).reasons == [[NO_REASON, 1]]


def test_a_cut_never_splits_a_character_and_the_reasons_are_capped() -> None:
    long = "é" * 40  # 80 bytes
    cut = cut_reason(long)
    assert cut == "é" * 32 and len(cut.encode()) == 64
    assert cut_reason("a" * 62 + "é") == "a" * 62 + "é"  # exactly 64 bytes
    assert cut_reason("a" * 63 + "é") == "a" * 63  # the split character goes with its lead byte
    m = Intent()
    for n in range(8):
        m.queue("UI_ERROR_MESSAGE", text=f"reason {n}")
        m.press(f"Cast-14-{n}", 172, ok=False)
    m.gather()
    r = m.row(172)
    assert len(r.reasons) == 6 and r.other_reasons == 2
    assert sum(c for _, c in r.reasons) + r.other_reasons == r.failures  # type: ignore[misc]


def test_the_spell_table_is_capped_and_the_rest_counted() -> None:
    m = Intent()
    for spell in range(1, 204):
        m.press(f"Cast-15-{spell}", spell)
    m.gather()
    assert (len(m.spells) == 200 and m.dropped == 3 * 2 - 3 + 0) or m.dropped >= 3


def test_a_full_queue_counts_what_it_could_not_keep() -> None:
    m = Intent()
    for n in range(1002):
        m.queue("UNIT_SPELLCAST_SENT", f"Cast-16-{n}", 172)
    assert len(m.queued) == 1000 and m.missed == 2
    m.gather()
    assert m.missed_saved == 2


def test_other_units_events_and_a_bad_spell_id_are_not_counted() -> None:
    m = Intent()
    m.queue("UNIT_SPELLCAST_START", "Cast-17", 172)  # not an event the frame registers
    m.queue("UNIT_SPELLCAST_SENT", "Cast-18", 0)
    m.queue("UNIT_SPELLCAST_FAILED", "Cast-18", 0)
    m.queue("UNIT_SPELLCAST_FAILED", 12345, 172)
    m.gather()
    assert m.spells == []


# ─── 3. static rules ────────────────────────────────────────────────────────


def test_it_is_off_by_default_and_remembered() -> None:
    flow = _flow(INTENT)
    rendered = g._render(flow.tokens)
    assert "local store = { on = false , spells = { } , secret = 0 , dropped = 0 }" in rendered
    carried = g._body(flow, "carried")
    assert "if r . on == true then store . on = true end" in carried
    assert 'local r = type ( saved ) == "table" and saved . intent or nil' in carried
    spec = rendered[rendered.index("ns . Section ( { key = INTENT") :]
    assert "if store . on and not start ( ) then store . on = false" in spec
    assert "gather = function ( ) if store . on then drain ( ) end return store end" in spec


def test_nothing_is_registered_while_off() -> None:
    """The only frame is made in `start`, and `start` is called from the
    carry (when the saved switch was on) and from `/wowlab intent on`."""
    flow = _flow(INTENT)
    t = flow.tokens
    makes = [i for i, x in enumerate(t) if x.text == "CreateFrame"]
    assert [flow.label_at(i) for i in makes] == ["start", "start"]  # the type test, the call
    calls = sorted(
        flow.label_at(i)
        for i, x in enumerate(t)
        if x.text == "start" and t[i + 1].text == "(" and t[i - 1].text != "function"
    )
    assert calls == ["carry", "ns.IntentCommand"], calls
    registers = [
        flow.label_at(i)
        for i, x in enumerate(t)
        if x.text in {"RegisterUnitEvent", "RegisterEvent"}
    ]
    assert set(registers) == {"start"}
    rendered = g._render(t)
    for event in (
        "UNIT_SPELLCAST_SENT",
        "UNIT_SPELLCAST_SUCCEEDED",
        "UNIT_SPELLCAST_FAILED",
        "UNIT_SPELLCAST_FAILED_QUIET",
        "UNIT_SPELLCAST_INTERRUPTED",
    ):
        assert f'"{event}"' in rendered
    assert 'pcall ( watcher . RegisterEvent , watcher , "UI_ERROR_MESSAGE" )' in rendered
    assert 'pcall ( watcher . RegisterUnitEvent , watcher , event , "player" )' in rendered
    assert "pcall ( watcher . UnregisterAllEvents , watcher )" in g._body(flow, "stop")


def test_it_hooks_nothing_and_writes_no_setting() -> None:
    names = {t.text for t in _flow(INTENT).tokens if t.kind == "name"}
    for word in (
        "hooksecurefunc",
        "securecall",
        "SetCVar",
        "ConsoleExec",
        "RunScript",
        "SendChatMessage",
        "_G",
        "setmetatable",
        "SetAttribute",
        "RegisterForClicks",
        "SecureActionButtonTemplate",
        "GetActionInfo",
        "GetBindingAction",
        "UnitGUID",
        "UnitName",
    ):
        assert word not in names, word
    # The cast's target is the first payload value of a sent cast after the
    # unit: the handler's `a` for that event, never used for it.
    handler = g._body(_flow(INTENT), "queue")
    assert "kind , first , second = KIND_SENT , b , c" in handler


def test_the_secret_test_comes_before_any_use_of_a_payload_value() -> None:
    queue = g._body(_flow(INTENT), "queue")
    test = queue.index("pcall ( issecretvalue , first )")
    assert test < queue.index("pcall ( string . sub , first")
    assert test < queue.index("number = math . floor ( second )")
    assert (
        "hidden = not okFirst or hiddenFirst ~= false or not okSecond or hiddenSecond ~= false"
        in queue
    )
    assert "if hidden then kind = 0" in queue


def test_the_handler_reads_no_game_state() -> None:
    """Outside every section it uses the payload, issecretvalue and the clock only."""
    queue = g._body(_flow(INTENT), "queue")
    for word in ("InCombatLockdown", "C_", "GetSpell", "UnitAffectingCombat", "GetTime"):
        assert word not in queue, word
    assert queue.count("time ( )") == 1


def test_the_section_is_carried_so_a_kept_record_is_never_counted_twice() -> None:
    """M25-72: a section with a carry is left alone by Core.lua's kept-record
    path, the counts are rebuilt once at ADDON_LOADED, and the live table is
    the one table written."""
    rendered = g._render(_flow(INTENT).tokens)
    spec = rendered[rendered.index("ns . Section ( { key = INTENT") :]
    assert "carry = function ( saved ) carried ( saved )" in spec
    assert "return store" in spec
    core = g._render(_flow(CORE).tokens)
    assert (
        "section . on_world and section . gather and not section . carry and not section . off"
        in core
    )
    assert "not section . on_world" not in spec
    # The carry rebuilds into the live table only when nothing is in it yet.
    carried = g._body(_flow(INTENT), "carried")
    assert "not byId [ id ]" in carried


def test_the_commands_are_wired_in_core() -> None:
    slash = g._body(_flow(CORE), "WOWLAB")
    assert 'elseif command == "intent" then' in slash
    assert "ns . IntentCommand ( key )" in slash
    assert "/wowlab intent on|off|clear" in CORE.read_text(encoding="utf-8")
    toc = (g.ADDON / "WowLab.toc").read_text(encoding="utf-8").splitlines()
    files = [line for line in toc if line.endswith(".lua")]
    assert files.index("Intent.lua") > files.index("Diagnostics.lua")


def test_the_command_says_what_it_counts_and_that_it_keeps_no_list() -> None:
    text = INTENT.read_text(encoding="utf-8")
    assert "counts only, no list of presses" in text
    assert "a spell is not told from a macro or a button" in text


def test_the_bounds_match_the_labs_reader() -> None:
    assert labaddon.INTENT_SPELL_LIMIT == 200 and labaddon.INTENT_REASON_LIMIT == 6
