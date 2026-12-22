"""The lab-addon's addon errors and resource use (M25-23, ADR-0047): the reader
(`labaddon.Errors`, `labaddon.Resources`), the grouping (`addonruntime`) and
`battlehoned addons errors` / `battlehoned addons usage`.

No capture of these sections exists yet: the owner's in-game run (M25-O1)
gives one. Until then they are graded on constructed records (every test
with `constructed` in its id), each spliced into the real schema-5 capture
`macos-71139/.../Sandgraal-Rizzen/SavedVariables/WowLab.lua` (provenance row
in `fixtures/README.md`), so everything around them is the addon's own
output. The real capture itself, without them, is the older record that
must read as before. `test_live_*` reads the owner's install and runs only
with `-m live` and `BATTLEHONED_WOW_ROOT` set. Nothing reads or writes a real
install otherwise; the user data directory is redirected.
"""

from __future__ import annotations

import os
import shutil
from pathlib import Path
from typing import Any

import platformdirs
import pytest
from typer.testing import CliRunner

from battlehoned import addonruntime, cli, install, labaddon, layout

FIXTURES = Path(__file__).resolve().parent / "fixtures"
CAPTURE = FIXTURES / "macos-71139"
FLAVOR = "_forever_"  # the provenance row's flavor folder; tests may name it (L6)
ACCOUNT = "LABACCOUNTA"
CHAR = ("1", "Sandgraal-Rizzen")
REAL = CAPTURE / "forever" / "WTF" / "Account" / ACCOUNT / "1" / "Sandgraal-Rizzen"
REAL_FILE = REAL / "SavedVariables" / "WowLab.lua"
# The capture as the client wrote it: a blank first line, CRLF line ends.
HEAD = b"\r\nWowLabCharDB = {\r\n"
runner = CliRunner()

# What Diagnostics.lua writes, constructed: two distinct errors from one addon
# (one repeated), one from another, one naming no addon; a CPU-on sample run.
ERRORS_CONSTRUCTED = """["errors"] = {
["handler"] = "chained",
["seen"] = 9,
["dropped"] = 0,
["list"] = {
{
["message"] = "Interface/AddOns/WeakAuras/WeakAuras.lua:123: attempt to index a nil value",
["stack"] = "[string \\"@Interface/AddOns/WeakAuras/WeakAuras.lua\\"]:123: in function <...>\\n[C]: ?",
["addon"] = "WeakAuras",
["count"] = 5,
["first_seen"] = 1765000000,
["last_seen"] = 1765000300,
},
{
["message"] = "...ce/AddOns/WeakAuras/Types.lua:9: bad argument #1 to 'pairs'",
["addon"] = "WeakAuras",
["count"] = 1,
["first_seen"] = 1765000100,
["last_seen"] = 1765000100,
},
{
["message"] = "Interface\\\\AddOns\\\\Details\\\\core\\\\parser.lua:77: attempt to compare number with nil",
["addon"] = "Details",
["count"] = 2,
["first_seen"] = 1765000200,
["last_seen"] = 1765000250,
["clipped"] = true,
},
{
["message"] = "(an error value that is not text)",
["count"] = 1,
["first_seen"] = 1765000400,
["last_seen"] = 1765000400,
},
},
["events_unregistered"] = {
},
},
"""
RESOURCES_CONSTRUCTED = """["resources"] = {
["on"] = true,
["cpu"] = "on",
["sampled_at"] = {
1765000000,
1765000060,
1765000120,
},
["addons"] = {
{
["name"] = "WeakAuras",
["kib"] = {
20000,
26000,
24000,
},
["cpu_ms"] = {
100,
220,
340,
},
},
{
["name"] = "Details",
["kib"] = {
30000,
31000,
},
["cpu_ms"] = {
50,
80,
},
},
{
["name"] = "WowLab",
["kib"] = {
800,
810,
820,
},
["cpu_ms"] = {
1,
2,
3,
},
},
},
["events_unregistered"] = {
},
},
"""


