"""M26-47: `sync.packets_of` sizes each item once and packs by running size.
It must split exactly as the algorithm it replaced, which built and measured
the whole growing batch for each item. The old one is kept here, as written,
and both run on constructed batches (labelled constructed; the packet format
is battlehoned's own) at limits that fall on and around every packet's size."""

from __future__ import annotations

import random
from collections.abc import Sequence
from typing import Any

import pytest
from test_bnet import no_network  # noqa: F401  (autouse: every socket refused)
from test_sync import ME, match, report, snapshot

from battlehoned import sync, syncpacket


def _old_packets_of(items: Sequence[syncpacket.SyncItem]) -> list[syncpacket.SyncPacket]:
    out: list[syncpacket.SyncPacket] = []

    def build(batch: list[syncpacket.SyncItem]) -> syncpacket.SyncPacket:
        need: set[syncpacket.Scope] = set().union(*(sync._scopes_needed(i) for i in batch))
        scopes = [s for s in sync.SCOPES if s in need]
        return syncpacket.SyncPacket(
            client_version=sync._client_version(), scopes=scopes, items=list(batch)
        )

    def too_big(packet: syncpacket.SyncPacket) -> bool:
        if len(sync.packet_bytes(packet)) > sync.MAX_PACKET_BYTES:
            return True
        return syncpacket.body_bytes(packet.model_dump(mode="json")) > sync.MAX_PACKET_BYTES

    reports = [i for i in items if isinstance(i, syncpacket.ReportItem)]
    crew = [i for i in items if isinstance(i, syncpacket.CrewItem)]
    others = [i for i in items if not isinstance(i, syncpacket.ReportItem | syncpacket.CrewItem)]
    for stream in (others, reports, crew):
        batch: list[syncpacket.SyncItem] = []
        for item in stream:
            trial = [*batch, item]
            if batch and (len(trial) > syncpacket.MAX_ITEMS or too_big(build(trial))):
                out.append(build(batch))
                trial = [item]
            batch = trial
        if batch:
            out.append(build(batch))
    return out


def _shape(packets: list[syncpacket.SyncPacket]) -> list[Any]:
    return [packet.model_dump(mode="json") for packet in packets]


def _batch(seed: int, count: int) -> list[syncpacket.SyncItem]:
    rng = random.Random(seed)
    pool: list[syncpacket.SyncItem] = [
        report("doctor"),
        report("snap-list"),
    ]
    items: list[syncpacket.SyncItem] = []
    for n in range(count):
        pick = rng.randrange(5)
        if pick == 0:
            items.append(snapshot())
        elif pick == 1:
            items.append(
                snapshot(binds={"binds": n, "account_macros": 0, "character_macros": 0}, gear=None)
            )
        elif pick == 2:
            items.append(pool[n % len(pool)])
        else:
            items.append(match(n))
    return items


ALLOWED = {sync.character_key(ME): list(sync.SCOPES)}


@pytest.mark.parametrize("seed", [1, 2, 3])
def test_the_splits_are_the_old_algorithms_at_every_limit_constructed(
    seed: int, monkeypatch: pytest.MonkeyPatch
) -> None:
    items = _batch(seed, 60)
    whole = len(sync.packet_bytes(_old_packets_of(items)[0]))
    limits = {900 * 1024, 1, 100, whole // 7, whole // 3, whole // 2, whole, whole + 1}
    # On and around the size of each packet the old algorithm made at a few limits.
    for base in (whole // 5, whole // 3):
        monkeypatch.setattr(sync, "MAX_PACKET_BYTES", base)
        for packet in _old_packets_of(items):
            size = len(sync.packet_bytes(packet))
            limits |= {size - 1, size, size + 1}
            limits.add(syncpacket.body_bytes(packet.model_dump(mode="json")))
    for limit in sorted(limit for limit in limits if limit > 0):
        monkeypatch.setattr(sync, "MAX_PACKET_BYTES", limit)
        assert _shape(sync.packets_of(items, ALLOWED)) == _shape(_old_packets_of(items)), limit


def test_the_item_count_edge_is_the_old_algorithms_constructed() -> None:
    for count in (199, 200, 201, 401):
        items: list[syncpacket.SyncItem] = [match(n) for n in range(count)]
        assert _shape(sync.packets_of(items, ALLOWED)) == _shape(_old_packets_of(items)), count


def test_an_item_over_the_limit_travels_alone_constructed(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(sync, "MAX_PACKET_BYTES", 10)
    items: list[syncpacket.SyncItem] = [match(1), match(2)]
    packets = sync.packets_of(items, ALLOWED)
    assert [len(p.items) for p in packets] == [1, 1]
    assert _shape(packets) == _shape(_old_packets_of(items))
