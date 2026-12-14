"""The committed report fixtures for the web parity pages (M26-11).

`web/fixtures/reports/<kind>.json` is written by
`scripts/gen_report_fixtures.py` from the captured install `macos-70888`
(provenance row in `lab/core/tests/fixtures/README.md`). These tests hold
them to what the web may rely on: one file per allowlisted kind and nothing
else, each a valid `ReportItem` for today's report model (a model change
fails here; rerun the script), and no account-level identifier (ADR-0032 as
amended 2026-11-23): not the capture's account pseudonym, no email,
BattleTag or GUID shape, and no absolute path at all (ADR-0050 decision 6).
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

from wowlab_core import redact, syncpacket
from wowlab_core.syncpacket import REPORT_KINDS, ReportItem

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = ROOT / "web" / "fixtures" / "reports"
README = ROOT / "lab" / "core" / "tests" / "fixtures" / "README.md"


def _path(kind: str) -> Path:
    return FIXTURES / (kind.replace(" --", "--").replace(" ", "-") + ".json")


def test_one_fixture_per_kind_and_nothing_else() -> None:
    assert sorted(p.name for p in FIXTURES.iterdir()) == sorted(_path(k).name for k in REPORT_KINDS)


@pytest.mark.parametrize("kind", REPORT_KINDS)
def test_fixture_is_a_current_report_item(kind: str) -> None:
    text = _path(kind).read_text(encoding="utf-8")
    item = ReportItem.model_validate_json(text)
    assert item.kind == kind
    assert item.schema_version == syncpacket.report_schema_version(kind), (
        "the report model changed: run uv run python scripts/gen_report_fixtures.py"
    )
    assert json.loads(text) == item.model_dump(mode="json")


@pytest.mark.parametrize("kind", REPORT_KINDS)
def test_fixture_holds_no_account_level_identifier(kind: str) -> None:
    text = _path(kind).read_text(encoding="utf-8")
    assert "LABACCOUNTA" not in text
    assert str(ROOT) not in text
    for shape in (
        r"/Users/(?!<)",
        r"/home/(?!<)",
        r"[A-Za-z]:\\\\Users",
        r"/private/var/",
        r"/tmp/",
    ):
        assert not re.search(shape, text), shape
    # The redactor with no names changes nothing: no email, BattleTag, GUID
    # or home folder by shape is left anywhere, keys included.
    plain = redact.Redactor()
    value = json.loads(text)

    def walk(node: object) -> None:
        if isinstance(node, str):
            assert plain(node) == node, kind
            # ADR-0050 decision 6: no absolute path, in a value or a key.
            assert not syncpacket.ABSOLUTE_PATH_RE.search(node), kind
        elif isinstance(node, list):
            for child in node:
                walk(child)
        elif isinstance(node, dict):
            for key, child in node.items():
                walk(key)
                walk(child)

    walk(value)


def test_fixtures_have_a_provenance_row() -> None:
    text = README.read_text(encoding="utf-8")
    assert "| `../../../../web/fixtures/reports/*.json`" in text
    assert "scripts/gen_report_fixtures.py" in text
