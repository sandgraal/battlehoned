# Probe from review of m26/28-sync-bounds; reproduces the per-device rate limit
# being lifted inside its 10-minute window, by the per-player sync_log prune
# (other devices' calls) and by the player deleting their own sync_log rows.
"""Constructed players and packets only; needs the Postgres image the migration
test pins (skipped otherwise, like tests/web/test_sync_migration.py)."""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(ROOT / "tests" / "web"))

from test_sync_migration import (  # noqa: E402
    Postgres,
    _device_id,
    _fresh_player,
    _login,
    _q,
    constructed_packet,
    pg,  # noqa: F401  (the module-scoped Postgres fixture)
)

from battlehoned.syncpacket import CharacterRef  # noqa: E402

LIMITED = "this device syncs too often"


def _packet(n: int) -> str:
    me = CharacterRef(name=f"Constructedrl{n}", realm="Constructed Realm", region="us")
    return constructed_packet(
        me, status="final", opponent="Constructedfoerl", killer="Constructedkrl"
    )


def _call(db: Postgres, token: str, packet: str) -> str:
    done = db.run(
        f"select public.sync_ingest({_q(token)}, {_q(packet)}::jsonb);", role="anon", check=False
    )
    return "ok" if done.returncode == 0 else done.stderr


def _fill(db: Postgres, player: str, device: str, rows: int) -> None:
    db.run(
        "insert into public.sync_log (player_id, device_id, schema_version, scopes, packet_bytes)"
        f" select '{player}', '{device}', 1, array['matches'], 10 from generate_series(1, {rows});"
    )


def test_other_devices_prune_a_limited_devices_window(pg: Postgres) -> None:  # noqa: F811
    player, first = _fresh_player(pg)
    _fill(pg, player, _device_id(pg, player), 120)
    # Positive control: at 120 calls in the window the device is refused.
    assert LIMITED in _call(pg, first, _packet(0))
    others = []
    for _ in range(8):
        others.append(_login(pg, player))
        _fill(pg, player, _device_id(pg, player), 110)  # 1,000 rows in all, all in the window
    for n, token in enumerate(others[:5]):
        assert _call(pg, token, _packet(n + 1)) == "ok"
    # Five accepted calls by other devices pruned five of the first device's rows.
    assert LIMITED in _call(pg, first, _packet(9)), "a 121st call inside 10 minutes passed"


def test_the_player_deleting_the_log_resets_the_rate(pg: Postgres) -> None:  # noqa: F811
    player, token = _fresh_player(pg)
    _fill(pg, player, _device_id(pg, player), 120)
    assert LIMITED in _call(pg, token, _packet(20))  # positive control
    pg.run("delete from public.sync_log;", role="authenticated", uid=player)
    assert LIMITED in _call(pg, token, _packet(21)), "deleting sync_log rows lifted the rate"
