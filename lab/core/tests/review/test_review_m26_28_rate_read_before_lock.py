# Probe from review of m26/28-sync-bounds; reproduces concurrent calls of one
# device all passing the rate check, because rate_calls is read (select into
# dev) before the player lock is taken.
"""Constructed players and packets only; needs the Postgres image the migration
test pins (skipped otherwise, like tests/web/test_sync_migration.py)."""

from __future__ import annotations

import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(ROOT / "tests" / "web"))

from test_sync_migration import (  # noqa: E402
    Postgres,
    _device_id,
    _fresh_player,
    _q,
    constructed_packet,
    pg,  # noqa: F401  (the module-scoped Postgres fixture)
)

from battlehoned.syncpacket import CharacterRef  # noqa: E402

PSQL = ["psql", "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "postgres"]


def _psql(db: Postgres) -> subprocess.Popen[str]:
    return subprocess.Popen(
        ["docker", "exec", "-i", db.name, *PSQL],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )


def test_concurrent_calls_at_119_admit_only_one(pg: Postgres) -> None:  # noqa: F811
    player, token = _fresh_player(pg)
    device = _device_id(pg, player)
    pg.run(
        f"update public.devices set rate_window_start = now(), rate_calls = 119"
        f" where id = '{device}';"
    )
    # Positive control for the setup: the device is one call from its limit.
    assert pg.value(f"select rate_calls from public.devices where id = '{device}';") == "119"
    holder = _psql(pg)
    assert holder.stdin is not None and holder.stdout is not None
    holder.stdin.write(
        f"begin;\nselect 'locked' from public.players where id = '{player}' for update;\n"
    )
    holder.stdin.flush()
    assert holder.stdout.readline().strip() == "locked"
    callers = []
    for n in range(5):
        me = CharacterRef(name=f"Constructedrr{n}", realm="Constructed Realm", region="us")
        packet = constructed_packet(
            me, status="final", opponent="Constructedfoerr", killer="Constructedkrr"
        )
        caller = _psql(pg)
        assert caller.stdin is not None
        caller.stdin.write(
            f"set role anon;\nselect public.sync_ingest({_q(token)}, {_q(packet)}::jsonb);\n"
        )
        caller.stdin.close()
        callers.append(caller)
    time.sleep(3)  # every caller has read its device row and waits for the lock
    holder.stdin.write("commit;\n")
    holder.stdin.close()
    holder.wait(timeout=60)
    for caller in callers:
        caller.wait(timeout=60)
    accepted = sum(c.returncode == 0 for c in callers)
    assert accepted == 1, f"{accepted} calls passed a device at 119 of 120"
