"""The owner's check of `scripts/blizzard_capture.py` against Blizzard (M26-23).

Never run in CI or by an agent (ADR-0012). With the owner's own API client
exported, it records the public step into a temporary folder and checks every
file passed the script's self-check and came back from Blizzard as JSON:

    BLIZZARD_CLIENT_ID=... BLIZZARD_CLIENT_SECRET=... \\
    BATTLEHONED_BNET_LIVE_NAME=Sandgraal-Rizzen \\
        uv run pytest -m live tests/scripts/test_blizzard_capture_live.py -q

It never writes into the repository. To commit a recording, run the script
itself (`scripts/blizzard_capture.py --help`).
"""

from __future__ import annotations

import os
from pathlib import Path

import pytest
from test_blizzard_capture import bc


@pytest.mark.live
def test_live_public_step_records_clean_files(tmp_path: Path) -> None:
    name = os.environ.get("BATTLEHONED_BNET_LIVE_NAME", "").strip()
    if (
        not name
        or not os.environ.get("BLIZZARD_CLIENT_ID")
        or not os.environ.get("BLIZZARD_CLIENT_SECRET")
    ):
        pytest.skip("set BLIZZARD_CLIENT_ID, BLIZZARD_CLIENT_SECRET and BATTLEHONED_BNET_LIVE_NAME")
    parsed = bc.parse_args(
        ["--character", name, "--out", str(tmp_path), "--allow-outside", "--item-search", "linen"]
    )
    assert bc.run(parsed, os.environ) == 0
    assert (tmp_path / "token.json").exists() and (tmp_path / "profile.json").exists()
