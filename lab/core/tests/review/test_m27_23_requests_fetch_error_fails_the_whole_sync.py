# Probe from review of m27/23-read-requests; reproduces `battlehoned sync` exiting 1 with no SyncReport when fetching read requests fails.
"""With read requests on, a failed `requests_pending` call (a site whose
migration is not deployed yet: PGRST202; or the site unavailable) is raised
out of `_sync_send.finish`, after any packets were already sent and logged,
so `battlehoned sync --json` prints an error instead of its SyncReport and exits
1. Expected: the send's report still comes out (exit 0), and the requests
failure is a note. The positive control is the same site with requests off.

Every site, request and install here is the constructed one of
`test_cli_sync_requests.py`.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from test_cli_sync_requests import (
    Site,
    opt_in,
    run,
)
from test_cli_sync_requests import idle as idle
from test_cli_sync_requests import no_network as no_network
from test_cli_sync_requests import ran as ran
from test_cli_sync_requests import root as root
from test_cli_sync_requests import site as site
from test_cli_sync_requests import user_data as user_data

from battlehoned import httpsget, sync


@pytest.fixture
def no_requests_function(site: Site, monkeypatch: pytest.MonkeyPatch) -> Site:
    """Constructed: a site that has every sync function but requests_pending."""
    original = Site.__call__

    def call(self: Site, request: sync.RpcRequest) -> httpsget.Reply:
        if request.url.endswith("/requests_pending"):
            return self._error(404, "PGRST202", "Could not find the function")
        return original(self, request)

    monkeypatch.setattr(Site, "__call__", call)
    return site


def test_positive_control_requests_off_sync_reports(
    no_requests_function: Site, ran: list[list[str]]
) -> None:
    opt_in("reports")
    done = run("sync", "--json")
    assert done.exit_code == 0
    assert "sent" in json.loads(done.stdout)


def test_requests_fetch_error_still_prints_the_sync_report(
    no_requests_function: Site, ran: list[list[str]]
) -> None:
    opt_in("reports")
    run("sync", "requests", "on")
    done = run("sync", "--json")
    assert done.exit_code == 0, done.stdout
    assert "sent" in json.loads(done.stdout)
