#!/usr/bin/env python3
"""Research script for M3-00: derive "spells for spec S at level N" from
wago.tools DB2 CSV exports, and print a table for one spec so the recipe in
docs/DATA_SOURCES.md can be checked against real data.

This is a throwaway research artifact, not the M3-01 pipeline
(`scripts/build-from-wago.ts`). It is committed only as documentation of
method: the exact columns and joins that produced the evidence in
docs/DATA_SOURCES.md. It never writes anything under packages/wow-data/data/.

--------------------------------------------------------------------------
ONE-COMMAND CLEAN-CACHE DOWNLOAD (documented here per M3-00 verification;
run from the repository root). Populates packages/wow-data/.cache/<build>/
with every CSV this script reads. No API key; no observed rate limit for
this handful of tables. `build` defaults to the current live retail build,
which you can confirm first with:

    curl -sS https://wago.tools/api/builds/wow/latest
    # => {"product":"wow","version":"12.1.0.69814", ...}

Then, in one command:

    BUILD=12.1.0.69814; \
    mkdir -p "packages/wow-data/.cache/$BUILD" && \
    for T in ChrClasses ChrSpecialization SkillLineAbility SpellLevels \
             SpecializationSpells SpellName SpellMisc; do \
      curl -sS -A "Mozilla/5.0" \
        -o "packages/wow-data/.cache/$BUILD/$T.csv" \
        "https://wago.tools/db2/$T/csv?build=$BUILD"; \
    done

A plain `curl` without a browser-like User-Agent also works against
`/db2/<Table>/csv` (this is a plain CSV attachment endpoint, not the
Cloudflare-fronted HTML page); the `-A` above is kept only for parity with
the HTML-page fetches used during research (see docs/DATA_SOURCES.md).

Then run this script:

    python3 packages/wow-data/scripts/research/derive_spec_spells.py \
        --build 12.1.0.69814 --spec 70 --top 25

Python 3.9+, standard library only (csv, argparse, pathlib, collections).
--------------------------------------------------------------------------
"""
from __future__ import annotations

import argparse
import csv
from collections import Counter, defaultdict
from pathlib import Path

CACHE_ROOT = Path(__file__).resolve().parents[2] / ".cache"


