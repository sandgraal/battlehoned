"""The site's address is held in one place on each side, and the two agree
(M30-15): `web/src/lib/site.ts` for the site, `OFFICIAL_WEB` in
`battlehoned/sync.py` for the one address the CLI knows without being told.
Neither is the address a deployment answers on; `web/src/lib/origin.ts` picks
that from the environment."""

from __future__ import annotations

import re
from pathlib import Path

from battlehoned import sync

ROOT = Path(__file__).resolve().parents[2]
SITE_TS = (ROOT / "web/src/lib/site.ts").read_text(encoding="utf-8")


def test_the_cli_knows_the_address_the_site_holds() -> None:
    host = re.search(r'export const SITE_HOST = "([^"]+)"', SITE_TS)
    assert host
    assert sync.OFFICIAL_WEB == f"https://{host.group(1)}" == "https://battlehoned.com"


def test_the_cli_reads_the_old_address_the_site_lists() -> None:
    old = re.search(r"OLD_HOSTS: readonly string\[\] = \[([^\]]+)\]", SITE_TS)
    assert old
    assert tuple(re.findall(r'"([^"]+)"', old.group(1))) == sync.OLD_WEB_HOSTS


def test_the_old_address_is_in_site_ts_and_the_cli_and_nowhere_else_in_the_code() -> None:
    old = re.search(r"OLD_HOSTS: readonly string\[\] = \[\"([^\"]+)\"\]", SITE_TS)
    assert old and old.group(1) == "wowlab-peach.vercel.app"
    holders = sorted(
        str(p.relative_to(ROOT))
        for base in ("web/src", "lab/core/src")
        for p in (ROOT / base).rglob("*")
        if p.is_file()
        and p.suffix in {".ts", ".tsx", ".py", ".toml", ".json"}
        and "generated" not in p.parts
        and old.group(1) in p.read_text(encoding="utf-8", errors="replace")
    )
    assert holders == ["lab/core/src/battlehoned/sync.py", "web/src/lib/site.ts"], holders
