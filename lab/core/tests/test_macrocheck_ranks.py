"""`macros check`'s lower-rank finding, suggested texts and shared mouseover
condition (M28-07).

Every record and macro here is CONSTRUCTED: the real captures hold no macro
that names a rank. The spellbook is the real capture's with its item list
replaced.
"""

from __future__ import annotations

import pytest
from test_m25_28_macrocheck_subtyped_slots import _load, _raw

from battlehoned import macrocheck, wtfconfig

SPELLS = (
    ("Heal", 4),
    ("Heal", 2),
    ("Healing Wave", 5),
    ("Greater Heal", 1),
    ("Flash Heal", 1),
    ("Lesser Healing Wave", 1),
)


def _check(*bodies: str) -> macrocheck.CheckResult:
    raw = _raw()
    book = raw["spellbook"]
    item = book["list"][0]
    book["list"] = [
        {**item, "spell_name": name, "subtext": f"Rank {rank}"} for name, rank in SPELLS
    ]
    lines: list[bytes] = []
    for i, body in enumerate(bodies, start=1):
        lines.append(b'VER 3 %016X "m%d" "134400"' % (i, i))
        lines += [x.encode() for x in body.split("\n")]
        lines.append(b"END")
    doc = wtfconfig.parse_macros(b"\r\n".join(lines) + b"\r\n")
    macros = [macrocheck.SourceMacro(scope="character", file="x", macro=m) for m in doc.macros]
    return macrocheck.check(macros, _load(raw))


def _ranks(result: macrocheck.CheckResult) -> list[str]:
    return [f.detail for f in result.findings if f.rule == "lower-rank"]


@pytest.mark.parametrize("name", ["Greater Heal", "Flash Heal", "Lesser Healing Wave"])
def test_a_longer_name_is_never_read_as_the_shorter_one(name: str) -> None:
    result = _check(f"/cast [@target] {name}(Rank 1)")
    assert _ranks(result) == []
    assert result.suggestions == []


@pytest.mark.parametrize(
    ("body", "want"),
    [
        ("/cast Heal(Rank 1)", "/cast Heal(Rank 4)"),
        (
            "/cast [help]Heal(Rank 1); Healing Wave(Rank 1)",
            "/cast [help]Heal(Rank 4); Healing Wave(Rank 5)",
        ),
        (
            "/castsequence reset=3 Heal(Rank 1), !Heal(Rank 2)",
            "/castsequence reset=3 Heal(Rank 4), !Heal(Rank 4)",
        ),
        (
            "/castrandom [mod] !Heal(Rank 3),Heal(Rank 4)",
            "/castrandom [mod] !Heal(Rank 4),Heal(Rank 4)",
        ),
        (
            "#showtooltip Heal(Rank 1)\n/say Heal(Rank 1)",
            "#showtooltip Heal(Rank 4)\n/say Heal(Rank 1)",
        ),
    ],
)
def test_a_lower_rank_is_raised_where_it_is_named(body: str, want: str) -> None:
    result = _check(body)
    [suggestion] = result.suggestions
    assert (suggestion.current, suggestion.body) == (body, want)
    assert _ranks(result)


def test_the_highest_rank_and_another_word_are_left_alone() -> None:
    result = _check("/cast Heal(Rank 4)", "/cast Heal(Rang 1)", "/cast Heal")
    assert _ranks(result) == []
    assert result.suggestions == []


def test_a_suggestion_also_moves_a_late_showtooltip() -> None:
    [suggestion] = _check("/cast Heal(Rank 1)\n#showtooltip").suggestions
    assert suggestion.body == "#showtooltip\n/cast Heal(Rank 4)"
    assert suggestion.changes == [
        "use the highest rank you know",
        "move #showtooltip to the first line",
    ]


def test_no_suggestion_over_the_length_limit() -> None:
    assert _check("/cast Heal(Rank 1)\n/say " + "x" * 260).suggestions == []


def test_the_mouseover_condition_needs_three_macros() -> None:
    body = "/cast [@mouseover,harm][] Heal"
    assert _check(body, body).mouseover is None
    shared = _check(body, body, body, "/cast [@mouseover,help] Heal").mouseover
    assert shared == macrocheck.Mouseover(condition="[@mouseover,harm][]", macros=3)
