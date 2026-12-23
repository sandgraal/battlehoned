# Probe from review of m30/02-setup-command; reproduces a re-run asking the one yes with nothing listed, though it says "listed above"
# ruff: noqa: F811
"""Constructed: the install, the site and the matches are `test_cli_sync`'s
constructed stand-ins (no request leaves the test).

ADR-0050's amendment of 2026-12-21: `battlehoned setup` "lists what will be sent
for each named character and to which site, and asks once". On a first run
the list (`_SETUP_CONSENT`) comes before the question. A player who said no
and runs `battlehoned setup` again, as told ("Run battlehoned setup again after you have
played"), gets the same question with no list, and the question's lead-in
says "What each one holds is listed above" when nothing is.
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from test_cli_setup import LINE, _no_records, quiet, run  # noqa: F401
from test_cli_sync import Site, matches, reports, root, site, user_data  # noqa: F401

QUESTION = "Allow battlehoned to send these"
LISTED = "This is what would be sent for these characters"


def _before_question(output: str) -> str:
    assert QUESTION in output, output
    return output[: output.index(QUESTION)]


def test_positive_control_a_first_run_lists_before_it_asks_constructed(
    site: Site, reports: dict[str, Any], root: Path
) -> None:
    _no_records(root)
    first = run(LINE, stdin="y\ny\ny\nn\nn\n")
    assert first.exit_code == 0, first.output
    assert LISTED in _before_question(first.output)


def test_a_rerun_lists_what_will_be_sent_before_the_one_yes_constructed(
    site: Site, reports: dict[str, Any], root: Path
) -> None:
    _no_records(root)
    assert run(LINE, stdin="y\ny\ny\nn\nn\n").exit_code == 0  # the first answer: no
    again = run(stdin="n\nn\n")
    assert again.exit_code == 0, again.output
    assert LISTED in _before_question(again.output)
