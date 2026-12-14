# Probe from review of m26/09-battlenet-signin; reproduces claim_characters() accepting any character list from the player's own session, past the 50-character cap.
"""`claim_characters(jsonb)` is granted to `authenticated` and marks every
character it is handed as claimed. ADR-0050 decision 5: a player "may claim
only characters Blizzard lists for their account", and a claimed character's
name is what `public_recap()` shows. The list must come from the server's own
read of `/profile/user/wow`, not from the player, who holds their session
(the `wl_access` cookie) and can call the RPC with any names.

It also inserts characters with no per-player cap, so two calls of 50 give a
player 100 characters, past the 50 that M26-25 enforces in `sync_ingest`.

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
    "m26_09_probe_sync_migration", ROOT / "tests" / "web" / "test_sync_migration.py"
)
assert _spec is not None and _spec.loader is not None
_mod = importlib.util.module_from_spec(_spec)
sys.modules[_spec.name] = _mod
_spec.loader.exec_module(_mod)

pg = _mod.pg  # the module-scoped fixture: a fresh Postgres with every migration
Postgres = _mod.Postgres

PROBE_A = "00000000-0000-4000-8000-0000000009a1"
PROBE_B = "00000000-0000-4000-8000-0000000009b1"


def _user(pg: Postgres, uid: str) -> None:
    pg.run(f"insert into auth.users (id) values ('{uid}') on conflict do nothing;")


def _batch(prefix: str, n: int) -> str:
    return (
        "(select jsonb_agg(jsonb_build_object('region','eu','realm','Constructed Realm',"
        f"'name','{prefix}' || chr(64 + (g / 26) + 1) || chr(65 + (g % 26)))) "
        f"from generate_series(0, {n - 1}) g)"
    )


def test_positive_control_the_function_claims_what_it_is_given(pg: Postgres) -> None:
    # As the owner role (what a server-side caller with a trusted list would be),
    # the function exists and marks a character claimed.
    _user(pg, PROBE_A)
    pg.run(
        'select public.claim_characters(\'[{"region":"eu","realm":"Constructed Realm",'
        '"name":"Constructedlisted"}]\');',
        uid=PROBE_A,
    )
    assert (
        pg.value(
            "select claimed from public.characters "
            f"where player_id = '{PROBE_A}' and name = 'Constructedlisted';"
        )
        == "t"
    )


def test_a_signed_in_player_cannot_claim_a_character_of_their_choosing(pg: Postgres) -> None:
    _user(pg, PROBE_B)
    done = pg.run(
        'select public.claim_characters(\'[{"region":"us","realm":"Someone Elses Realm",'
        '"name":"Constructedfamous"}]\');',
        role="authenticated",
        uid=PROBE_B,
        check=False,
    )
    claimed = pg.value(
        "select count(*) from public.characters "
        f"where player_id = '{PROBE_B}' and name = 'Constructedfamous' and claimed;"
    )
    assert done.returncode != 0 and claimed == "0", (
        "a signed-in player claimed a character Blizzard never listed for them, "
        f"straight from their own session (rc={done.returncode}, claimed rows={claimed})"
    )


def test_claiming_keeps_the_fifty_character_cap(pg: Postgres) -> None:
    _user(pg, PROBE_A)
    for prefix in ("Probeone", "Probetwo"):
        pg.run(f"select public.claim_characters({_batch(prefix, 50)});", uid=PROBE_A, check=False)
    count = int(pg.value(f"select count(*) from public.characters where player_id = '{PROBE_A}';"))
    assert count <= 50, (
        f"claim_characters let one player hold {count} characters (cap is 50, M26-25)"
    )
