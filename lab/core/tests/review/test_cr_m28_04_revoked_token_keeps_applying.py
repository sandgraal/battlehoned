# Probe from review of m28/04-one-click-apply; reproduces plans still applied after the site has refused the device token mid-batch
"""`_take_plans` fetches up to 20 plans, then applies them one by one. When
the site answers a `plan_mark` with "invalid device token" (the device was
revoked, or the player de-linked it, between the fetch and the mark),
`_tell_site` only prints a note and the loop goes on applying every plan
left in the batch, writing into the install for a token the site no longer
accepts. Pause is re-read before each plan; the login is not.

Expected: once the site has refused this computer's token, no further plan
is applied (the companion already stops on SyncAuthError at the fetch).

Constructed: the plans and the stand-in site of `test_cli_sync_apply.py`,
in the captured tree copied into `tmp_path`; the revocation is the stand-in
dropping the token after its first mark. Nothing reads or writes a real
install and no network is reached.
"""

# ruff: noqa: F811  (fixtures imported from test_cli_sync_apply are requested by name)
from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from test_bnet import no_network  # noqa: F401  (autouse: every connection refused)
from test_cli_sync_apply import (
    SPEC,
    Site,
    flavor,  # noqa: F401  (autouse: the captured tree)
    idle,  # noqa: F401  (autouse: no client in the process table)
    make_plan,
    no_listening,  # noqa: F401  (autouse)
    proposal_plan,
    run,
    site,  # noqa: F401
    user_data,  # noqa: F401  (autouse)
)

from battlehoned import guard


def _two() -> list[dict[str, Any]]:
    return [
        make_plan("addons", {"character": SPEC, "addon": "Necrosis", "state": "enabled"}),
        proposal_plan(),
    ]


def test_positive_control_both_plans_apply_with_a_valid_token(site: Site, flavor: Path) -> None:
    site.plans = _two()
    done = run("sync", "apply")
    assert done.exit_code == 0, (done.stdout, done.stderr)
    assert len(guard.history()) == 2


def test_no_plan_applies_after_the_site_refuses_the_token(
    site: Site, flavor: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    site.plans = _two()
    original = Site.__call__

    def revoke_after_first_mark(self: Site, request: Any) -> Any:
        reply = original(self, request)
        if request.url.endswith("/plan_mark"):
            self.tokens.clear()  # revoked on the site (constructed)
        return reply

    monkeypatch.setattr(Site, "__call__", revoke_after_first_mark)
    done = run("sync", "apply")
    # The first plan was applied and marked; the token is refused from then on.
    assert len(guard.history()) == 1, (done.stdout, done.stderr)
