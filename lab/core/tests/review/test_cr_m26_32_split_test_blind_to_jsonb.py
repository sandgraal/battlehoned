# Probe from review of m26/32-slow-tests; reproduces the shrunken packet-split test no longer grading the jsonb measure
"""`test_reports_are_split_by_the_size_the_site_measures` grades that each
reports packet stays under `MAX_PACKET_BYTES` *as the site measures it*
(`syncpacket.body_bytes`, the `jsonb` text, larger than the bytes sent).
M26-32 lowered the bound to 90 KiB. One `char-binds` report is about 67 KiB,
so every packet then holds a single item, the bound is never approached
with more than one item, and the gap between the two measures never
matters: with `packets_of` blind to `body_bytes` the test still passes.
At the real 900 KiB it failed.

The control builds, at a bound between the two measures of a two-report
packet, the case the mutant gets wrong, so the mutation is a real defect
(a packet the site refuses). Constructed input: the real report fixtures
the graded test already uses. Nothing touches a real install.
"""

from __future__ import annotations

import inspect
import sys
from pathlib import Path
from typing import Any

import pytest

from battlehoned import sync, syncpacket

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import test_sync


class _BlindToJsonb:
    """`syncpacket` as `sync` sees it, with the site's measure returning 0."""

    def __getattr__(self, name: str) -> Any:
        if name == "body_bytes":
            return lambda body: 0
        return getattr(syncpacket, name)


def _graded(monkeypatch: pytest.MonkeyPatch) -> None:
    fn = test_sync.test_reports_are_split_by_the_size_the_site_measures
    if inspect.signature(fn).parameters:
        fn(monkeypatch)
    else:
        fn()


def test_the_split_test_fails_when_packets_of_ignores_the_jsonb_measure(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(sync, "syncpacket", _BlindToJsonb())
    with pytest.raises(AssertionError):
        _graded(monkeypatch)


def test_control_the_blind_split_makes_a_packet_the_site_refuses(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    allowed = {sync.character_key(test_sync.ME): ["reports"]}
    big = test_sync.report("char-binds")
    probe = syncpacket.SyncPacket(client_version="0", scopes=["reports"], items=[big, big])
    sent = len(sync.packet_bytes(probe))
    site = syncpacket.body_bytes(probe.model_dump(mode="json"))
    assert sent < site
    bound = (sent + site) // 2
    monkeypatch.setattr(sync, "MAX_PACKET_BYTES", bound)
    good = sync.packets_of([big, big], allowed)
    assert all(syncpacket.body_bytes(p.model_dump(mode="json")) <= bound for p in good)
    monkeypatch.setattr(sync, "syncpacket", _BlindToJsonb())
    blind = sync.packets_of([big, big], allowed)
    assert any(syncpacket.body_bytes(p.model_dump(mode="json")) > bound for p in blind)
