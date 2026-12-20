#!/usr/bin/env python3
"""Extract the small per-spec spell fixture that grades `templates/<specId>.json`.

The rotation templates cite spell ids and unlocks from real DB2 data at build
12.1.0.69814. This script produces the evidence file the tests replay:
`packages/rotations/tests/fixtures/<specId>-12.1.0.69814.json` -- spell ids,
names, learn levels, whether the spell is passive, its icon, the raw
SpellLevels rows, and the talent-tree nodes each spell sits on with their
point gates and grants. No raw CSVs are committed; the CSVs live in the
gitignored `packages/wow-data/.cache/`.

Rows come from two joins:

1. **Class-baseline and spec rows** -- the recipe in
   `packages/wow-data/scripts/research/derive_spec_spells.py` (M3-00), whose
   helper functions this script imports rather than re-implementing: every
   SkillLineAbility row on the class SkillLine, every SpecializationSpells row
   for the spec, learn level from SpellLevels (DifficultyID 0, SpellLevel then
   BaseLevel). These rows carry `level`. The one exception is how the class
   SkillLine itself is found: `detect_class_skill_line` below uses the
   authoritative SkillRaceClassInfo x SkillLine join (CategoryID 7, class-named
   `DisplayName_lang`) instead of the M3-00 exact-ClassMask majority, which is
   wrong for Hunter, Priest and Druid (PR #55; `.claude/rules/game-data.md`).

2. **Talent-tree nodes** -- the M3-00 recipe does not reach the talent tree,
   and in 12.x most rotational spells (Blade of Justice, Bloodthirst,
   Rampage, Pyroblast, Combustion, ...) have no SkillLineAbility or
   SpecializationSpells row at all. They are nodes of the class TraitTree:
   `SkillLineXTraitTree` (class SkillLine -> TraitTreeID) -> `TraitNode`
   (TraitTreeID) -> `TraitNodeXTraitNodeEntry` -> `TraitNodeEntry` ->
   `TraitDefinition.SpellID`. A node belongs to this spec when it has no
   spec-restricted condition (a shared class-tree node) or when one of its
   `TraitCond` rows with `CondType = 1` names a `SpecSetID` whose
   `SpecSetMember` rows include the spec; conditions are read both directly
   (`TraitNodeXTraitCond`) and through node groups
   (`TraitNodeGroupXTraitNode` -> `TraitNodeGroupXTraitCond`).

   Every node a spell sits on is kept as evidence in `traitNodes`, including
   for a spell that also has a baseline row:

   - `nodeType` (raw `TraitNode.Type`) and `entrySpellIds` (every spell on
     the node's entries; more than one means the player picks one),
   - `traitSubTreeId` (non-zero: a hero-talent node),
   - `overridesSpellId` (raw `TraitDefinition.OverridesSpellID` for this
     spell's entry),
   - `spentGates`: `TraitCond` rows with `CondType = 0` that apply to the
     spec -- a node is available after `spentAmountRequired` points of
     `traitCurrencyId` are spent,
   - `granted`: `TraitCond` rows with `CondType = 2` that apply to the spec
     -- the node is granted without a point.

   A talent row's `level` stays `null`: `level` is the learn level from the
   baseline join and nothing else. The `SpellLevels` rows a talent spell
   carries are kept in `spellLevels` as evidence, not promoted to a learn
   level; docs/DATA_SOURCES.md records them as a talent-UI preview value
   ("A learn level from SpellLevels is not the same claim as reachable as a
   levelling character").

Every row also carries, from its DifficultyID 0 `SpellMisc` row:

- `passive`: `Attributes_0 & 0x40` (the passive attribute). A passive spell
  is never pressed; `null` when the spell has no DifficultyID 0 row.
- `iconFileDataId`: `SpellIconFileDataID`, so a same-name, same-icon pairing
  (an active spell and the passive that grants it) is reviewable.

A spell id that appears in both joins keeps its baseline/spec `source` and
`level`, and gains the talent join's `traitNodes`.

--------------------------------------------------------------------------
Download (run from the repository root; the first seven tables are the
documented M3-00 command, the rest are the talent tables this script adds):

    BUILD=12.1.0.69814; mkdir -p "packages/wow-data/.cache/$BUILD" && \\
    for T in ChrClasses ChrSpecialization SkillLineAbility SpellLevels \\
             SpecializationSpells SpellName SpellMisc \\
             SkillRaceClassInfo SkillLine \\
             SkillLineXTraitTree TraitTree TraitNode TraitNodeEntry \\
             TraitNodeXTraitNodeEntry TraitDefinition TraitCond \\
             TraitNodeXTraitCond TraitNodeGroupXTraitNode \\
             TraitNodeGroupXTraitCond SpecSetMember TraitSubTree; do \\
      curl -sS -A "Mozilla/5.0" -o "packages/wow-data/.cache/$BUILD/$T.csv" \\
        "https://wago.tools/db2/$T/csv?build=$BUILD"; \\
    done

List every spell this spec can have (to choose template ids):

    python3 packages/rotations/scripts/extract_spell_fixture.py --spec 70 --list

Write the fixture for the ids a template uses or cites (every other row in
the spec that shares a name with one of them is included, so duplicate-name
decisions stay reviewable):

    python3 packages/rotations/scripts/extract_spell_fixture.py --spec 70 \\
        --ids 85256,35395,... \\
        --out packages/rotations/tests/fixtures/70-12.1.0.69814.json

then `pnpm exec prettier --write` the output. The output is deterministic:
the same cache and ids give byte-identical JSON.

Python 3.9+, standard library only. Never writes under packages/wow-data/.
--------------------------------------------------------------------------
"""
from __future__ import annotations

