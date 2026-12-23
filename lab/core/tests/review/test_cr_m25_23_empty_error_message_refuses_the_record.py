# Probe from review of m25/23-addon-errors; reproduces a whole character record refused when an addon raises error("", 0)
"""Constructed (not a real capture): an `errors` section spliced into the
real schema-5 capture `macos-71139/.../Sandgraal-Rizzen/SavedVariables/WowLab.lua`,
the same way `test_labaddon_errors_resources.py` splices its records.

Diagnostics.lua keeps an error whose message is the empty string as
`message = ""`: `queue` cuts it with `string.sub(message, 1, MAX_MESSAGE + 1)`
(giving ""), `keep` stores `string.sub(message, 1, MAX_MESSAGE)` (""), and
`carried` keeps any string. Lua's `error("", 0)` (or any error handed to the
handler as "") produces it. The reader's `_error_text` accepts only 1 to
2048 characters, so the whole `WowLabCharDB` fails the schema-5 model and
the Lab can no longer read that character's record at all (gear, talents,
bars, everything), not only its errors. The positive control is the same
record with a one-character message.
"""

from __future__ import annotations

from pathlib import Path

from battlehoned import labaddon

FIXTURES = Path(__file__).resolve().parent.parent / "fixtures"
REAL_FILE = (
    FIXTURES
    / "macos-71139"
    / "forever"
    / "WTF"
    / "Account"
    / "LABACCOUNTA"
    / "1"
    / "Sandgraal-Rizzen"
    / "SavedVariables"
    / "WowLab.lua"
)
HEAD = b"\r\nWowLabCharDB = {\r\n"

SECTION = (
    '["errors"] = {\n["handler"] = "chained",\n["seen"] = 1,\n["dropped"] = 0,\n'
    '["list"] = {\n{\n["message"] = %s,\n["count"] = 1,\n'
    '["first_seen"] = 1765000000,\n["last_seen"] = 1765000000,\n},\n},\n'
    '["events_unregistered"] = {\n},\n},\n'
)


def spliced(message_literal: str) -> bytes:
    data = REAL_FILE.read_bytes()
    assert data.startswith(HEAD)
    added = (SECTION % message_literal).replace("\n", "\r\n").encode("utf-8")
    return HEAD + added + data[len(HEAD) :]


def test_positive_control_one_character_message_reads_constructed() -> None:
    record = labaddon.parse_char(spliced('"x"'))
    assert isinstance(record, labaddon.CharDBV5)
    assert isinstance(record.errors, labaddon.Errors)


def test_empty_message_the_addon_writes_still_reads_constructed() -> None:
    # What Diagnostics.lua saves for error("", 0): the record must stay readable.
    record = labaddon.parse_char(spliced('""'))
    assert isinstance(record, labaddon.CharDBV5)
    assert isinstance(record.errors, labaddon.Errors)