@pytest.fixture(autouse=True)
def user_dirs(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(platformdirs, "user_data_path", lambda *a, **k: tmp_path / "userdata")
    monkeypatch.setattr(platformdirs, "user_config_path", lambda *a, **k: tmp_path / "config")


def spliced(*sections: str) -> bytes:
    """The real capture with `sections` added as its first keys (constructed)."""
    data = REAL_FILE.read_bytes()
    assert data.startswith(HEAD)
    added = "".join(sections).replace("\n", "\r\n").encode("utf-8")
    return HEAD + added + data[len(HEAD) :]


@pytest.fixture
def flavor(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    root = tmp_path / "World of Warcraft"
    root.mkdir()
    shutil.copy2(CAPTURE / ".build.info", root / ".build.info")
    (root / FLAVOR).mkdir()
    shutil.copy2(CAPTURE / "forever" / ".flavor.info", root / FLAVOR / ".flavor.info")
    monkeypatch.setenv(install.ENV_ROOT, str(root))
    return root / FLAVOR


def put(flavor: Path, data: bytes, character: tuple[str, str] = CHAR) -> Path:
    folder = flavor / "WTF" / "Account" / ACCOUNT / character[0] / character[1] / "SavedVariables"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "WowLab.lua").write_bytes(data)
    return folder / "WowLab.lua"


def run(*args: str) -> Any:
    result = runner.invoke(cli.app, list(args), terminal_width=10_000)
    assert result.exit_code == 0, (result.stdout, result.stderr, result.exception)
    return result


def parse(data: bytes) -> labaddon.CharDBV5:
    record = labaddon.parse_char(data)
    assert isinstance(record, labaddon.CharDBV5)
    return record


def refused(data: bytes) -> str:
    with pytest.raises(labaddon.LabAddonError) as caught:
        labaddon.parse_char(data)
    return str(caught.value)


# ─── the reader ──────────────────────────────────────────────────────────────


def test_the_real_capture_without_the_sections_reads_as_before() -> None:
    record = parse(REAL_FILE.read_bytes())
    assert record.errors is None and record.resources is None
    assert record.combatlog is not None


def test_constructed_errors_and_resources_read() -> None:
    record = parse(spliced(ERRORS_CONSTRUCTED, RESOURCES_CONSTRUCTED))
    errors = record.errors
    assert isinstance(errors, labaddon.Errors)
    assert errors.handler == "chained" and errors.seen == 9
    assert [e.addon for e in errors.list_] == ["WeakAuras", "WeakAuras", "Details", None]
    assert errors.list_[0].stack is not None and "\n[C]: ?" in errors.list_[0].stack
    assert errors.list_[2].clipped is True
    usage = record.resources
    assert isinstance(usage, labaddon.Resources)
    assert (
        usage.on and usage.cpu == "on" and usage.sampled_at == [1765000000, 1765000060, 1765000120]
    )
    assert usage.addons is not None and [a.name for a in usage.addons] == [
        "WeakAuras",
        "Details",
        "WowLab",
    ]


def test_constructed_switched_off_sections_read_absent() -> None:
    off = '["errors"] = {\n["absent"] = "switched off by the owner",\n},\n'
    record = parse(spliced(off, '["resources"] = {\n["on"] = false,\n},\n'))
    assert isinstance(record.errors, labaddon.AbsentSection)
    assert isinstance(record.resources, labaddon.Resources) and record.resources.on is False


def test_constructed_a_split_character_and_controls_are_repaired_not_refused() -> None:
    # A byte cut that split a UTF-8 character, and a bell, in a message.
    section = (
        b'["errors"] = {\n["list"] = {\n{\n["message"] = "caf\xc3\x07 \xc3",\n'
        b'["count"] = 1,\n},\n},\n},\n'
    )
    data = REAL_FILE.read_bytes()
    record = parse(HEAD + section + data[len(HEAD) :])
    assert isinstance(record.errors, labaddon.Errors)
    message = record.errors.list_[0].message
    assert message.startswith("caf") and "\x07" not in message
    message.encode("utf-8")  # always encodes


def _one_error(fields: bytes) -> labaddon.Errors:
    """A record whose errors list holds one entry with `fields` (raw Lua
    bytes, so a cut through a character can be written as the addon did)."""
    data = REAL_FILE.read_bytes()
    section = (
        b'["errors"] = {\r\n["list"] = {\r\n{\r\n'
        + fields
        + b'["count"] = 1,\r\n},\r\n},\r\n},\r\n'
    )
    record = parse(HEAD + section + data[len(HEAD) :])
    assert isinstance(record.errors, labaddon.Errors)
    return record.errors


@pytest.mark.parametrize(
    ("label", "fields", "message", "stack", "addon"),
    [
        (
            "constructed: an empty message, as error('', 0) leaves",
            b'["message"] = "",\r\n',
            "(empty message)",
            None,
            None,
        ),
        (
            "constructed: an empty stack",
            b'["message"] = "x",\r\n["stack"] = "",\r\n',
            "x",
            None,
            None,
        ),
        (
            "constructed: an addon name with control bytes",
            b'["message"] = "Interface/AddOns/Good/a.lua:1: x",\r\n["addon"] = "Ba\\7d",\r\n',
            "Interface/AddOns/Good/a.lua:1: x",
            None,
            None,
        ),
        (
            "constructed: an addon name with U+0085",
            b'["message"] = "x",\r\n["addon"] = "Next\xc2\x85Line",\r\n',
            "x",
            None,
            None,
        ),
        (
            "constructed: an addon name cut through a character",
            b'["message"] = "x",\r\n["addon"] = "Caf\xc3",\r\n',
            "x",
            None,
            None,
        ),
        (
            "constructed: an addon name with a slash",
            b'["message"] = "x",\r\n["addon"] = "a/b",\r\n',
            "x",
            None,
            None,
        ),
        (
            "constructed: a plain addon name is kept",
            b'["message"] = "x",\r\n["addon"] = "WeakAuras",\r\n',
            "x",
            None,
            "WeakAuras",
        ),
    ],
    ids=lambda v: v if isinstance(v, str) and v.startswith("constructed") else "",
)
def test_odd_entries_are_repaired_never_refused_constructed(
    label: str, fields: bytes, message: str, stack: str | None, addon: str | None
) -> None:
    [error] = _one_error(fields).list_
    assert (error.message, error.stack, error.addon) == (message, stack, addon), label


def test_a_message_or_stack_past_the_bound_is_cut_and_flagged_constructed() -> None:
    long = b"a" * (labaddon.ERROR_MESSAGE_LIMIT + 5)
    stack = b"s" * (labaddon.ERROR_STACK_LIMIT + 5)
    [error] = _one_error(
        b'["message"] = "' + long + b'",\r\n["stack"] = "' + stack + b'",\r\n'
    ).list_
    assert len(error.message) == labaddon.ERROR_MESSAGE_LIMIT
    assert error.stack is not None and len(error.stack) == labaddon.ERROR_STACK_LIMIT
    assert error.clipped is True


def test_a_bad_addon_name_falls_back_to_the_folder_in_the_message_constructed(
    flavor: Path,
) -> None:
    data = REAL_FILE.read_bytes()
    section = (
        b'["errors"] = {\r\n["list"] = {\r\n{\r\n'
        b'["message"] = "Interface/AddOns/Good/a.lua:7: x",\r\n["addon"] = "Ba\\7d",\r\n'
        b'["count"] = 1,\r\n},\r\n},\r\n},\r\n'
    )
    put(flavor, HEAD + section + data[len(HEAD) :])
    lay = layout.Layout.for_flavor(install.discover(flavor.parent).flavors[0], flavor.parent)
    summary = addonruntime.errors_of(labaddon.survey(lay).characters)
    assert [(g.addon, g.errors[0].file, g.errors[0].line) for g in summary.groups] == [
        ("Good", "a.lua", 7)
    ]


@pytest.mark.parametrize(
    ("label", "name", "shown"),
    [
        ("constructed: a sampled name cut through a character", b"Caf\xc3", "Caf\ufffd"),
        ("constructed: a sampled name with a slash", b"a/b", "a\ufffdb"),
        ("constructed: a sampled name with a control byte", b"A\\7B", "A\ufffdB"),
    ],
    ids=lambda v: v if isinstance(v, str) and v.startswith("constructed") else "",
)
def test_odd_sampled_names_are_repaired_constructed(label: str, name: bytes, shown: str) -> None:
    data = REAL_FILE.read_bytes()
    section = (
        b'["resources"] = {\r\n["on"] = true,\r\n["sampled_at"] = {\r\n1,\r\n},\r\n'
        b'["addons"] = {\r\n{\r\n["name"] = "'
        + name
        + b'",\r\n["kib"] = {\r\n1,\r\n},\r\n},\r\n},\r\n},\r\n'
    )
    record = parse(HEAD + section + data[len(HEAD) :])
    assert isinstance(record.resources, labaddon.Resources) and record.resources.addons
    assert record.resources.addons[0].name == shown, label


def test_constructed_blizzard_folders_are_the_game_s_interface(flavor: Path) -> None:
    data = REAL_FILE.read_bytes()
    section = (
        b'["errors"] = {\r\n["list"] = {\r\n{\r\n'
        b'["message"] = "Interface/AddOns/Blizzard_UIPanels/x.lua:3: y",\r\n'
        b'["addon"] = "Blizzard_UIPanels",\r\n["count"] = 1,\r\n},\r\n},\r\n},\r\n'
    )
    put(flavor, HEAD + section + data[len(HEAD) :])
    lay = layout.Layout.for_flavor(install.discover(flavor.parent).flavors[0], flavor.parent)
    [group] = addonruntime.errors_of(labaddon.survey(lay).characters).groups
    assert group.interface is True
    assert "Blizzard_UIPanels (the game's own interface): 1 time" in run("addons", "errors").stdout


def test_a_long_folder_name_groups_with_its_cut_name() -> None:
    long = "A" * 80
    found = addonruntime.place_of(f"Interface/AddOns/{long}/x.lua:1: y")
    assert found is not None and found[0] == "A" * labaddon.ADDON_FOLDER_LIMIT


@pytest.mark.parametrize(
    ("label", "section", "words"),
    [
        (
            "constructed: more errors than the addon keeps",
            '["errors"] = {\n["list"] = {\n'
            + '{\n["message"] = "x",\n["count"] = 1,\n},\n' * (labaddon.ERROR_LIMIT + 1)
            + "},\n},\n",
            "errors.list",
        ),
        (
            "constructed: a count of zero",
            '["errors"] = {\n["list"] = {\n{\n["message"] = "x",\n["count"] = 0,\n},\n},\n},\n',
            "count",
        ),
        (
            "constructed: a handler state the addon never writes",
            '["errors"] = {\n["handler"] = "stolen",\n},\n',
            "handler",
        ),
        (
            "constructed: text in an unknown key",
            '["errors"] = {\n["note"] = "hello",\n},\n',
            "holds text",
        ),
        (
            "constructed: more values than sample times",
            '["resources"] = {\n["on"] = true,\n["sampled_at"] = {\n1,\n},\n'
            '["addons"] = {\n{\n["name"] = "A",\n["kib"] = {\n1,\n2,\n},\n},\n},\n},\n',
            "more samples than",
        ),
        (
            "constructed: a negative memory figure",
            '["resources"] = {\n["on"] = true,\n["sampled_at"] = {\n1,\n},\n'
            '["addons"] = {\n{\n["name"] = "A",\n["kib"] = {\n-1,\n},\n},\n},\n},\n',
            "kib",
        ),
    ],
    ids=lambda v: v if isinstance(v, str) and v.startswith("constructed") else "",
)
def test_hostile_records_are_refused_constructed(label: str, section: str, words: str) -> None:
    assert words in refused(spliced(section)), label


# ─── the grouping ────────────────────────────────────────────────────────────


def test_place_of_finds_the_addon_file_and_line() -> None:
    assert addonruntime.place_of("Interface/AddOns/A/b/c.lua:12: boom") == ("A", "b/c.lua", 12)
    assert addonruntime.place_of("...ce/AddOns/A/x.lua:3: boom") == ("A", "x.lua", 3)
    assert addonruntime.place_of("Interface\\AddOns\\A\\y.lua:4: boom") == ("A", "y.lua", 4)
    assert addonruntime.place_of("[string]:1: no addon") is None
    assert addonruntime.place_of(None) is None


def test_constructed_errors_group_per_addon_across_characters(flavor: Path) -> None:
    put(flavor, spliced(ERRORS_CONSTRUCTED))
    put(flavor, spliced(ERRORS_CONSTRUCTED), ("1", "Other-Rizzen"))
    lay = layout.Layout.for_flavor(install.discover(flavor.parent).flavors[0], flavor.parent)
    summary = addonruntime.errors_of(labaddon.survey(lay).characters)
    assert [g.addon for g in summary.groups] == ["WeakAuras", "Details", ""]
    weak = summary.groups[0]
    assert weak.count == 12  # 5 + 1 on each of two characters
    first = weak.errors[0]
    assert (first.file, first.line, first.count) == ("WeakAuras.lua", 123, 10)
    assert first.characters == ["1/Other-Rizzen", "1/Sandgraal-Rizzen"] or first.characters == [
        "1/Sandgraal-Rizzen",
        "1/Other-Rizzen",
    ]
    details = summary.groups[1].errors[0]
    assert (details.file, details.line, details.clipped) == ("core/parser.lua", 77, True)
    assert summary.groups[2].errors[0].file is None
    assert {r.state for r in summary.records} == {"kept"}


def test_constructed_usage_ranks_by_memory_with_cpu_per_minute(flavor: Path) -> None:
    put(flavor, spliced(RESOURCES_CONSTRUCTED))
    lay = layout.Layout.for_flavor(install.discover(flavor.parent).flavors[0], flavor.parent)
    usage = addonruntime.usage_of(labaddon.survey(lay).characters)
    assert usage.character == "1/Sandgraal-Rizzen" and usage.samples == 3
    assert [(a.name, a.kib, a.peak_kib) for a in usage.addons] == [
        ("Details", 31000, 31000),
        ("WeakAuras", 24000, 26000),
        ("WowLab", 820, 820),
    ]
    weak = usage.addons[1]
    assert weak.cpu_ms == 340 and weak.cpu_ms_per_minute == 120.0  # 240 ms over 2 minutes
    assert usage.addons[0].cpu_ms_per_minute == 30.0  # its 2 samples: the last minute


def test_older_records_give_empty_summaries(flavor: Path) -> None:
    put(flavor, REAL_FILE.read_bytes())
    lay = layout.Layout.for_flavor(install.discover(flavor.parent).flavors[0], flavor.parent)
    files = labaddon.survey(lay).characters
    summary = addonruntime.errors_of(files)
    assert summary.groups == [] and [r.state for r in summary.records] == ["none"]
    usage = addonruntime.usage_of(files)
    assert usage.addons == [] and usage.on is False and usage.character is None


# ─── the commands ────────────────────────────────────────────────────────────


def test_constructed_addons_errors_json_and_text(flavor: Path) -> None:
    put(flavor, spliced(ERRORS_CONSTRUCTED))
    report = cli.AddonsErrorsReport.model_validate_json(run("addons", "errors", "--json").stdout)
    assert report.flavor_folder == FLAVOR and report.notes
    assert [g.addon for g in report.errors.groups] == ["WeakAuras", "Details", ""]
    out = run("addons", "errors").stdout
    assert "9 errors kept, from 3 sources:" in out
    assert "  WeakAuras: 6 times" in out
    assert "5x  WeakAuras.lua:123  Interface/AddOns/WeakAuras/WeakAuras.lua:123: attempt" in out
    assert "No addon folder named in the message or stack" in out


def test_addons_errors_on_an_older_record_says_how_to_update(flavor: Path) -> None:
    put(flavor, REAL_FILE.read_bytes())
    out = run("addons", "errors").stdout
    assert "No addon errors kept." in out
    assert "battlehoned addon install lab updates it" in out


def test_constructed_a_refused_handler_is_said(flavor: Path) -> None:
    put(flavor, spliced(ERRORS_CONSTRUCTED.replace('"chained"', '"refused"')))
    out = run("addons", "errors").stdout
    assert (
        "1/Sandgraal-Rizzen: another addon (BugGrabber, if installed) keeps the error handler; "
        "Battlehoned records no errors this session; that addon still shows them." in out
    )


def test_constructed_addons_usage_json_and_text(flavor: Path) -> None:
    put(flavor, spliced(RESOURCES_CONSTRUCTED))
    report = cli.AddonsUsageReport.model_validate_json(run("addons", "usage", "--json").stdout)
    assert [a.name for a in report.usage.addons] == ["Details", "WeakAuras", "WowLab"]
    out = run("addons", "usage").stdout
    assert "3 addons on 1/Sandgraal-Rizzen, 3 samples to" in out
    assert "  Details: 30.3 MiB (peak 30.3 MiB), CPU 30.0 ms a minute" in out


def test_addons_usage_with_no_samples_says_how_to_turn_it_on(flavor: Path) -> None:
    put(flavor, REAL_FILE.read_bytes())
    out = run("addons", "usage").stdout
    assert "No addon samples kept." in out
    assert "/battlehoned resources on" in out


# ─── the owner's install (M25-O1) ────────────────────────────────────────────


@pytest.mark.live
def test_live_the_owner_s_records_read_and_group() -> None:
    """After the owner's session with errors on and `/battlehoned resources on`,
    logged out: every character file reads, and at least one holds the
    sections. Run by hand: `uv run pytest -m live <this file> -q -s`."""
    value = os.environ.get(install.ENV_ROOT, "")
    if not value.strip():
        pytest.skip(f"set {install.ENV_ROOT} to the install to read")
    inst = install.discover(Path(value))
    seen_errors = seen_usage = False
    for chosen in inst.flavors:
        lay = layout.Layout.for_flavor(chosen, inst.root)
        files = labaddon.survey(lay).characters
        unread = [f.error for f in files if f.error is not None and f.same_as is None]
        assert not unread, unread
        summary = addonruntime.errors_of(files)
        seen_errors = seen_errors or any(r.state == "kept" for r in summary.records)
        for record in summary.records:
            print(record.character, record.state, record.handler, record.seen)
        for group in summary.groups:
            print(group.addon or "(no addon)", group.count)
        usage = addonruntime.usage_of(files)
        seen_usage = seen_usage or bool(usage.addons)
        for row in usage.addons[:10]:
            print(row.name, row.kib, row.cpu_ms_per_minute)
    assert seen_errors, "no character file holds the errors record yet"
    assert seen_usage, "no character file holds resource samples yet"
