"""Grades for `scripts/gen_sync_schema.py` and the files it writes (M26-05, M26-11).

The committed `web/src/generated/sync-schema.json` and `sync.ts` must be what
the generator writes from `battlehoned.syncpacket` today (the `--check` test
below is the drift gate CI runs). The round-trip test takes a constructed
packet through `model_dump`, the committed JSON Schema (checked by a small
validator written here, independent of the generator) and the committed
TypeScript interfaces, so a key the Python writes that the web types do not
declare, or a value outside a declared literal, fails here. For
`reports.ts` (M26-11), every committed report fixture under
`web/fixtures/reports/` (the commands' output on the captured install,
`scripts/gen_report_fixtures.py`) is read back through the committed types.

Every other packet and schema node here is constructed; the names are made up.
"""

from __future__ import annotations

import importlib.util
import json
import re
import sys
from datetime import UTC, datetime
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest

from battlehoned import syncpacket
from battlehoned.syncpacket import (
    BindsSummary,
    CharacterRef,
    CharacterSnapshot,
    ClassRecord,
    GearItem,
    Killer,
    MatchSummary,
    OpponentRecord,
    PlayerFigures,
    ReportItem,
    SyncPacket,
    TeamScore,
    make_match_id,
)

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "gen_sync_schema.py"
SCHEMA_FILE = ROOT / "web" / "src" / "generated" / "sync-schema.json"
TS_FILE = ROOT / "web" / "src" / "generated" / "sync.ts"
REPORTS_TS_FILE = ROOT / "web" / "src" / "generated" / "reports.ts"
REPORT_FIXTURES = ROOT / "web" / "fixtures" / "reports"


