"""M26-46: a sync pass reads the names it redacts once, not once per report
(each read parses every snapshot manifest in the store), and what is
redacted does not change."""

# ruff: noqa: F811  (imported fixtures are named again as test arguments)
from __future__ import annotations

from typing import Any

import pytest
from test_bnet import no_network  # noqa: F401  (autouse: every socket refused)
from test_cli_sync import (  # noqa: F401  (fixtures)
    Site,
    _account,
    opt_in,
    reports,
    root,
    run,
    site,
    user_data,
)

from battlehoned import doctorredact, syncpacket


@pytest.fixture
def reads(monkeypatch: pytest.MonkeyPatch) -> list[object]:
    seen: list[object] = []
    real = doctorredact.identities

    def counted(at: Any) -> doctorredact.Identities:
        seen.append(at)
        return real(at)

    monkeypatch.setattr(doctorredact, "identities", counted)
    return seen


def test_a_dry_run_reads_the_names_once(reports: dict[str, Any], reads: list[object]) -> None:
    opt_in("--on", "reports")
    done = run("--dry-run", "--json")
    assert done.exit_code == 0, done.output
    assert len(reports["argv"]) > 1
    assert len(reads) == 1


def test_a_pass_redacts_the_same_and_ends_constructed(root: Any, reads: list[object]) -> None:
    account = _account(root)
    body = {"a": f"WTF/Account/{account}/x other@example.com", "p": str(root / "x")}

    def clean() -> Any:
        return syncpacket.clean_body(body, install_root=root, accounts=["EXTRAACCOUNT"])

    alone = clean()
    with syncpacket.cleaning_pass():
        first, second = clean(), clean()
    assert first == second == alone
    assert account not in str(alone) and "other@example.com" not in str(alone)
    assert len(reads) == 2
    # Outside a pass nothing is kept: names change while the companion runs.
    clean()
    assert len(reads) == 3
