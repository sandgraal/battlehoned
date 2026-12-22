"""How often a spell a player presses ends in a cast (M25-34, ADR-0047).

The lab-addon's `intent` section holds counts per spell id: presses that
ended in a cast, presses that did not, and the reasons the client gave
(`labaddon.Intent`). This module turns it into what the reports carry
(`IntentSummary`) and joins each spell to the keys whose action slot holds it.

The counts are per spell, not per key, macro or action slot: the client's
cast events do not name the button or macro that was pressed, and the addon
hooks nothing to find out (`docs/LAB_PLAN.md` section 13.1). A spell on two
keys shows the same figures beside both; a macro's casts are counted under
each spell it casts and not as the macro's own. Whether a cast came from a
key, a macro, an addon or the client itself is not told apart [verify].
Pure: reads nothing, writes nothing.
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Final, Literal

from pydantic import BaseModel, ConfigDict

from wowlab_core import keymap, labaddon

MIN_PRESSES: Final = 20
"""Below this many presses of a spell no percentage is given, only the
count. Twenty makes one failure 5% and a lucky run unlikely to read as a
trend; proposed by M25-34 and open to the owner's change."""

NO_REASON: Final = "no reason given"
"""The addon's words for a failure with no client message near it."""

SCOPE_NOTE: Final = (
    "Counted per spell: the game's cast events do not say which key or macro was pressed, so "
    "the same figures show beside every key that casts the spell, and a macro's casts count "
    "under each spell it casts. A cast made by an addon or by the game itself may count too "
    "[verify]."
)

Switch = Literal["never", "on", "off"]


class _Model(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class SpellIntent(_Model):
    """One spell's counts. `failure_share` is None below `MIN_PRESSES`."""

    spell_id: int
    spell_name: str | None
    presses: int
    successes: int
    failures: int
    failure_share: float | None
    top_reason: str | None
    top_reason_count: int | None


class KeyIntent(_Model):
    """A key whose action slot holds `spell_id` (a spell in `spells`)."""

    key: str
    command: str
    spell_id: int


class IntentSummary(_Model):
    """`intent` of a character report. `switch`: "never" (the record has no
    intent section, or it holds nothing and was never on), "on", or "off"
    (turned off; the counts it kept are shown)."""

    switch: Switch
    since: int | None
    minimum_presses: int
    secret: int
    dropped: int
    spells: list[SpellIntent]
    keys: list[KeyIntent]
    scope_note: str
    how_to_turn_on: str


HOW_TO_TURN_ON: Final = "Type /wowlab intent on in the game, play, then log out or /reload."


def _switch(section: labaddon.Intent | None) -> Switch:
    if section is None:
        return "never"
    if section.on:
        return "on"
    return "off" if section.spells or section.since is not None else "never"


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
    names = {k.holds.id: k.holds.name for k in keys if k.holds is not None and k.holds.id}
    spells: list[SpellIntent] = []
    if found is not None and switch != "never":
        for s in sorted(found.spells, key=lambda s: (-s.presses, s.id)):
            top = max(s.reasons, key=lambda r: r.count, default=None)
            enough = s.presses >= MIN_PRESSES
            spells.append(
                SpellIntent(
                    spell_id=s.id,
                    spell_name=names.get(s.id),
                    presses=s.presses,
                    successes=s.successes,
                    failures=s.failures,
                    failure_share=s.failures / s.presses if enough else None,
                    top_reason=top.text if top is not None and s.failures else None,
                    top_reason_count=top.count if top is not None and s.failures else None,
                )
            )
    counted = {s.spell_id for s in spells}
    joined = [
        KeyIntent(key=k.key, command=k.command, spell_id=k.holds.id)
        for k in keys
        if k.holds is not None and k.holds.type == "spell" and k.holds.id in counted
    ]
    return IntentSummary(
        switch=switch,
        since=found.since if found is not None and switch != "never" else None,
        minimum_presses=MIN_PRESSES,
        secret=(found.secret or 0) if found is not None else 0,
        dropped=(found.dropped or 0) if found is not None else 0,
        spells=spells,
        keys=joined,
        scope_note=SCOPE_NOTE,
        how_to_turn_on=HOW_TO_TURN_ON,
    )


def words(spell: SpellIntent) -> str:
    """One spell's line: the rate when there are enough presses, else the
    count alone (`MIN_PRESSES`)."""
    why = f": {spell.top_reason}" if spell.top_reason and spell.failures else ""
    if spell.failure_share is None:
        return f"{spell.failures} failed of {spell.presses} presses (too few to give a rate){why}"
    if spell.failures == 0:
        return f"Never failed in {spell.presses} presses"
    percent = round(spell.failure_share * 100)
    return f"Fails {percent}% of the time ({spell.failures} of {spell.presses}){why}"


def lines(summary: IntentSummary) -> list[str]:
    """The text form's lines for a character report."""
    if summary.switch == "never":
        return [f"Cast intent: not recorded. {summary.how_to_turn_on}"]
    out = [
        f"Cast intent ({'on' if summary.switch == 'on' else 'off, earlier counts'}): "
        f"{len(summary.spells)} spells"
    ]
    for s in summary.spells:
        name = s.spell_name or f"spell {s.spell_id}"
        out.append(f"  {name}: {words(s)}")
    return out
