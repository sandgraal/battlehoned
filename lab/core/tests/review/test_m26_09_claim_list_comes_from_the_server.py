# Probe from review of m26/09-battlenet-signin; reproduces claim_characters() accepting any character list from the player's own session, past the 50-character cap.
"""ADR-0050 decision 5: a player "may claim only characters Blizzard lists for
their account", and a claimed character's name is what `public_recap()`
shows. The list must come from the server's own read of `/profile/user/wow`,
never from the player, who holds their own session (the `wl_access` cookie)
and could call any RPC granted to `authenticated` with any names.

This replaces `test_m26_09_claim_characters_trusts_the_caller.py` (written
against the first head's one-argument `claim_characters(chars)`, granted to
`authenticated`, which also let one player hold 101 characters past the cap
of 50, M26-25). It targets the fix round's design (head 295b45b):
`claim_characters(p_player uuid, chars jsonb)`, service role only, which
records Blizzard's list in `bnet_listed` and marks the player's synced
`characters` rows. The intent is unchanged:

- a signed-in player cannot claim a character of their choosing, even by
  naming their own id;
- one player's listing stays within 50 characters, and a claim adds no
  `characters` rows that would count toward the sync cap.

Reuses the Postgres harness of `tests/web/test_sync_migration.py` (skipped
without Docker or the pinned image, as there). Players and names are
constructed.
"""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
_spec = importlib.util.spec_from_file_location(
    "m26_09_probe2_sync_migration", ROOT / "tests" / "web" / "test_sync_migration.py"
)
assert _spec is not None and _spec.loader is not None
_mod = importlib.util.module_from_spec(_spec)
sys.modules[_spec.name] = _mod
_spec.loader.exec_module(_mod)

pg = _mod.pg  # the module-scoped fixture: a fresh Postgres with every migration
Postgres = _mod.Postgres

PROBE_A = "00000000-0000-4000-8000-0000000009a2"
PROBE_B = "00000000-0000-4000-8000-0000000009b2"


def _user(pg: Postgres, uid: str) -> None:
    pg.run(
        f"insert into auth.users (id) values ('{uid}') on conflict do nothing;"
        f"insert into public.players (id) values ('{uid}') on conflict do nothing;"
    )


def _one(first: str, second: str) -> str:
    return f'\'[{{"region":"eu","first":"{first}","second":"{second}"}}]\''


def _batch(prefix: str, n: int) -> str:
    # n distinct letters-only first names: <prefix><A..Z><a..z>.
    return (
        "(select jsonb_agg(jsonb_build_object('region','eu','first',"
        f"'{prefix}' || chr(65 + g / 26) || chr(97 + g % 26),'second','Probesecond')) "
        f"from generate_series(0, {n - 1}) g)"
    )


def _listed(pg: Postgres, uid: str) -> int:
    return int(pg.value(f"select count(*) from public.bnet_listed where player_id = '{uid}';"))


def test_positive_control_the_server_claims_a_synced_row(pg: Postgres) -> None:
    # As the owner role (standing in for the server's service-role call), a
    # listing marks the row the companion synced as "First-Second".
    _user(pg, PROBE_A)
    pg.run(
        "insert into public.characters (player_id, region, realm, name) values "
        f"('{PROBE_A}','eu','Roleplay PvP','Constructedlisted-Probesecond');"
    )
    pg.run(
        f"select public.claim_characters('{PROBE_A}', {_one('Constructedlisted', 'Probesecond')});"
    )
    assert (
        pg.value(
            "select claimed from public.characters "
            f"where player_id = '{PROBE_A}' and name = 'Constructedlisted-Probesecond';"
        )
        == "t"
    )


def test_a_signed_in_player_cannot_claim_a_character_of_their_choosing(pg: Postgres) -> None:
    _user(pg, PROBE_B)
    pg.run(
        "insert into public.characters (player_id, region, realm, name) values "
        f"('{PROBE_B}','eu','Roleplay PvP','Constructedfamous-Probesecond');"
    )
    done = pg.run(
        f"select public.claim_characters('{PROBE_B}', {_one('Constructedfamous', 'Probesecond')});",
        role="authenticated",
        uid=PROBE_B,
        check=False,
    )
    claimed = pg.value(
        "select count(*) from public.characters "
        f"where player_id = '{PROBE_B}' and name = 'Constructedfamous-Probesecond' and claimed;"
    )
    listed = _listed(pg, PROBE_B)
    assert done.returncode != 0 and claimed == "0" and listed == 0, (
        "a signed-in player claimed a character Blizzard never listed for them, "
        f"straight from their own session (rc={done.returncode}, claimed rows={claimed}, "
        f"listed={listed})"
    )


def test_claiming_keeps_the_fifty_character_cap(pg: Postgres) -> None:
    _user(pg, PROBE_A)
    count = f"select count(*) from public.characters where player_id = '{PROBE_A}';"
    before = int(pg.value(count))
    for prefix in ("Probeone", "Probetwo"):
        pg.run(f"select public.claim_characters('{PROBE_A}', {_batch(prefix, 50)});", check=False)
    pg.run(f"select public.claim_characters('{PROBE_A}', {_batch('Probethree', 51)});", check=False)
    after = int(pg.value(count))
    listed = _listed(pg, PROBE_A)
    assert listed <= 50, f"one player's listing holds {listed} characters (cap is 50, M26-25)"
    assert after == before, f"claiming added {after - before} characters rows toward the sync cap"