def load_csv(build_dir: Path, table: str) -> list[dict]:
    path = build_dir / f"{table}.csv"
    if not path.exists():
        raise SystemExit(
            f"missing {path} -- run the download command documented at the "
            f"top of this script first"
        )
    with path.open(newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def spell_level(levels_by_spell: dict[str, list[dict]], spell_id: str) -> int | None:
    """Effective character level a spell is learned at, or None if the DB2
    data does not fix one (talent-gated, passive component, or a spell with
    no SpellLevels row at all -- see "ambiguities" in docs/DATA_SOURCES.md).

    Only DifficultyID == "0" rows apply to character-level learning; other
    DifficultyID values are encounter/instance scaling entries unrelated to
    when a player learns the spell (observed: 34351 of 34488 SpellLevels
    rows in build 12.1.0.69814 are DifficultyID 0; the rest are 2/4/5/7/14/
    18/23/149/151).
    """
    rows = [r for r in levels_by_spell.get(spell_id, []) if r["DifficultyID"] == "0"]
    if not rows:
        return None
    row = rows[0]
    spell_level = int(row["SpellLevel"])
    base_level = int(row["BaseLevel"])
    if spell_level > 0:
        return spell_level
    if base_level > 0:
        return base_level
    return None


def detect_class_skill_line(skill_line_ability: list[dict], class_id: int) -> str:
    """The class "kit" SkillLine id is not named anywhere in ChrClasses --
    there is no column pointing from ChrClasses to it. We detect it the way
    SkillLineAbility itself encodes single-class rows: ClassMask is a
    bitmask (bit (class_id - 1)); the class kit lives on the SkillLine with
    the most rows whose ClassMask is *exactly* that single bit (shared
    weapon-skill / racial SkillLines carry combined masks across many
    classes and lose this count heavily). For Paladin (class_id=2, bit=2)
    in build 12.1.0.69814 this gives SkillLine 800 with 47 rows versus the
    next highest at 16 -- an unambiguous majority.
    """
    class_bit = str(1 << (class_id - 1))
    counts = Counter(
        row["SkillLine"] for row in skill_line_ability if row["ClassMask"] == class_bit
    )
    if not counts:
        raise SystemExit(f"no exact-ClassMask rows found for class_id={class_id}")
    return counts.most_common(1)[0][0]


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--build", default=None, help="wago.tools build, e.g. 12.1.0.69814")
    ap.add_argument("--spec", type=int, default=70, help="SpecID, default 70 (Retribution)")
    ap.add_argument("--top", type=int, default=25, help="rows to print, default 25")
    args = ap.parse_args()

    if args.build:
        build_dir = CACHE_ROOT / args.build
    else:
        candidates = sorted(p for p in CACHE_ROOT.glob("*") if p.is_dir())
        if not candidates:
            raise SystemExit(f"no cached build under {CACHE_ROOT}; pass --build")
        build_dir = candidates[-1]

    chr_classes = load_csv(build_dir, "ChrClasses")
    chr_specialization = load_csv(build_dir, "ChrSpecialization")
    skill_line_ability = load_csv(build_dir, "SkillLineAbility")
    spell_levels = load_csv(build_dir, "SpellLevels")
    specialization_spells = load_csv(build_dir, "SpecializationSpells")
    spell_name = load_csv(build_dir, "SpellName")

    names = {row["ID"]: row["Name_lang"] for row in spell_name}
    levels_by_spell: dict[str, list[dict]] = defaultdict(list)
    for row in spell_levels:
        levels_by_spell[row["SpellID"]].append(row)

    spec_row = next((r for r in chr_specialization if r["ID"] == str(args.spec)), None)
    if spec_row is None:
        raise SystemExit(f"SpecID {args.spec} not found in ChrSpecialization")
    class_id = int(spec_row["ClassID"])
    class_row = next(r for r in chr_classes if r["ID"] == str(class_id))
    print(
        f"# Spec {args.spec} = {spec_row['Name_lang']!r} "
        f"(class {class_id} = {class_row['Name_lang']!r}), build {build_dir.name}"
    )

    class_skill_line = detect_class_skill_line(skill_line_ability, class_id)
    print(f"# Detected class SkillLine = {class_skill_line}")

    rows: list[dict] = []

    # 1) Class-baseline spells: every SkillLineAbility row on the class
    #    SkillLine. Do NOT also require ClassMask == the class bit here: in
    #    build 12.1.0.69814, SkillLine 800 (Paladin) carries 47 rows with
    #    ClassMask=2 and 19 rows with ClassMask=0 -- among the ClassMask=0
    #    rows are core leveling abilities (Judgment 327977, Flash of Light
    #    19750, Hammer of Justice 853, Consecration 26573). ClassMask is
    #    evidently not populated on every row once the SkillLine itself is
    #    class-exclusive; filtering on it here would silently drop real
    #    leveling spells. ClassMask is still the right signal for *finding*
    #    the class SkillLine in the first place (see detect_class_skill_line)
    #    because there it is compared across many SkillLines at once, where
    #    the class-exclusive one has an overwhelming majority regardless of
    #    the ClassMask=0 rows sitting alongside it.
    for r in skill_line_ability:
        if r["SkillLine"] != class_skill_line:
            continue
        spell_id = r["Spell"]
        rows.append(
            {
                "spellId": spell_id,
                "name": names.get(spell_id, "?"),
                "level": spell_level(levels_by_spell, spell_id),
                "source": "class-baseline",
                "acquireMethod": r["AcquireMethod"],
                "supercedesSpell": r["SupercedesSpell"],
                "overrides": None,
            }
        )

    # 2) Spec-specific spells: SpecializationSpells rows for this SpecID.
    for r in specialization_spells:
        if r["SpecID"] != str(args.spec):
            continue
        spell_id = r["SpellID"]
        overrides = r["OverridesSpellID"]
        rows.append(
            {
                "spellId": spell_id,
                "name": names.get(spell_id, "?"),
                "level": spell_level(levels_by_spell, spell_id),
                "source": "spec",
                "acquireMethod": None,
                "supercedesSpell": None,
                "overrides": overrides if overrides != "0" else None,
            }
        )

    # Flag spell names that appear more than once (rank supersession /
    # override ambiguity -- see docs/DATA_SOURCES.md "ambiguities").
    name_counts = Counter(r["name"] for r in rows)

    leveled = [r for r in rows if r["level"] is not None]
    unleveled = [r for r in rows if r["level"] is None]
    leveled.sort(key=lambda r: (r["level"], r["spellId"]))

    print(f"\n# {len(leveled)} spells with a fixed learn level, "
          f"{len(unleveled)} without one (talent/passive-gated). "
          f"Showing first {args.top} by level:\n")
    header = f"{'level':>5}  {'spellId':>8}  {'source':<14}  {'name':<32}  flags"
    print(header)
    print("-" * len(header))
    for r in leveled[: args.top]:
        flags = []
        if name_counts[r["name"]] > 1:
            flags.append("DUPLICATE-NAME")
        if r["overrides"]:
            flags.append(f"overrides={r['overrides']}")
        if r["supercedesSpell"] and r["supercedesSpell"] != "0":
            flags.append(f"supercedes={r['supercedesSpell']}")
        print(
            f"{r['level']:>5}  {r['spellId']:>8}  {r['source']:<14}  "
            f"{r['name']:<32}  {', '.join(flags)}"
        )

    dup_names = sorted(n for n, c in name_counts.items() if c > 1)
    if dup_names:
        print(f"\n# Duplicate names across different spellIds (needs manual "
              f"resolution before this feeds a rotation template): {dup_names}")


if __name__ == "__main__":
    main()