import argparse
import csv
import importlib.util
import json
import sys
from collections import defaultdict
from pathlib import Path
from types import ModuleType

REPO_ROOT = Path(__file__).resolve().parents[3]
RESEARCH_SCRIPT = REPO_ROOT / "packages/wow-data/scripts/research/derive_spec_spells.py"
CACHE_ROOT = REPO_ROOT / "packages/wow-data/.cache"
DEFAULT_BUILD = "12.1.0.69814"

RESEARCH_COMMAND = (
    "python3 packages/wow-data/scripts/research/derive_spec_spells.py "
    "--build {build} --spec {spec} --top 999"
)
EXTRACT_COMMAND = (
    "python3 packages/rotations/scripts/extract_spell_fixture.py "
    "--build {build} --spec {spec} --ids {ids} --out {out}"
)

COND_AVAILABLE = "0"
COND_VISIBLE = "1"
COND_GRANTED = "2"

# SpellMisc.Attributes_0 bit 6: the spell is passive.
PASSIVE_ATTRIBUTE = 0x40

# SkillLine.CategoryID for a class "kit" skill line.
SKILL_LINE_CATEGORY_CLASS = "7"


def detect_class_skill_line(build_dir: Path, class_id: int, class_name: str) -> str:
    """The class "kit" SkillLine id, from the authoritative SkillRaceClassInfo x
    SkillLine join, not the exact-ClassMask majority in derive_spec_spells.

    The M3-00 majority vote (`derive_spec_spells.detect_class_skill_line`) is
    wrong for Hunter, Priest and Druid at 12.1.0: their baseline abilities pile
    onto shared SkillLine 810, which has no TraitTree, so the talent join finds
    no nodes. This is the same defect PR #55 (M3-01) fixed for the TypeScript
    data generator; `.claude/rules/game-data.md` records it. We apply the same
    fix here: the class kit is the CategoryID 7 SkillLine whose class-named
    `DisplayName_lang` matches the class and whose `SkillRaceClassInfo.ClassMask`
    includes the class bit. This returns the identical id to the majority vote
    for the ten classes it got right and the correct id for the three it did not.
    """
    class_bit = 1 << (class_id - 1)
    skill_lines = {r["ID"]: r for r in load_csv(build_dir, "SkillLine")}
    candidates: list[str] = []
    seen: set[str] = set()
    for r in load_csv(build_dir, "SkillRaceClassInfo"):
        try:
            class_mask = int(r.get("ClassMask", "0") or "0")
        except ValueError:
            class_mask = 0
        skill_id = r["SkillID"]
        line = skill_lines.get(skill_id)
        if (
            line is not None
            and line.get("CategoryID") == SKILL_LINE_CATEGORY_CLASS
            and (class_mask & class_bit)
            and line.get("DisplayName_lang") == class_name
            and skill_id not in seen
        ):
            seen.add(skill_id)
            candidates.append(skill_id)
    if len(candidates) != 1:
        raise SystemExit(
            f"expected exactly one class SkillLine for {class_name!r} (class {class_id}); "
            f"got {candidates}"
        )
    return candidates[0]


