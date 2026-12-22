"""M25-34: the intent log (Intent.lua; ADR-0047).

Nothing here runs Lua (L3). Three parts, as for M25-23:

1. Source pins. The functions that decide what is counted are pinned by the
   SHA-256 of their rendered tokens; any edit fails here until the pin, and
   the model below, change.
2. A model. `Intent` is a Python model of the pinned `queue`, `apply`,
   `settle`, `tally`, `retag` and `makeRoom`, played through the definitions
   of `docs/LAB_PLAN.md` section 13.1: an attempt needs a SENT, a success, a
   refusal, an interruption, a quiet refusal, spam, a cast the client
   repeats itself, a macro with several casts, a secret value, a repeated
   cast GUID, a message after its refusal, a message with a name filled in
   (never stored), the caps and the eviction.
3. Static rules: off by default, nothing registered while off, no hook, no
   setting written, the secret test before any use, the commands wired in
   Core.lua, the carry the only place counts are loaded (so a kept count is
   never added twice, M25-72), the drain on a timer, `clear` emptying the
   queue and `missed`, and the text filter that matches the reader's.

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
    "queue": "03450ae2e7ce712a729cfeed123f2bf611937cb5a72615f54c8889bf5236e66b",
    "apply": "511ab20111b73224c28977a702f7cb53f2f5bea7c1c54dbcd8737fc3c13d7a4c",
    "drain": "466926880752fff66bd80eaaee3a016e23a7076cc82f4fdf80eac948fc0e6613",
    "settle": "9a42496809a0ef41c4f23e4dc6ba612736fe7318967db0cfa091e56cb1d101d4",
    "rowOf": "faa27ecd32a7dfce07f103b1b9a7abcc90fba788f4b21d6b48ebc2b0067cfe9a",
    "tally": "cbb49c045937e5a753dad0755c92b13a4df737ae5bc5311b0e47d84dd7df1449",
    "retag": "c3c0577d0ac23a27f5f9facf10f0c01d4804ecbd2aec0a27744d56072f4e90ef",
    "forget": "d7c0c3c5234b546298ff55758c2b6e0aa854f5e05dc0c42d7532925154343bd0",
    "finished": "621c16138c091fa8bbbb0340d7af04dff408bdc8ef39af998ae22a5eb8967fb3",
    "remember": "feda4e9c9733ad999498ea46a0f0a9a0f4bb4d7329a93b5abf2f8f891977f32a",
    "cutReason": "0d40ddb72aaa56c54a5d4acd9c39afcb18fca333d0a06c11b66b695d0e3f2740",
    "cutSavedReason": "6a90ec188a11d974719615f9a298d512ebd3eacc07639153a5cd7369564b0d2c",
    "count": "3b13ed9099b783deab65bbd85603c2bd9ec4045937e4ba634258ad270ff21193",
    "carried": "3b6f8e2fc714fbb9bbc6f34ab990d35a47d5be42cf787c7747e75c6c43e5db0a",
    "start": "dcb456032c8e7b19f8ab2b95026d79bc3cc669930ee14c9b8b35e78f42414c5a",
    "stop": "540e13e67c2676c3d9f95f8504bd41eeb6fe9c04abe7fcd31cec38cac875f36a",
    "makeRoom": "8c7d7841311eed1e5102e35541aa9e780cb9021f151e13eeeaa1d93abce9a7cf",
    "barSpells": "f9221970fb20f59b0c652ca7ed0cfc0bbe3c15217c59fe0d3e986eba37202548",
    "fixedTexts": "1aecd01579cfa247732fdcd74f6fce8c89c2b8dc104a15d6c8ff8fe5dc532ca3",
    "addFixed": "bb45d30daf3137079d7831adc7adb558da766f6217cca46a30c77d5127802d0d",
    "arm": "2e27ab4177859d9128e4c6f9676488960f5a449222a911e5e9e230669b234bfc",
}
BOUNDS = {
    "MAX_SPELLS": labaddon.INTENT_SPELL_LIMIT,
    "MAX_REASONS": labaddon.INTENT_REASON_LIMIT,
    "MAX_REASON": labaddon.INTENT_REASON_TEXT_LIMIT,
    "MAX_PENDING": 32,
    "MAX_DONE": 16,
    "MAX_GUID": 128,
    "MAX_TEXT": 200,
    "MAX_QUEUE": 2000,
    "DRAIN_SECONDS": 60,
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
        text.replace("    if not sent then\n        return\n    end\n", "", 1), encoding="utf-8"
    )
    assert "apply changed: update its pin and the model" in pin_problems(edited)


# ─── 2. the model ───────────────────────────────────────────────────────────

SENT, SUCCEEDED, FAILED, QUIET, INTERRUPTED_KIND, MESSAGE = 1, 2, 3, 4, 5, 6
NO_REASON = "no reason given"
OTHER = "other reason"
SECRET = object()
# The client's fixed failure strings with nothing filled in (the globals the
# addon reads), as a stub client gives them.
FIXED = {"Out of range.", "Not ready.", "Spell is not ready yet.", "Not enough mana."}


@dataclass
class Row:
    id: int
    attempts: int = 0
    successes: int = 0
    refused: int = 0
    interrupted: int = 0
    last: int = 0
    reasons: list[list[object]] = field(default_factory=list)  # [text, type, count]
    other_reasons: int = 0


@dataclass
class Intent:
    """Intent.lua over a stub client; the model starts switched on."""

    spells: list[Row] = field(default_factory=list)
    secret: int = 0
    dropped: int = 0
    missed: int = 0
    saved_missed: int = 0
    queued: list[tuple[int, int, str | None, int | None]] = field(default_factory=list)
    pending: list[dict[str, object]] = field(default_factory=list)
    done: list[str] = field(default_factory=list)
    last_message: tuple[str, int, int] | None = None  # text, type, at
    last_refusal: tuple[Row, int] | None = None
    clock: int = 1000
    bars: set[int] = field(default_factory=set)

    # The handler (outside every section).
    def queue(
        self,
        event: str,
        guid: object = None,
        spell: object = None,
        text: object = None,
        error_type: object = None,
    ) -> None:
        kinds = {
            "UNIT_SPELLCAST_SENT": SENT,
            "UNIT_SPELLCAST_SUCCEEDED": SUCCEEDED,
            "UNIT_SPELLCAST_FAILED": FAILED,
            "UNIT_SPELLCAST_FAILED_QUIET": QUIET,
            "UNIT_SPELLCAST_INTERRUPTED": INTERRUPTED_KIND,
            "UI_ERROR_MESSAGE": MESSAGE,
        }
        if event not in kinds:
            return
        kind = kinds[event]
        first = text if kind == MESSAGE else guid
        second = error_type if kind == MESSAGE else spell
        if len(self.queued) >= 2000:
            self.missed += 1
            return
        if first is SECRET or second is SECRET:
            self.queued.append((0, self.clock, None, None))
            return
        self.queued.append(
            (
                kind,
                self.clock,
                first[:201] if isinstance(first, str) else None,
                int(second)
                if isinstance(second, int | float) and not isinstance(second, bool)
                else None,
            )
        )

    def gather(self) -> None:
        waiting, self.queued = self.queued, []
        if self.missed:
            self.saved_missed += self.missed
            self.missed = 0
        for entry in waiting:
            self.apply(entry)

    def apply(self, entry: tuple[int, int, str | None, int | None]) -> None:
        kind, now, text, number = entry
        if kind == 0:
            self.secret += 1
            return
        if kind == MESSAGE:
            if text is None or len(text) > 200:
                return
            shown = OTHER
            if text in FIXED:
                shown = cut_reason(text) or OTHER
            code = number if number is not None and 0 <= number <= 1_000_000_000 else 0
            if self.last_refusal and now - self.last_refusal[1] <= 1:
                self.retag(self.last_refusal[0], NO_REASON, 0, shown, code)
                self.last_refusal = None
                self.last_message = None
            else:
                self.last_message = (shown, code, now)
            return
        if text is None or len(text) > 128 or number is None:
            return
        spell = number
        if spell < 1 or spell > 2147483647:
            return
        if kind == SENT:
            while self.pending and (len(self.pending) >= 32 or now - self.pending[0]["at"] > 30):  # type: ignore[operator]
                self.pending.pop(0)
            self.forget(text)
            self.pending.append({"guid": text, "spell": spell, "at": now})
            return
        if text in self.done:
            return
        if not self.forget(text):
            return
        self.done.append(text)
        while len(self.done) > 16:
            self.done.pop(0)
        if kind == SUCCEEDED:
            self.settle(spell, "success", False, now)
        elif kind == INTERRUPTED_KIND:
            self.settle(spell, "interrupted", False, now)
        else:
            self.settle(spell, "refused", kind == FAILED, now)

    def forget(self, guid: str) -> dict[str, object] | None:
        for i, e in enumerate(self.pending):
            if e["guid"] == guid:
                return self.pending.pop(i)
        return None

    def make_room(self, spell: int) -> bool:
        victim: int | None = None
        at = 0
        held_victim = False
        for i, row in enumerate(self.spells):
            held = row.id in self.bars
            better = (
                victim is None
                or (held_victim and not held)
                or (held_victim == held and row.last < at)
            )
            if better:
                victim, at, held_victim = i, row.last, held
        if victim is None or (held_victim and spell not in self.bars):
            return False
        self.spells.pop(victim)
        self.dropped += 1
        return True

    def row_of(self, spell: int) -> Row | None:
        for r in self.spells:
            if r.id == spell:
                return r
        if len(self.spells) >= 200 and not self.make_room(spell):
            self.dropped += 1
            return None
        r = Row(spell)
        self.spells.append(r)
        return r

    def settle(self, spell: int, outcome: str, loud: bool, now: int) -> None:
        row = self.row_of(spell)
        if row is None:
            return
        row.attempts += 1
        row.last = now
        if outcome == "success":
            row.successes += 1
            return
        if outcome == "interrupted":
            row.interrupted += 1
            return
        row.refused += 1
        why, kind = NO_REASON, 0
        if loud and self.last_message and now - self.last_message[2] <= 1:
            why, kind = self.last_message[0], self.last_message[1]
            self.last_message = None
        self.tally(row, why, kind, 1)
        self.last_refusal = (row, now) if loud and why == NO_REASON else None

    def tally(self, row: Row, reason: str, kind: int, by: int) -> None:
        for e in row.reasons:
            if e[0] == reason and e[1] == kind:
                e[2] += by  # type: ignore[operator]
                return
        if len(row.reasons) < 6:
            row.reasons.append([reason, kind, by])
        elif by > 0:
            row.other_reasons += by

    def retag(self, row: Row, old: str, old_kind: int, new: str, new_kind: int) -> None:
        for i, e in enumerate(row.reasons):
            if e[0] == old and e[1] == old_kind:
                e[2] -= 1  # type: ignore[operator]
                if e[2] <= 0:  # type: ignore[operator]
                    row.reasons.pop(i)
                self.tally(row, new, new_kind, 1)
                return

    def clear(self) -> None:
        self.spells, self.secret, self.dropped = [], 0, 0
        self.pending, self.done, self.queued = [], [], []
        self.missed = self.saved_missed = 0
        self.last_message = self.last_refusal = None

    # Helpers for the scenarios.
    def row(self, spell: int) -> Row:
        return next(r for r in self.spells if r.id == spell)

    def cast(self, guid: str, spell: int, how: str = "SUCCEEDED") -> None:
        self.queue("UNIT_SPELLCAST_SENT", guid, spell)
        self.queue(f"UNIT_SPELLCAST_{how}", guid, spell)


def cut_reason(text: object) -> str | None:
    """`cutReason`, byte for byte: a lead byte whose sequence the cut would
    split is left out with it."""
    if not isinstance(text, str) or text == "":
        return None
    if any(ord(c) < 32 or ord(c) == 127 or 0x80 <= ord(c) <= 0x9F for c in text):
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


def test_a_sent_cast_that_succeeds_is_an_attempt_and_a_success() -> None:
    m = Intent()
    m.cast("Cast-1", 172)
    m.gather()
    r = m.row(172)
    assert (r.attempts, r.successes, r.refused, r.interrupted) == (1, 1, 0, 0)


def test_an_outcome_with_no_sent_is_not_counted_for_success_or_refusal() -> None:
    """A cast the client repeats itself (a wand, Auto Shot) and a press the
    client refuses before sending: neither side counts, so the figures cannot
    be lopsided."""
    m = Intent()
    m.queue("UNIT_SPELLCAST_SUCCEEDED", "Cast-2", 172)
    m.queue("UNIT_SPELLCAST_FAILED", "Cast-3", 172)
    m.queue("UNIT_SPELLCAST_FAILED_QUIET", "Cast-4", 172)
    m.queue("UNIT_SPELLCAST_INTERRUPTED", "Cast-5", 172)
    m.gather()
    assert m.spells == []


def test_a_wand_that_repeats_with_sent_and_failures_only_adds_balanced_counts() -> None:
    m = Intent()
    for n in range(5):
        m.cast(f"Wand-{n}", 5019, "SUCCEEDED")
    m.cast("Wand-6", 5019, "FAILED_QUIET")
    m.gather()
    r = m.row(5019)
    assert (r.attempts, r.successes, r.refused) == (6, 5, 1)


def test_a_refusal_after_a_sent_takes_the_clients_fixed_message() -> None:
    m = Intent()
    m.queue("UI_ERROR_MESSAGE", text="Out of range.", error_type=267)
    m.cast("Cast-6", 172, "FAILED")
    m.gather()
    r = m.row(172)
    assert (r.attempts, r.refused) == (1, 1)
    assert r.reasons == [["Out of range.", 267, 1]]


def test_a_message_that_comes_after_its_refusal_moves_the_reason() -> None:
    m = Intent()
    m.cast("Cast-7", 172, "FAILED")
    m.queue("UI_ERROR_MESSAGE", text="Not enough mana.", error_type=3)
    m.gather()
    assert m.row(172).reasons == [["Not enough mana.", 3, 1]]
    assert m.row(172).refused == 1


def test_a_quiet_refusal_never_borrows_a_nearby_message() -> None:
    m = Intent()
    m.queue("UI_ERROR_MESSAGE", text="Out of range.", error_type=267)
    m.cast("Cast-8", 172, "FAILED_QUIET")
    m.queue("UI_ERROR_MESSAGE", text="Not ready.", error_type=9)
    m.gather()
    assert m.row(172).reasons == [[NO_REASON, 0, 1]]


def test_a_message_with_a_name_filled_in_is_never_stored() -> None:
    """Only a string equal to one of the client's fixed strings is kept; a
    player's name, a spell's name or any other text is "other reason"."""
    m = Intent()
    for text in ("Sandgraal is too far away.", "You cannot cast Fear on Thrall.", "Out of range"):
        m.queue("UI_ERROR_MESSAGE", text=text, error_type=7)
        m.cast(f"Cast-9-{text[:3]}", 172, "FAILED")
    m.gather()
    saved = [e[0] for e in m.row(172).reasons]
    assert saved == [OTHER], saved
    assert m.row(172).reasons[0][1:] == [7, 3]
    assert all("Sandgraal" not in str(m.row(172).reasons) for _ in [0])


def test_a_press_with_no_message_says_so() -> None:
    m = Intent()
    m.cast("Cast-10", 172, "FAILED")
    m.gather()
    assert m.row(172).reasons == [[NO_REASON, 0, 1]]


def test_one_cast_guid_ends_once() -> None:
    m = Intent()
    m.queue("UNIT_SPELLCAST_SENT", "Cast-11", 172)
    m.queue("UNIT_SPELLCAST_FAILED", "Cast-11", 172)
    m.queue("UNIT_SPELLCAST_FAILED_QUIET", "Cast-11", 172)
    m.queue("UNIT_SPELLCAST_SUCCEEDED", "Cast-11", 172)
    m.gather()
    r = m.row(172)
    assert (r.attempts, r.refused, r.successes) == (1, 1, 0)


def test_an_interruption_is_its_own_count_not_a_refusal() -> None:
    m = Intent()
    m.cast("Cast-12", 172, "INTERRUPTED")
    m.gather()
    r = m.row(172)
    assert (r.attempts, r.refused, r.interrupted) == (1, 0, 1)
    assert r.reasons == []


def test_spam_in_the_global_cooldown_counts_only_what_the_client_sent() -> None:
    m = Intent()
    m.cast("Cast-13", 172)
    for n in range(4):
        m.queue("UI_ERROR_MESSAGE", text="Spell is not ready yet.", error_type=9)
        m.cast(f"Cast-14-{n}", 172, "FAILED")
    m.gather()
    r = m.row(172)
    assert (r.attempts, r.successes, r.refused) == (5, 1, 4)
    assert r.reasons == [["Spell is not ready yet.", 9, 4]]


def test_a_macro_with_several_casts_counts_each_under_its_own_spell() -> None:
    m = Intent()
    m.cast("Cast-15", 172)
    m.cast("Cast-16", 980)
    m.gather()
    assert (m.row(172).attempts, m.row(980).attempts) == (1, 1)


def test_an_event_with_a_secret_value_is_dropped_and_counted() -> None:
    m = Intent()
    m.queue("UNIT_SPELLCAST_SENT", "Cast-17", SECRET)
    m.queue("UNIT_SPELLCAST_SUCCEEDED", SECRET, 172)
    m.queue("UI_ERROR_MESSAGE", text=SECRET, error_type=1)
    m.queue("UI_ERROR_MESSAGE", text="Out of range.", error_type=SECRET)
    m.gather()
    assert m.spells == [] and m.secret == 4


def test_a_message_with_a_control_character_is_other_reason() -> None:
    m = Intent()
    m.queue("UI_ERROR_MESSAGE", text="Out of range.\x07", error_type=1)
    m.cast("Cast-18", 172, "FAILED")
    m.gather()
    assert m.row(172).reasons == [[OTHER, 1, 1]]
    # The cut: a C1 control is refused as the reader's does; a split character goes whole.
    assert cut_reason("bad\u0085text") is None
    long = "é" * 40
    assert cut_reason(long) == "é" * 32 and len((cut_reason(long) or "").encode()) == 64
    assert cut_reason("a" * 63 + "é") == "a" * 63


def test_the_reasons_are_capped_and_the_rest_counted() -> None:
    m = Intent()
    for n in range(8):
        m.queue("UI_ERROR_MESSAGE", text="Out of range.", error_type=100 + n)
        m.cast(f"Cast-19-{n}", 172, "FAILED")
    m.gather()
    r = m.row(172)
    assert len(r.reasons) == 6 and r.other_reasons == 2
    assert sum(e[2] for e in r.reasons) + r.other_reasons == r.refused  # type: ignore[misc]


def test_a_full_table_drops_the_spell_counted_longest_ago_and_keeps_the_bars() -> None:
    m = Intent()
    for spell in range(1, 201):
        m.clock += 1
        m.cast(f"Cast-20-{spell}", spell)
        m.gather()
    m.bars = {1, 2}
    m.clock += 1
    m.cast("Cast-21", 500)
    m.gather()
    ids = {r.id for r in m.spells}
    assert len(m.spells) == 200 and 500 in ids and m.dropped == 1
    assert {1, 2} <= ids and 3 not in ids, "the oldest spell the bars do not hold goes"


def test_a_new_spell_the_bars_do_not_hold_is_dropped_when_every_row_is_held() -> None:
    m = Intent()
    m.bars = set(range(1, 201))
    for spell in range(1, 201):
        m.clock += 1
        m.cast(f"Cast-22-{spell}", spell)
        m.gather()
    m.cast("Cast-23", 900)
    m.gather()
    assert len(m.spells) == 200 and 900 not in {r.id for r in m.spells} and m.dropped == 1


def test_a_full_queue_counts_what_it_could_not_keep_and_clear_empties_both() -> None:
    m = Intent()
    for n in range(2002):
        m.queue("UNIT_SPELLCAST_SENT", f"Cast-24-{n}", 172)
    assert len(m.queued) == 2000 and m.missed == 2
    m.clear()
    assert m.queued == [] and m.missed == 0 and m.saved_missed == 0
    m.gather()
    assert m.spells == []


def test_other_events_and_a_bad_spell_id_are_not_counted() -> None:
    m = Intent()
    m.queue("UNIT_SPELLCAST_START", "Cast-25", 172)
    m.queue("UNIT_SPELLCAST_SENT", "Cast-26", 0)
    m.queue("UNIT_SPELLCAST_FAILED", "Cast-26", 0)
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
    assert "if store . on and not start ( ) then store . dormant" in spec
    assert "gather = function ( event ) if store . on then drain ( )" in spec


def test_dormant_is_the_client_not_being_asked_never_the_switch_off() -> None:
    """A start that fails leaves `on` as saved and sets `dormant`; the Lab's
    reader says "could not be asked" for it."""
    flow = _flow(INTENT)
    spec = g._render(flow.tokens)
    spec = spec[spec.index("ns . Section ( { key = INTENT") :]
    carry = spec[spec.index("carry = function ( saved )") :]
    assert "store . on = false" not in carry.split("return store")[0]
    command = g._body(flow, "ns.IntentCommand")
    assert "store . dormant = " in command and 'state = "could not be turned on: "' in command


def test_the_drain_has_a_timer_out_of_combat_and_more_events() -> None:
    flow = _flow(INTENT)
    rendered = g._render(flow.tokens)
    assert (
        'events = { "PLAYER_ENTERING_WORLD" , "PLAYER_REGEN_ENABLED" , "PLAYER_LOGOUT" }'
        in rendered
    )
    assert "ns . Wake ( INTENT , DRAIN_SECONDS , DRAIN_EVENT )" in g._body(flow, "arm")
    assert 'wake ( "intent" , "PLAYER_REGEN_ENABLED" )' in g._body(_flow(CORE), "WOWLAB")


def test_clear_empties_the_queue_and_missed_too() -> None:
    command = g._body(_flow(INTENT), "ns.IntentCommand")
    clear = command[command.index('word == "clear"') :]
    for part in (
        "queued = { }",
        "missed = 0",
        "store . missed = nil",
        "byId = { }",
        "pending = { }",
    ):
        assert part in clear, part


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
    # The cast's target is the second payload value of a sent cast; never used.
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
    queue = g._body(_flow(INTENT), "queue")
    for word in ("InCombatLockdown", "C_", "GetSpell", "UnitAffectingCombat", "GetTime"):
        assert word not in queue, word
    assert queue.count("time ( )") == 1


def test_a_message_is_kept_only_when_it_equals_a_fixed_string() -> None:
    flow = _flow(INTENT)
    apply = g._body(flow, "apply")
    assert "if fixedTexts ( ) [ text ] then shown = cutReason ( text ) or OTHER_REASON end" in apply
    fixed = g._body(flow, "fixedTexts")
    assert fixed.count("addFixed ( set , ns . String (") == 8
    assert "not string . find ( value" in g._render(
        flow.tokens
    ) or 'string . find ( value , "%%" )' in g._render(flow.tokens)


def test_the_text_filter_matches_the_readers() -> None:
    """ASCII controls and C1 controls as UTF-8, in both the live and the saved cut."""
    flow = _flow(INTENT)
    for label in ("cutReason", "cutSavedReason"):
        body = g._body(flow, label)
        assert 'string . find ( text , "%c" )' in body
        assert 'string . find ( text , "\u00c2[\x80-\x9f]" )' in body


def test_the_section_is_carried_so_a_kept_record_is_never_counted_twice() -> None:
    rendered = g._render(_flow(INTENT).tokens)
    spec = rendered[rendered.index("ns . Section ( { key = INTENT") :]
    assert "carry = function ( saved ) carried ( saved )" in spec
    assert "return store" in spec
    core = g._render(_flow(CORE).tokens)
    assert (
        "section . on_world and section . gather and not section . carry and not section . off"
        in core
    )
    carried = g._body(_flow(INTENT), "carried")
    assert "not byId [ id ]" in carried


def test_the_commands_are_wired_in_core() -> None:
    slash = g._body(_flow(CORE), "WOWLAB")
    assert 'elseif command == "intent" then' in slash
    assert "if ns . IntentCommand ( key ) then" in slash
    assert "/wowlab intent on|off|clear" in CORE.read_text(encoding="utf-8")
    toc = (g.ADDON / "WowLab.toc").read_text(encoding="utf-8").splitlines()
    files = [line for line in toc if line.endswith(".lua")]
    assert files.index("Intent.lua") > files.index("Diagnostics.lua")


def test_the_command_says_what_it_counts_and_that_it_keeps_no_list() -> None:
    text = INTENT.read_text(encoding="utf-8")
    assert "counts only, no list of attempts" in text
    assert "a spell is not told from a macro or a button" in text


def test_the_bounds_match_the_labs_reader() -> None:
    assert labaddon.INTENT_SPELL_LIMIT == 200 and labaddon.INTENT_REASON_LIMIT == 6
    assert labaddon.INTENT_REASON_TEXT_LIMIT == 64
