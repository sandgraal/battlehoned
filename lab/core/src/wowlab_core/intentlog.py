"""How often a spell a player casts is refused or interrupted (M25-34, ADR-0047).

The lab-addon's `intent` section holds counts per spell id: the attempts the
game reported (a cast the client sent that then ended) and how they ended,
with the reasons of the refusals (`labaddon.Intent`). This module turns it
into what the reports carry (`IntentSummary`) and joins each spell to the keys
whose action slot holds it, or, for a macro, whose body casts it.

The words are one source for the CLI and the site: every line the site draws
is a string made here.

What the figures are, and are not (`docs/LAB_PLAN.md` section 13.1):

- Per spell, never per key or macro: the client's cast events do not name the
  button or macro that was pressed. The same figures show beside every key
  that casts the spell, a macro's lines are those of the spells its body
  names, and a cast made by a macro, an addon, a shared key or the game
  itself is counted like any other [verify].
- "Attempts the game reported": a cast the client sent that ended in a
  success, a refusal or an interruption. A press the client refuses without
  sending a cast is not seen.
- As of the last logout or `/reload`: the addon's file is written then.

One rule gives the three states of a spell with enough attempts: refused
share at least `FAILING_FROM` of the attempts reads "Fails N% of the time";
under it, "Rarely fails". Under `MIN_ATTEMPTS` attempts there is a count and
no percentage. Pure: reads nothing, writes nothing.
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Final, Literal

from pydantic import BaseModel, ConfigDict

from wowlab_core import keymap, labaddon, macrocheck

MIN_ATTEMPTS: Final = 20
"""Below this many attempts of a spell no percentage is given, only the count.
Twenty makes one refusal 5% and a lucky run unlikely to read as a trend;
proposed by M25-34 and open to the owner's change."""

FAILING_FROM: Final = 0.05
"""A spell with at least `MIN_ATTEMPTS` attempts whose refused share is at
least this reads "Fails N% of the time"; under it, "Rarely fails". One rule
for both, written in `docs/LAB_PLAN.md` section 13.1."""

NO_REASON: Final = "no reason given"
"""The addon's words for a refusal with no client message beside it."""

SCOPE_NOTE: Final = (
    "Counts are per spell, not per key or macro: the game's cast events do not say which "
    "button or macro was pressed. The same figures show beside every key that casts the spell, "
    "and a macro shows the spells its body casts. Casts from macros, addons and shared keys "
    "are included; a refusal the game does not report is not seen [verify]."
)

HOW_TO_TURN_ON: Final = (
    "Cast intent is not recorded. In the game type /wowlab intent on, play, then log out "
    "or /reload."
)

NOT_ASKED: Final = "The game could not be asked for cast events, so nothing is counted: {why}."

Switch = Literal["never", "on", "off", "dormant"]
State = Literal["few", "failing", "fine"]