def _load() -> ModuleType:
    spec = importlib.util.spec_from_file_location("gen_sync_schema", SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


gen = _load()


def constructed_packet() -> SyncPacket:
    me = CharacterRef(name="Constructedtwink", realm="Constructed Realm", region="eu")
    start = datetime(2026, 12, 13, 20, 0, tzinfo=UTC)
    match = MatchSummary(
        match_id=make_match_id(me, "Arathi Basin", start),
        character=me,
        map_name="Arathi Basin",
        kind="battleground",
        bracket="20-29",
        started_at=start,
        duration_seconds=900,
        result="loss",
        status="provisional",
        player=PlayerFigures(damage=1, healing=2, killing_blows=3, deaths=4),
        killers=[Killer(name="Constructedfoe", spell="Fireball", at_seconds=12.5)],
        opponents=[
            OpponentRecord(name="Constructedfoe", class_name="MAGE", fights=2, wins=1, losses=1)
        ],
        classes=[ClassRecord(class_name="MAGE", opponents=4, wins=1, losses=1)],
        team_score=TeamScore(player_team=1, enemy_team=3),
    )
    snapshot = CharacterSnapshot(
        character=me,
        taken_at=start,
        level=29,
        class_name="PALADIN",
        gear=[GearItem(slot="chest", item_id=4321, gem_ids=[1, 2])],
        talents="constructed",
        binds=BindsSummary(binds=1, account_macros=2, character_macros=3),
    )
    return SyncPacket(
        client_version="0.7.0",
        scopes=["matches", "gear_talents", "binds_macros"],
        items=[match, snapshot],
    )


# --- an independent validator for the subset of JSON Schema Pydantic writes ---


def _resolve(schema: dict[str, Any], node: dict[str, Any]) -> dict[str, Any]:
    while "$ref" in node:
        node = schema["$defs"][node["$ref"].removeprefix("#/$defs/")]
    return node


def validate(schema: dict[str, Any], node: dict[str, Any], value: Any, where: str = "$") -> None:
    node = _resolve(schema, node)
    for union in ("anyOf", "oneOf"):
        if union in node:
            errors = []
            passed = 0
            for part in node[union]:
                try:
                    validate(schema, part, value, where)
                    passed += 1
                except AssertionError as error:
                    errors.append(str(error))
            assert passed >= 1, f"{where}: no {union} branch: {errors}"
            if union == "oneOf":
                assert passed == 1, f"{where}: {passed} oneOf branches"
            return
    if "const" in node:
        assert value == node["const"], f"{where}: {value!r} != {node['const']!r}"
    if "enum" in node:
        assert value in node["enum"], f"{where}: {value!r} not in {node['enum']}"
    kind = node.get("type")
    checks = {
        "string": lambda v: isinstance(v, str),
        "integer": lambda v: isinstance(v, int) and not isinstance(v, bool),
        "number": lambda v: isinstance(v, int | float) and not isinstance(v, bool),
        "boolean": lambda v: isinstance(v, bool),
        "null": lambda v: v is None,
        "array": lambda v: isinstance(v, list),
        "object": lambda v: isinstance(v, dict),
    }
    if kind is not None:
        assert checks[kind](value), f"{where}: {value!r} is not {kind}"
    if "minimum" in node:
        assert value >= node["minimum"], where
    if "maximum" in node:
        assert value <= node["maximum"], where
    if "maxLength" in node:
        assert len(value) <= node["maxLength"], where
    if "minLength" in node:
        assert len(value) >= node["minLength"], where
    if "pattern" in node:
        assert re.search(node["pattern"], value), f"{where}: {value!r} !~ {node['pattern']}"
    if "format" in node and node["format"] == "date-time":
        datetime.fromisoformat(value)
    if kind == "array":
        assert len(value) <= node.get("maxItems", len(value)), where
        assert len(value) >= node.get("minItems", 0), where
        for index, item in enumerate(value):
            validate(schema, node["items"], item, f"{where}[{index}]")
    if kind == "object" and "properties" not in node:
        # A free object (a report body): any keys, any values.
        assert node.get("additionalProperties") is True, f"{where}: closed free object"
        return
    if kind == "object":
        props = node["properties"]
        for key in node.get("required", []):
            assert key in value, f"{where}: missing {key}"
        if node.get("additionalProperties") is False:
            assert set(value) <= set(props), f"{where}: extra {set(value) - set(props)}"
        for key, item in value.items():
            validate(schema, props[key], item, f"{where}.{key}")


# --- the committed TypeScript, read back as interface -> {field: type text} ---


def ts_interfaces(text: str, *, optional: bool = False) -> dict[str, dict[str, str]]:
    """`export interface` blocks as {name: {field: type text}}, and each
    `export type X = T;` as {X: {"=": T}}. A field is required unless
    `optional` (reports.ts marks the fields a dump may leave out)."""
    found: dict[str, dict[str, str]] = {}
    for match in re.finditer(r"export interface (\w+) \{\n(.*?)\n\}", text, re.S):
        fields: dict[str, str] = {}
        for line in match.group(2).splitlines():
            field = re.fullmatch(r'  (\w+|"[^"]+")(\??): (.+);', line)
            if field:
                if not optional:
                    assert field.group(2) == "", f"{match.group(1)}.{field.group(1)} is optional"
                name = (
                    json.loads(field.group(1)) if field.group(1).startswith('"') else field.group(1)
                )
                fields[name + field.group(2)] = field.group(3)
        found[match.group(1)] = fields
    for match in re.finditer(r"^export type (\w+) = (.+);$", text, re.M):
        found[match.group(1)] = {"=": match.group(2)}
    return found


def _ts_accepts(interfaces: dict[str, dict[str, str]], ts: str, value: Any, where: str) -> None:
    """Does the TypeScript type text `ts` admit the JSON value? Unions are tried in turn."""
    parts = _split(ts, "|")
    if len(parts) > 1:
        errors = []
        for part in parts:
            try:
                _ts_accepts(interfaces, part, value, where)
                return
            except AssertionError as error:
                errors.append(str(error))
        raise AssertionError(f"{where}: {value!r} fits none of {ts}: {errors}")
    ts = parts[0]
    if ts.startswith("(") and ts.endswith(")") and _split(ts[1:-1], "|") != [ts[1:-1]]:
        _ts_accepts(interfaces, ts[1:-1], value, where)
        return
    if ts.endswith("[]"):
        inner = ts[:-2]
        inner = inner[1:-1] if inner.startswith("(") else inner
        assert isinstance(value, list), f"{where}: not an array"
        for index, item in enumerate(value):
            _ts_accepts(interfaces, inner, item, f"{where}[{index}]")
        return
    if ts.startswith("[") and ts.endswith("]"):
        members = _split(ts[1:-1], ",")
        assert isinstance(value, list) and len(value) == len(members), f"{where}: not {ts}"
        for index, (member, item) in enumerate(zip(members, value, strict=True)):
            _ts_accepts(interfaces, member, item, f"{where}[{index}]")
        return
    if ts.startswith("Partial<") and ts.endswith(">"):
        ts = ts.removeprefix("Partial<")[:-1]
    record = re.fullmatch(r"Record<(.+)>", ts)
    if record:
        keys, values = _split(record.group(1), ",")
        assert isinstance(value, dict), f"{where}: not an object"
        for key, item in value.items():
            _ts_accepts(interfaces, keys, key, f"{where} key")
            _ts_accepts(interfaces, values, item, f"{where}.{key}")
        return
    simple = {
        "string": lambda v: isinstance(v, str),
        "number": lambda v: isinstance(v, int | float) and not isinstance(v, bool),
        "boolean": lambda v: isinstance(v, bool),
        "null": lambda v: v is None,
        "unknown": lambda v: True,
    }
    if ts in simple:
        assert simple[ts](value), f"{where}: {value!r} is not {ts}"
        return
    if ts in interfaces and "=" in interfaces[ts]:
        _ts_accepts(interfaces, interfaces[ts]["="], value, where)
        return
    if ts in interfaces:
        assert isinstance(value, dict), f"{where}: not an object"
        fields = {k.rstrip("?"): t for k, t in interfaces[ts].items()}
        required = {k for k in interfaces[ts] if not k.endswith("?")}
        assert set(value) <= set(fields), f"{where}: extra keys {set(value) - set(fields)}"
        assert required <= set(value), f"{where}: missing keys {required - set(value)}"
        for key, item in value.items():
            _ts_accepts(interfaces, fields[key], item, f"{where}.{key}")
        return
    assert value == json.loads(ts), f"{where}: {value!r} is not the literal {ts}"


def _split(ts: str, sep: str) -> list[str]:
    """`ts` split at `sep` outside brackets and quotes."""
    parts, depth, current, quoted = [], 0, "", False
    for char in ts:
        if char == '"':
            quoted = not quoted
        if not quoted:
            depth += char in "(<["
            depth -= char in ")>]"
        if char == sep and depth == 0 and not quoted:
            parts.append(current.strip())
            current = ""
        else:
            current += char
    parts.append(current.strip())
    return parts


def test_committed_files_are_current() -> None:
    assert gen.main(["--check"]) == 0, "run: uv run python scripts/gen_sync_schema.py"


def test_check_fails_on_drift(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    schema, ts = tmp_path / "sync-schema.json", tmp_path / "sync.ts"
    reports = tmp_path / "reports.ts"
    monkeypatch.setattr(gen, "SCHEMA_FILE", schema)
    monkeypatch.setattr(gen, "TS_FILE", ts)
    monkeypatch.setattr(gen, "REPORTS_TS_FILE", reports)
    monkeypatch.setattr(gen, "ROOT", tmp_path)
    assert gen.main(["--check"]) == 1  # missing files are stale
    assert not schema.exists() and not reports.exists()
    assert gen.main([]) == 0
    assert gen.main(["--check"]) == 0
    ts.write_text(ts.read_text(encoding="utf-8") + "// constructed hand edit\n", encoding="utf-8")
    assert gen.main(["--check"]) == 1
    assert gen.main([]) == 0
    text = reports.read_text(encoding="utf-8")
    reports.write_text(text.replace("doctor", "constructed", 1), encoding="utf-8")
    assert gen.main(["--check"]) == 1


def test_constructed_packet_round_trips_through_the_schema_and_the_types() -> None:
    packet = constructed_packet()
    dumped = packet.model_dump(mode="json")
    schema = json.loads(SCHEMA_FILE.read_text(encoding="utf-8"))
    validate(schema, schema, dumped)
    interfaces = ts_interfaces(TS_FILE.read_text(encoding="utf-8"))
    _ts_accepts(interfaces, "SyncPacket", dumped, "$")
    assert SyncPacket.model_validate(dumped) == packet


def test_constructed_value_outside_the_types_is_caught() -> None:
    dumped = constructed_packet().model_dump(mode="json")
    dumped["items"][0]["status"] = "done"
    dumped["items"][0]["raw_log"] = "x"
    schema = json.loads(SCHEMA_FILE.read_text(encoding="utf-8"))
    with pytest.raises(AssertionError):
        validate(schema, schema, dumped)
    interfaces = ts_interfaces(TS_FILE.read_text(encoding="utf-8"))
    with pytest.raises(AssertionError):
        _ts_accepts(interfaces, "SyncPacket", dumped, "$")


def test_every_model_has_an_interface_with_every_field() -> None:
    interfaces = ts_interfaces(TS_FILE.read_text(encoding="utf-8"))
    for model in (
        SyncPacket,
        MatchSummary,
        CharacterSnapshot,
        CharacterRef,
        PlayerFigures,
        Killer,
        OpponentRecord,
        ClassRecord,
        TeamScore,
        GearItem,
        BindsSummary,
        ReportItem,
    ):
        assert set(interfaces[model.__name__]) == set(model.model_fields), model.__name__


def test_private_fields_are_marked_in_the_types() -> None:
    text = TS_FILE.read_text(encoding="utf-8")
    assert 'Killer: ["name"],' in text
    assert 'MatchSummary: ["killers", "opponents"],' in text
    assert 'OpponentRecord: ["name"],' in text
    block = re.search(r"export interface OpponentRecord \{\n(.*?)\n\}", text, re.S)
    assert block is not None
    lines = block.group(1).splitlines()
    assert "Private" in lines[lines.index("  name: string;") - 1]
    assert "export const SCHEMA_VERSION = 1 as const;" in text


def test_schema_file_names_its_generator() -> None:
    schema = json.loads(SCHEMA_FILE.read_text(encoding="utf-8"))
    assert schema["$comment"].startswith("Generated by scripts/gen_sync_schema.py")
    assert schema["title"] == "SyncPacket"


# --- reports.ts (M26-11) ---


def _report_fixture(kind: str) -> dict[str, Any]:
    path = REPORT_FIXTURES / (kind.replace(" --", "--").replace(" ", "-") + ".json")
    return json.loads(path.read_text(encoding="utf-8"))  # type: ignore[no-any-return]


def test_reports_ts_lists_every_kind_with_its_version_and_body() -> None:
    text = REPORTS_TS_FILE.read_text(encoding="utf-8")
    assert text.startswith("// Generated by scripts/gen_sync_schema.py")
    bodies = ts_interfaces(text, optional=True)["ReportBodies"]
    assert list(bodies) == list(syncpacket.REPORT_KINDS)
    for kind in syncpacket.REPORT_KINDS:
        assert f'  "{kind}": "{syncpacket.report_schema_version(kind)}",' in text
        assert bodies[kind] == syncpacket.report_model(kind).__name__
    assert "crew" not in "".join(bodies)


@pytest.mark.parametrize("kind", syncpacket.REPORT_KINDS)
def test_each_report_fixture_fits_the_generated_types(kind: str) -> None:
    item = _report_fixture(kind)
    interfaces = ts_interfaces(REPORTS_TS_FILE.read_text(encoding="utf-8"), optional=True)
    _ts_accepts(interfaces, interfaces["ReportBodies"][kind], item["body"], kind)
    sync = ts_interfaces(TS_FILE.read_text(encoding="utf-8"))
    _ts_accepts(sync, "ReportItem", item, kind)


def test_constructed_report_off_the_types_is_caught() -> None:
    body = _report_fixture("snap list")["body"]
    interfaces = ts_interfaces(REPORTS_TS_FILE.read_text(encoding="utf-8"), optional=True)
    with pytest.raises(AssertionError):
        _ts_accepts(interfaces, "SnapListReport", body | {"constructed": 1}, "$")
    with pytest.raises(AssertionError):
        _ts_accepts(interfaces, "SnapListReport", {"snapshots": []}, "$")


def test_constructed_reports_packet_round_trips_through_the_schema_and_the_types() -> None:
    item = ReportItem.model_validate(_report_fixture("doctor"))
    packet = SyncPacket(client_version="0.7.0", scopes=["reports"], items=[item])
    dumped = packet.model_dump(mode="json")
    schema = json.loads(SCHEMA_FILE.read_text(encoding="utf-8"))
    validate(schema, schema, dumped)
    _ts_accepts(ts_interfaces(TS_FILE.read_text(encoding="utf-8")), "SyncPacket", dumped, "$")
    assert SyncPacket.model_validate(dumped) == packet


def test_report_fields_a_dump_may_leave_out_are_the_only_optional_ones() -> None:
    interfaces = ts_interfaces(REPORTS_TS_FILE.read_text(encoding="utf-8"), optional=True)
    optional = sorted(
        f"{name}.{field}"
        for name, fields in interfaces.items()
        for field in fields
        if field.endswith("?")
    )
    assert optional == [
        "DoctorReport.build_info_missing?",
        "DoctorReport.cannot_work_out?",
        "DoctorReport.not_taken?",
        "Install.not_taken?",
    ]


@pytest.mark.parametrize(
    ("label", "node", "expected"),
    [
        ("constructed-empty", {}, "unknown"),
        (
            "constructed-map",
            {"type": "object", "additionalProperties": {"type": "integer"}},
            "Record<string, number>",
        ),
        (
            "constructed-free-map",
            {"type": "object", "additionalProperties": True},
            "Record<string, unknown>",
        ),
        (
            "constructed-enum-keys",
            {
                "type": "object",
                "additionalProperties": {"type": "integer"},
                "propertyNames": {"enum": ["a", "b"]},
            },
            'Partial<Record<"a" | "b", number>>',
        ),
        (
            "constructed-tuple",
            {
                "type": "array",
                "prefixItems": [{"type": "string"}, {"type": "integer"}],
                "minItems": 2,
                "maxItems": 2,
            },
            "[string, number]",
        ),
        ("constructed-exclusive", {"type": "number", "exclusiveMinimum": 0}, "number"),
    ],
)
def test_constructed_report_nodes_translate(
    label: str, node: dict[str, Any], expected: str
) -> None:
    assert gen.ts_type(node, open_types=True) == expected


@pytest.mark.parametrize(
    ("label", "node"),
    [
        (
            "constructed-open-tuple",
            {"type": "array", "prefixItems": [{"type": "string"}], "minItems": 1},
        ),
        ("constructed-closed-empty-map", {"type": "object", "additionalProperties": False}),
        (
            "constructed-pattern-keys",
            {"type": "object", "additionalProperties": True, "propertyNames": {"pattern": "^a"}},
        ),
        ("constructed-allof", {"allOf": [{"type": "string"}]}),
    ],
)
def test_constructed_unsupported_report_nodes_raise(label: str, node: dict[str, Any]) -> None:
    with pytest.raises(gen.SchemaError):
        gen.ts_type(node, open_types=True)


def test_report_constructs_stay_refused_in_the_packet() -> None:
    for node in ({}, {"type": "object", "additionalProperties": {"type": "integer"}}):
        with pytest.raises(gen.SchemaError):
            gen.ts_type(node)


def test_constructed_report_body_mark_needs_a_free_object() -> None:
    assert gen.ts_type({"type": "object", "additionalProperties": True, "x-report-body": True}) == (
        "Record<string, unknown>"
    )
    with pytest.raises(gen.SchemaError):
        gen.ts_type({"type": "string", "x-report-body": True})


@pytest.mark.parametrize(
    ("label", "node", "expected"),
    [
        ("constructed-ref", {"$ref": "#/$defs/Killer"}, "Killer"),
        (
            "constructed-nullable",
            {"anyOf": [{"type": "integer"}, {"type": "null"}]},
            "number | null",
        ),
        ("constructed-enum", {"enum": ["a", "b"], "type": "string"}, '"a" | "b"'),
        ("constructed-const", {"const": 1, "type": "integer"}, "1"),
        ("constructed-array", {"type": "array", "items": {"type": "string"}}, "string[]"),
        (
            "constructed-union-array",
            {"type": "array", "items": {"oneOf": [{"$ref": "#/$defs/A"}, {"$ref": "#/$defs/B"}]}},
            "(A | B)[]",
        ),
        ("constructed-annotated", {"type": "string", "maxLength": 3, "title": "T"}, "string"),
    ],
)
def test_constructed_nodes_translate(label: str, node: dict[str, Any], expected: str) -> None:
    assert gen.ts_type(node) == expected


@pytest.mark.parametrize(
    ("label", "node"),
    [
        ("constructed-free-object", {"type": "object", "additionalProperties": True}),
        ("constructed-tuple", {"type": "array", "prefixItems": [{"type": "string"}]}),
        ("constructed-foreign-ref", {"$ref": "https://example.invalid/x"}),
        ("constructed-allof", {"allOf": [{"type": "string"}]}),
        ("constructed-float-const", {"const": 1.5}),
    ],
)
def test_constructed_unsupported_nodes_raise(label: str, node: dict[str, Any]) -> None:
    with pytest.raises(gen.SchemaError):
        gen.ts_type(node)


def test_constructed_open_interface_raises() -> None:
    node = {"type": "object", "properties": {"a": {"type": "string"}}, "additionalProperties": True}
    with pytest.raises(gen.SchemaError, match="additional properties"):
        gen._interface("Open", node)
