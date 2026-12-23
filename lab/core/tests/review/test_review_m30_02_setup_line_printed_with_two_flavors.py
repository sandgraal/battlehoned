# Probe from review of m30/02-setup-command; reproduces the setup line (with its login code) printed back when two flavors are installed
# ruff: noqa: F811
"""`_sync_setup_run` holds that the line and its code are "never printed or put
in a message". `battlehoned setup LINE` calls `_select_flavor` first; with two
flavor folders and no `--flavor` its refusal rebuilds the command line,
setup line included, as "Run one of: `battlehoned setup wls1.… --flavor …`". The
site's paste line (M30-03) runs exactly `battlehoned setup <line>`, and a Forever
player often has `_retail_` beside `_forever_`.

Positive control: with one flavor the same run prints neither the line nor
the code.
"""

from __future__ import annotations

import shutil
import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from test_cli_setup import ALL_YES, LINE, Companion, quiet, run  # noqa: F401
from test_cli_sync import (  # noqa: F401
    CODE,
    FOREVER,
    Site,
    reports,
    root,
    site,
    user_data,
)


def _flat(output: str) -> str:
    return "".join(output.split())


def test_positive_control_one_flavor_prints_no_line_constructed(
    site: Site, reports: dict[str, Any], root: Path, quiet: Companion
) -> None:
    done = run(LINE, stdin=ALL_YES)
    assert done.exit_code == 0, done.output
    assert LINE not in _flat(done.output) and CODE not in _flat(done.output)


def test_two_flavors_do_not_print_the_line_constructed(
    site: Site, reports: dict[str, Any], root: Path, quiet: Companion
) -> None:
    shutil.copytree(root / FOREVER, root / "_retail_")  # constructed second flavor
    done = run(LINE, stdin=ALL_YES)
    assert done.exit_code != 0
    assert "--flavor" in done.output
    assert LINE not in _flat(done.output), done.output