class _Model(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class SpellIntent(_Model):
    """One spell's counts and the words for them. `refused_share` is None
    below `MIN_ATTEMPTS`; `state` and `text` follow the one rule."""

    spell_id: int
    spell_name: str | None
    attempts: int
    successes: int
    refused: int
    interrupted: int
    refused_share: float | None
    state: State
    top_reason: str | None
    text: str


class KeyIntent(_Model):
    """What a key shows. `spells`: the counted spells it casts (one for a
    spell key, those its body names for a macro key), each a `SpellIntent`
    in the summary. `why_none` says why a key that could have a line has none
    (never cast since counting began, another rank, a pet, a macro naming no
    counted spell); None when it has lines."""

    key: str
    command: str
    via: Literal["spell", "macro"]
    spells: list[int]
    why_none: str | None


class IntentSummary(_Model):
    """`intent` of a character report. `switch`: "never" (the record has no
    intent section, or it holds nothing and was never on), "on", "off" (turned
    off; the counts it kept are shown) or "dormant" (the client could not be
    asked for cast events: not the same as off)."""

    switch: Switch
    since: int | None
    minimum_attempts: int
    secret: int
    dropped: int
    missed: int
    spells: list[SpellIntent]
    keys: list[KeyIntent]
    status: str
    limits: str | None
    scope_note: str
    how_to_turn_on: str


def _date(epoch: int) -> str:
    return datetime.fromtimestamp(epoch, tz=UTC).strftime("%Y-%m-%d")


def _switch(section: labaddon.Intent | None) -> Switch:
    if section is None:
        return "never"
    if section.dormant is not None:
        return "dormant"
    if section.on:
        return "on"
    return "off" if section.spells or section.since is not None else "never"


def _top(spell: labaddon.IntentSpell) -> tuple[str | None, int]:
    top = max(spell.reasons, key=lambda r: r.count, default=None)
    if top is None or spell.refused == 0:
        return None, 0
    return top.text, top.count


def words(
    attempts: int, successes: int, refused: int, interrupted: int, top_reason: str | None
) -> tuple[State, float | None, str]:
    """The state, the refused share (None below `MIN_ATTEMPTS`) and the line
    for one spell: the one rule."""
    why = f" ({top_reason})" if top_reason and refused else ""
    cut = f"; {interrupted} interrupted" if interrupted else ""
    if attempts < MIN_ATTEMPTS:
        text = (
            f"{refused} of {attempts} attempts the game reported {'was' if refused == 1 else 'were'} "
            f"refused{cut} (too few attempts to give a rate){why}"
        )
        return "few", None, text
    share = refused / attempts
    if share >= FAILING_FROM:
        pct = round(share * 100)
        return (
            "failing",
            share,
            f"Fails {pct}% of the time: {refused} of {attempts} attempts the game reported "
            f"{'was' if refused == 1 else 'were'} refused{cut}{why}",
        )
    if refused == 0:
        return "fine", share, f"No refusals in {attempts} attempts the game reported{cut}"
    return (
        "fine",
        share,
        f"Rarely fails: {refused} of {attempts} attempts the game reported "
        f"{'was' if refused == 1 else 'were'} refused{cut}{why}",
    )


def _macro_spells(record: labaddon.CharDB, index: int) -> list[int] | None:
    """The spell ids the body of macro `index` names (every rank with the
    name), None when the record does not hold that macro or a spellbook."""
    if not isinstance(record, labaddon.CharDBV5) or not isinstance(record.macros, labaddon.Macros):
        return None
    body = next((m.body for m in record.macros.list_ if m.index == index), None)
    book = getattr(record, "spellbook", None)
    if body is None or not isinstance(book, labaddon.Spellbook):
        return None
    wanted = {
        name.casefold()
        for line in body.splitlines()
        for name in macrocheck.spell_names(line.strip())
    }
    return [
        i.spell_id
        for i in book.list_
        if i.spell_id is not None and i.spell_name is not None and i.spell_name.casefold() in wanted
    ]


def summarize(
    record: labaddon.CharDB | None, keys: Sequence[keymap.KeyRow]
) -> IntentSummary | None:
    """None without a lab-addon record at all (nothing to say); else the
    summary, with `switch` "never" when the addon wrote no intent section."""
    if record is None:
        return None
    section = record.intent if isinstance(record, labaddon.CharDBV5) else None
    found = section if isinstance(section, labaddon.Intent) else None
    switch = _switch(found)
    names = {
        k.holds.id: k.holds.name
        for k in keys
        if k.holds is not None and k.holds.type == "spell" and k.holds.id
    }
    book = getattr(record, "spellbook", None)
    if isinstance(book, labaddon.Spellbook):
        for item in book.list_:
            if item.spell_id is not None and item.spell_name is not None:
                names.setdefault(item.spell_id, item.spell_name)
    spells: list[SpellIntent] = []
    if found is not None and switch != "never":
        for s in sorted(found.spells, key=lambda s: (-s.attempts, s.id)):
            top, _ = _top(s)
            state, share, text = words(s.attempts, s.successes, s.refused, s.interrupted, top)
            spells.append(
                SpellIntent(
                    spell_id=s.id,
                    spell_name=names.get(s.id),
                    attempts=s.attempts,
                    successes=s.successes,
                    refused=s.refused,
                    interrupted=s.interrupted,
                    refused_share=share,
                    state=state,
                    top_reason=top,
                    text=text,
                )
            )
    counted = {s.spell_id for s in spells}
    joined: list[KeyIntent] = []
    for k in keys:
        held = k.holds
        if held is None or switch == "never":
            continue
        if held.type == "spell" and held.id is not None:
            ids, via = [held.id], "spell"
        elif held.type == "macro" and held.sub_type == "spell" and held.id is not None:
            ids, via = [held.id], "macro"  # a macro slot showing a spell: that spell
        elif held.type == "macro" and held.id is not None:
            named = _macro_spells(record, held.id)
            ids, via = named or [], "macro"
        elif held.type is not None and held.type.startswith("pet"):
            joined.append(
                KeyIntent(
                    key=k.key,
                    command=k.command,
                    via="spell",
                    spells=[],
                    why_none="A pet's abilities are not counted: only the player's own casts are.",
                )
            )
            continue
        else:
            continue
        hit = [i for i in dict.fromkeys(ids) if i in counted]
        if hit:
            why = None
        elif via == "macro":
            why = (
                "No spell this macro's body names has counted attempts: it names none the "
                "spellbook knows, or none was cast since counting began."
            )
        else:
            why = (
                "No attempts counted for this spell: not cast since counting began, or the "
                "game reports it under another rank's id [verify]."
            )
        joined.append(KeyIntent(key=k.key, command=k.command, via=via, spells=hit, why_none=why))  # type: ignore[arg-type]
    since = found.since if found is not None and switch != "never" else None
    since_words = f", counted since {_date(since)}" if since is not None else ""
    if switch == "never":
        status = HOW_TO_TURN_ON
    elif switch == "dormant":
        status = NOT_ASKED.format(why=found.dormant if found is not None else "")
    else:
        state_words = "on" if switch == "on" else "off (the counts it kept are shown)"
        status = f"Cast intent is {state_words}: as of your last logout or /reload{since_words}."
    missed = (found.missed or 0) if found is not None else 0
    dropped = (found.dropped or 0) if found is not None else 0
    secret = (found.secret or 0) if found is not None else 0
    limits = []
    if missed:
        limits.append(f"{missed} events were not kept because the addon's queue was full")
    if dropped:
        limits.append(f"{dropped} attempts were not kept because it already held 200 spells")
    if secret:
        limits.append(f"{secret} events were dropped because the game hides their values")
    return IntentSummary(
        switch=switch,
        since=since,
        minimum_attempts=MIN_ATTEMPTS,
        secret=secret,
        dropped=dropped,
        missed=missed,
        spells=spells,
        keys=joined,
        status=status,
        limits=("; ".join(limits) + ".") if limits else None,
        scope_note=SCOPE_NOTE,
        how_to_turn_on=HOW_TO_TURN_ON,
    )


def lines(summary: IntentSummary) -> list[str]:
    """The text form's lines for a character report: none when the switch was
    never on (the report's notes carry that line)."""
    if summary.switch == "never":
        return []
    out = [summary.status]
    if summary.limits:
        out.append(summary.limits)
    for s in summary.spells:
        name = s.spell_name or f"spell {s.spell_id}"
        out.append(f"  {name}: {s.text}")
    return out