def load_research_module() -> ModuleType:
    spec = importlib.util.spec_from_file_location("derive_spec_spells", RESEARCH_SCRIPT)
    if spec is None or spec.loader is None:
        raise SystemExit(f"cannot import {RESEARCH_SCRIPT}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def csv_path(build_dir: Path, table: str) -> Path:
    path = build_dir / f"{table}.csv"
    if not path.exists():
        raise SystemExit(f"missing {path} -- run the download command at the top of this script")
    return path


def load_csv(build_dir: Path, table: str) -> list[dict]:
    with csv_path(build_dir, table).open(newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def spell_misc_evidence(build_dir: Path, spell_ids: set[int]) -> dict[int, dict]:
    """`passive` and `iconFileDataId` from each spell's first DifficultyID 0 SpellMisc row.

    SpellMisc is large, so it is streamed and only the wanted spells are kept.
    """
    found: dict[int, dict] = {}
    with csv_path(build_dir, "SpellMisc").open(newline="", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            if r["DifficultyID"] != "0":
                continue
            sid = int(r["SpellID"])
            if sid not in spell_ids or sid in found:
                continue
            found[sid] = {
                "passive": (int(r["Attributes_0"]) & PASSIVE_ATTRIBUTE) != 0,
                "iconFileDataId": int(r["SpellIconFileDataID"]),
            }
    return found


def spell_levels_evidence(levels_by_spell: dict[str, list[dict]], spell_id: str) -> list[dict]:
    """Every DifficultyID 0 SpellLevels row for a spell, as integers, sorted."""
    rows = [
        {
            "baseLevel": int(r["BaseLevel"]),
            "spellLevel": int(r["SpellLevel"]),
            "maxLevel": int(r["MaxLevel"]),
        }
        for r in levels_by_spell.get(spell_id, [])
        if r["DifficultyID"] == "0"
    ]
    rows.sort(key=lambda r: (r["spellLevel"], r["baseLevel"], r["maxLevel"]))
    return rows


def baseline_rows(
    d: ModuleType, build_dir: Path, spec_id: int, levels_by_spell: dict[str, list[dict]]
) -> tuple[list[dict], str, int]:
    """Class-baseline and spec rows, using the M3-00 functions verbatim."""
    chr_specialization = d.load_csv(build_dir, "ChrSpecialization")
    skill_line_ability = d.load_csv(build_dir, "SkillLineAbility")
    specialization_spells = d.load_csv(build_dir, "SpecializationSpells")
    chr_classes = d.load_csv(build_dir, "ChrClasses")

    spec_row = next((r for r in chr_specialization if r["ID"] == str(spec_id)), None)
    if spec_row is None:
        raise SystemExit(f"SpecID {spec_id} not found in ChrSpecialization")
    class_id = int(spec_row["ClassID"])
    class_row = next((r for r in chr_classes if r["ID"] == str(class_id)), None)
    if class_row is None:
        raise SystemExit(f"class {class_id} not found in ChrClasses")
    class_skill_line = detect_class_skill_line(build_dir, class_id, class_row["Name_lang"])

    rows: list[dict] = []
    for r in skill_line_ability:
        if r["SkillLine"] == class_skill_line:
            rows.append(
                {
                    "spellId": int(r["Spell"]),
                    "level": d.spell_level(levels_by_spell, r["Spell"]),
                    "source": "class-baseline",
                }
            )
    for r in specialization_spells:
        if r["SpecID"] == str(spec_id):
            rows.append(
                {
                    "spellId": int(r["SpellID"]),
                    "level": d.spell_level(levels_by_spell, r["SpellID"]),
                    "source": "spec",
                }
            )
    return rows, class_skill_line, class_id


def talent_nodes(build_dir: Path, spec_id: int, class_skill_line: str) -> tuple[list[dict], list[str]]:
    """One record per (spell, node) the spec can see, with the node's gates and grants."""
    trees = [
        r["TraitTreeID"]
        for r in load_csv(build_dir, "SkillLineXTraitTree")
        if r["SkillLineID"] == class_skill_line
    ]
    if not trees:
        raise SystemExit(f"no SkillLineXTraitTree row for SkillLine {class_skill_line}")
    tree_ids = set(trees)

    specs_by_set: dict[str, set[str]] = defaultdict(set)
    for r in load_csv(build_dir, "SpecSetMember"):
        specs_by_set[r["SpecSet"]].add(r["ChrSpecializationID"])
    cond = {r["ID"]: r for r in load_csv(build_dir, "TraitCond")}
    conds_by_node: dict[str, list[str]] = defaultdict(list)
    for r in load_csv(build_dir, "TraitNodeXTraitCond"):
        conds_by_node[r["TraitNodeID"]].append(r["TraitCondID"])
    groups_by_node: dict[str, list[str]] = defaultdict(list)
    for r in load_csv(build_dir, "TraitNodeGroupXTraitNode"):
        groups_by_node[r["TraitNodeID"]].append(r["TraitNodeGroupID"])
    conds_by_group: dict[str, list[str]] = defaultdict(list)
    for r in load_csv(build_dir, "TraitNodeGroupXTraitCond"):
        conds_by_group[r["TraitNodeGroupID"]].append(r["TraitCondID"])
    entries_by_node: dict[str, list[str]] = defaultdict(list)
    for r in load_csv(build_dir, "TraitNodeXTraitNodeEntry"):
        entries_by_node[r["TraitNodeID"]].append(r["TraitNodeEntryID"])
    entry = {r["ID"]: r for r in load_csv(build_dir, "TraitNodeEntry")}
    definition = {r["ID"]: r for r in load_csv(build_dir, "TraitDefinition")}

    def applies_to_spec(c: dict) -> bool:
        return c["SpecSetID"] == "0" or str(spec_id) in specs_by_set.get(c["SpecSetID"], set())

    records: list[dict] = []
    for node in load_csv(build_dir, "TraitNode"):
        if node["TraitTreeID"] not in tree_ids:
            continue
        node_id = node["ID"]
        cond_ids = list(conds_by_node.get(node_id, []))
        for group_id in groups_by_node.get(node_id, []):
            cond_ids.extend(conds_by_group.get(group_id, []))
        node_conds = [cond[c] for c in sorted(set(cond_ids), key=int) if c in cond]
        spec_sets = [
            c["SpecSetID"] for c in node_conds if c["CondType"] == COND_VISIBLE and c["SpecSetID"] != "0"
        ]
        if spec_sets and not any(str(spec_id) in specs_by_set.get(s, set()) for s in spec_sets):
            continue

        spent_gates = sorted(
            (
                {
                    "traitCondId": int(c["ID"]),
                    "traitCurrencyId": int(c["TraitCurrencyID"]),
                    "spentAmountRequired": int(c["SpentAmountRequired"]),
                }
                for c in node_conds
                if c["CondType"] == COND_AVAILABLE and applies_to_spec(c) and c["SpentAmountRequired"] != "0"
            ),
            key=lambda g: (g["traitCurrencyId"], g["spentAmountRequired"], g["traitCondId"]),
        )
        granted = sorted(
            (
                {"traitCondId": int(c["ID"]), "grantedRanks": int(c["GrantedRanks"])}
                for c in node_conds
                if c["CondType"] == COND_GRANTED and applies_to_spec(c)
            ),
            key=lambda g: g["traitCondId"],
        )

        node_spells: list[tuple[int, int]] = []
        for entry_id in entries_by_node.get(node_id, []):
            e = entry.get(entry_id)
            if e is None:
                continue
            dfn = definition.get(e["TraitDefinitionID"])
            if dfn is None or dfn["SpellID"] == "0":
                continue
            node_spells.append((int(dfn["SpellID"]), int(dfn["OverridesSpellID"] or "0")))
        entry_spell_ids = sorted({sid for sid, _ in node_spells})

        for spell_id, overrides in node_spells:
            records.append(
                {
                    "spellId": spell_id,
                    "source": "hero-talent" if node["TraitSubTreeID"] != "0" else "talent",
                    "node": {
                        "traitNodeId": int(node_id),
                        "traitTreeId": int(node["TraitTreeID"]),
                        "nodeType": int(node["Type"]),
                        "traitSubTreeId": int(node["TraitSubTreeID"]),
                        "entrySpellIds": entry_spell_ids,
                        "overridesSpellId": overrides,
                        "spentGates": spent_gates,
                        "granted": granted,
                    },
                }
            )
    return records, trees


def union(build: str, spec_id: int) -> tuple[list[dict], dict]:
    d = load_research_module()
    build_dir = CACHE_ROOT / build
    names = {int(r["ID"]): r["Name_lang"] for r in d.load_csv(build_dir, "SpellName")}
    levels_by_spell: dict[str, list[dict]] = defaultdict(list)
    for row in d.load_csv(build_dir, "SpellLevels"):
        levels_by_spell[row["SpellID"]].append(row)

    base, class_skill_line, class_id = baseline_rows(d, build_dir, spec_id, levels_by_spell)
    nodes, trees = talent_nodes(build_dir, spec_id, class_skill_line)

    by_id: dict[int, dict] = {}
    for row in base:
        # First baseline/spec row wins, as in the M3-00 recipe.
        by_id.setdefault(row["spellId"], {"level": row["level"], "source": row["source"]})
    nodes_by_spell: dict[int, dict[int, dict]] = defaultdict(dict)
    for record in nodes:
        sid = record["spellId"]
        by_id.setdefault(sid, {"level": None, "source": record["source"]})
        if record["source"] == "talent" and by_id[sid]["source"] == "hero-talent":
            by_id[sid]["source"] = "talent"
        nodes_by_spell[sid].setdefault(record["node"]["traitNodeId"], record["node"])

    misc = spell_misc_evidence(build_dir, set(by_id))
    rows = [
        {
            "spellId": sid,
            "name": names.get(sid),
            "level": row["level"],
            "source": row["source"],
            "passive": misc.get(sid, {}).get("passive"),
            "iconFileDataId": misc.get(sid, {}).get("iconFileDataId"),
            "spellLevels": spell_levels_evidence(levels_by_spell, str(sid)),
            "traitNodes": [nodes_by_spell[sid][n] for n in sorted(nodes_by_spell[sid])],
        }
        for sid, row in by_id.items()
    ]
    rows.sort(key=lambda r: (r["level"] is None, r["level"] or 0, r["name"] or "", r["spellId"]))
    meta = {"classId": class_id, "classSkillLine": int(class_skill_line), "traitTrees": [int(t) for t in trees]}
    return rows, meta


def describe_nodes(row: dict) -> str:
    parts = []
    for n in row["traitNodes"]:
        gate = max((g["spentAmountRequired"] for g in n["spentGates"]), default=0)
        flags = []
        if gate:
            currencies = sorted({g["traitCurrencyId"] for g in n["spentGates"] if g["spentAmountRequired"] == gate})
            flags.append(f"spent>={gate} currency {'/'.join(str(c) for c in currencies)}")
        if n["granted"]:
            flags.append("granted")
        if len(n["entrySpellIds"]) > 1:
            flags.append(f"choice{n['entrySpellIds']}")
        parts.append(f"node {n['traitNodeId']}" + (f" ({', '.join(flags)})" if flags else ""))
    return "; ".join(parts)


def main() -> None:
    ap = argparse.ArgumentParser(description="Extract a per-spec spell fixture from cached DB2 CSVs.")
    ap.add_argument("--build", default=DEFAULT_BUILD)
    ap.add_argument("--spec", type=int, required=True)
    ap.add_argument("--list", action="store_true", help="print every row for the spec and exit")
    ap.add_argument("--ids", default="", help="comma-separated spell ids the template uses or cites")
    ap.add_argument("--out", default="", help="fixture path to write (JSON)")
    args = ap.parse_args()

    rows, meta = union(args.build, args.spec)

    if args.list:
        print(f"# spec {args.spec} build {args.build} {meta}")
        for r in rows:
            level = "-" if r["level"] is None else str(r["level"])
            passive = "passive" if r["passive"] else "active " if r["passive"] is False else "?      "
            print(
                f"{level:>4}  {r['spellId']:>8}  {r['source']:<14}  {passive}  icon {r['iconFileDataId']}  "
                f"{r['name']}  {describe_nodes(r)}"
            )
        return

    wanted = [int(x) for x in args.ids.split(",") if x.strip()]
    if not wanted or not args.out:
        raise SystemExit("pass --list, or both --ids and --out")
    present = {r["spellId"] for r in rows}
    missing = [sid for sid in wanted if sid not in present]
    if missing:
        raise SystemExit(f"ids not in the derivation for spec {args.spec}: {missing}")
    wanted_names = {r["name"] for r in rows if r["spellId"] in set(wanted)}
    selected = [r for r in rows if r["spellId"] in set(wanted) or r["name"] in wanted_names]

    ids_arg = ",".join(str(sid) for sid in sorted(set(wanted)))
    fixture = {
        "build": args.build,
        "gameVersion": ".".join(args.build.split(".")[:3]),
        "specId": args.spec,
        "source": "wago.tools DB2 CSV exports, build " + args.build,
        "derivation": {
            "baselineAndSpec": RESEARCH_COMMAND.format(build=args.build, spec=args.spec),
            "fixture": EXTRACT_COMMAND.format(build=args.build, spec=args.spec, ids=ids_arg, out=args.out),
        },
        "notes": (
            "Generated; do not hand-edit. Rows are every spell id the template uses or cites plus every "
            "other row for this spec sharing a name with one of them. level is the learn level from the "
            "class-baseline/spec join and is null for every other row. passive is SpellMisc Attributes_0 "
            "& 0x40 and iconFileDataId is SpellIconFileDataID, both from the DifficultyID 0 SpellMisc row "
            "(null when there is none). spellLevels holds the raw DifficultyID 0 SpellLevels rows as "
            "evidence; on a talent spell they are not a learn level. traitNodes holds every talent-tree "
            "node the spell sits on for this spec: spentGates are TraitCond CondType 0 rows (available "
            "after that many points of that currency are spent), granted are TraitCond CondType 2 rows "
            "(the node is granted), and entrySpellIds with more than one id means the player has one of them."
        ),
        **meta,
        "spells": selected,
    }
    out = Path(args.out)
    if not out.is_absolute():
        out = REPO_ROOT / out
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(fixture, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"wrote {out.relative_to(REPO_ROOT)} ({len(selected)} rows)", file=sys.stderr)


if __name__ == "__main__":
    main()
