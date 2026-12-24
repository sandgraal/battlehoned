"""Write the web app's report fixtures from the captured install (M26-11).

`web/fixtures/reports/<kind>.json` holds, for each kind in
`battlehoned.syncpacket.REPORT_MODELS`, the `ReportItem` that `battlehoned sync`
would send: the command's `--json` report, run against a copy of the captured
install `lab/core/tests/fixtures/macos-70888/` (with the captured combat log
of `fixtures/macos/forever/Logs/`), redacted by ADR-0032's redactor
(`advice.redactor`) and wrapped by `syncpacket.make_report_item`. The web
parity pages (M26-12 to M26-15) are built and tested on them.

    uv run python scripts/gen_report_fixtures.py

What it does, all of it under a new temporary folder and never in the
repository except the output folder:

- copies the captured flavor into `<tmp>/home/World of Warcraft/`, with
  `HOME` and every user data variable pointing at `<tmp>/home` and every
  proxy variable at a dead proxy, so the children's user data directory is
  under `<tmp>` and nothing reaches the network;
- takes one snapshot into that store (`snap create`), so `snap list` and
  `char history` have something to show;
- runs each command as a player would (`python -P -m battlehoned ... --json`,
  stdin closed) for the captured character;
- wraps each report with `syncpacket.make_report_item`, which runs
  ADR-0032's redactor and then `syncpacket.PathSanitizer` (ADR-0050
  decision 6: relative inside the install, `<path>` for the user data and
  config directories, the home, this checkout and anything else), with
  this process's home and user folders pointed at the sandbox, and refuses
  to write a report that still names the account folder, the temporary
  folder or the checkout;
- plants the recorded wago.tools tables of 1.60.1.70888 (`fixtures/wago/`,
  whole or ID-filtered subsets) in that cache, so `char twink` downloads
  nothing;
- runs `addons updates --all` with a constructed `Questie` folder added
  whose TOC names its GitHub repository, in a child whose https handler
  replays `fixtures/github/Questie--Questie.2026-12-01.json` and whose
  sockets refuse; `sv list` three times (plain, `--orphans`,
  `--unreadable`), one kind each;
- runs `addons errors` and `addons usage` on a second install
  (`_diagnostics_install`): `macos-71139`'s `.build.info` and the
  character's schema-5 `Battlehoned.lua`, with M25-23's constructed `errors` and
  `resources` sections spliced in by `test_labaddon_errors_resources.py`'s
  own `spliced`;
- so that M27-03's kinds have something to show, adds constructed data of
  the player's own (`_constructed_extras`): a copy of the captured character's
  folder, in the snapshot and then removed, for `char kept`; one saved talent
  plan and one saved look; two lines of `battlehoned mcp`'s call log; and one
  `profile save`.

`--only KIND` (repeatable) writes those kinds' fixtures alone.

`--level-30` writes `web/fixtures/character/level-30/char-twink.json`
instead (M31-01): the level 30 save of `macos-71139` over the captured
character, scored over the whole recorded game tables of 1.60.1.71542 (the
ID-filtered subsets of 70888 lack most of what that character wears). The
sandbox's `.build.info` is given that version (**constructed**), so that the
report names the tables it used; the icon and race tables are the older
recordings, as above.

The output is not byte-stable across machines (file times come from the
checkout), so there is no `--check`. `tests/web/test_report_fixtures.py`
checks the committed files instead: one per kind, each a valid `ReportItem`
body for today's model, with no account-level identifier. When a report
model changes, that test fails and this script is the fix. The provenance
row is in `web/fixtures/README.md`.
"""

from __future__ import annotations

import argparse
import gzip
import json
import lzma
import os
import shutil
import subprocess
import sys
import tempfile
from collections.abc import Sequence
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ROOT / "lab" / "core" / "tests" / "fixtures"
CAPTURE = FIXTURES / "macos-70888"
LOG_CAPTURE = FIXTURES / "macos" / "forever" / "Logs"
OUT_DIR = ROOT / "web" / "fixtures" / "reports"
FLAVOR = "_forever_"  # the provenance row's flavor folder (scripts may name it)
ACCOUNT = "LABACCOUNTA"  # the capture's account pseudonym
CHARACTER = "Sandgraal-Rizzen"
NAME, REALM, REGION = "Sandgraal", "Rizzen", "us"
SYNCED_AT = datetime(2026, 12, 14, 12, 0, tzinfo=UTC)
DEAD_PROXY = "http://127.0.0.1:9"


WAGO = FIXTURES / "wago"
VERSION = "1.60.1.70888"  # the capture's client version (scripts may name it)
# `twink.TABLES` and `pictures.ITEM_ICON_TABLES`, as recorded for VERSION.
TWINK_TABLES = (
    "Item",
    "ItemSparse",
    "RandPropPoints",
    "ItemXBonusTree",
    "ItemBonusTreeNode",
    "ItemBonus",
    "ItemNameDescription",
    "Faction",
    "ItemModifiedAppearance",
    "ItemAppearance",
    "ManifestInterfaceData",
)
# `addons errors` and `addons usage` (M25-23) read the lab-addon's `errors`
# and `resources` sections, which no capture holds yet: they run on a second
# install, `macos-71139`'s schema-5 Battlehoned.lua with the constructed sections
# of `lab/core/tests/test_labaddon_errors_resources.py` spliced in, as that
# test splices them (and as M26-14's `addons-errors.json` was made).
DIAGNOSTICS_CAPTURE = FIXTURES / "macos-71139"
DIAGNOSTICS_TEST = ROOT / "lab" / "core" / "tests" / "test_labaddon_errors_resources.py"
# `log practice` and `live recap` (M27-03) run there too, with the captured
# combat log: that record holds the game id the log gives its player, and
# `macos-70888`'s holds none.
DIAGNOSTICS_KINDS = ("addons errors", "addons usage", "log practice", "live recap")
GITHUB = FIXTURES / "github"
QUESTIE_REPLY = GITHUB / "Questie--Questie.2026-12-01.json"
# A constructed addon folder (as `test_cli_addons_updates.py` adds one): the
# capture's addons name no GitHub repository, so `addons updates --all`
# would ask about none; this one names Questie's, whose recorded reply
# (`fixtures/github/`) answers.
QUESTIE_TOC = (
    "## Title: Questie\n## Version: 12.15.0\n"
    "## X-Website: https://github.com/Questie/Questie\nQuestie.lua\n"
)
# `addons updates` asks GitHub, so it runs in a child whose https handler
# replays the recorded reply and whose sockets refuse: nothing goes online.
_REPLAYED_UPDATES = """
import io, socket, sys, urllib.request, urllib.response
from email.message import Message
from pathlib import Path
from typing import Any, cast
from battlehoned import addongithub, cli
reply = Path(sys.argv[1]).read_bytes()
url = addongithub.releases_url("Questie/Questie")
def refuse(*a, **k):
    raise OSError("no network while writing fixtures")
socket.create_connection = refuse
socket.socket.connect = refuse
def https_open(self, req):
    code, body = (200, reply) if req.full_url == url else (404, b"")
    answer = urllib.response.addinfourl(io.BytesIO(body), Message(), req.full_url, code)
    cast(Any, answer).msg = "recorded"
    return answer
urllib.request.HTTPSHandler.https_open = https_open
sys.argv = ["battlehoned", *sys.argv[2:]]
cli.app(prog_name="battlehoned")
"""


LEVEL_30_CAPTURE = FIXTURES / "macos-71139"
LEVEL_30_OUT = ROOT / "web" / "fixtures" / "character" / "level-30"
LEVEL_30_VERSION = "1.60.1.71542"  # its whole tables are recorded (scripts may name it)
LEVEL_30_SAVED = datetime(2026, 12, 1, 2, 0, tzinfo=UTC)  # the save's time, as README.md says
LEVEL_30_SYNCED = datetime(2026, 12, 1, 2, 6, 14, tzinfo=UTC)


KEPT = "Constructedkept-Rizzen"  # the constructed second character


def _character_folder(root: Path, name: str) -> Path:
    return root / FLAVOR / "WTF" / "Account" / ACCOUNT / "1" / name


def _constructed_extras(data: Path) -> None:
    """A saved talent plan, a saved look and two `mcp log` lines, all made up."""
    from battlehoned import looks, lookstore, mcp, talents, talentstore

    talentstore.PlanStore(data / "talents").save(
        talentstore.SavedPlan(
            saved_build=VERSION,
            plan=talents.Plan(
                name="constructed-plan",
                tree=1,
                build=VERSION,
                nodes=(talents.PlanNode(node=1, rank=1), talents.PlanNode(node=2, rank=2)),
                level=29,
            ),
        )
    )
    lookstore.LookStore(data / "looks").save(
        lookstore.SavedLook(
            saved_build=VERSION,
            look=looks.Look(
                name="constructed-look", race_id=1, body_type=0, class_id=1, choices={1: 2, 3: 4}
            ),
        )
    )
    calls = [
        mcp.LogEntry(
            time="2026-12-14T11:00:00+00:00",
            tool=mcp.TOOLS[0].name,
            arguments={},
            returned_bytes=1200,
            outcome="ok",
        ),
        mcp.LogEntry(
            time="2026-12-14T11:01:00+00:00",
            tool=mcp.PROPOSAL_TOOL,
            arguments={"character": CHARACTER},
            returned_bytes=300,
            outcome="error",
        ),
    ]
    log = data / mcp._FOLDER / mcp._LOG_FILE
    log.parent.mkdir(parents=True, exist_ok=True)
    text = "".join(c.model_dump_json() + "\n" for c in calls)
    log.write_text(text, encoding="utf-8", newline="\n")


def fixture_name(kind: str) -> str:
    """`char show` -> `char-show.json`, `sv list --orphans` -> `sv-list--orphans.json`."""
    return kind.replace(" --", "--").replace(" ", "-") + ".json"


def _diagnostics_install(home: Path) -> Path:
    """The second install, for `DIAGNOSTICS_KINDS`."""
    import importlib.util

    spec = importlib.util.spec_from_file_location("_m25_23_sections", DIAGNOSTICS_TEST)
    if spec is None or spec.loader is None:
        raise SystemExit(f"cannot load {DIAGNOSTICS_TEST}")
    sections = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(sections)
    data: bytes = sections.spliced(sections.ERRORS_CONSTRUCTED, sections.RESOURCES_CONSTRUCTED)
    root = home / "Games" / "World of Warcraft"
    (root / FLAVOR).mkdir(parents=True)
    shutil.copy2(DIAGNOSTICS_CAPTURE / ".build.info", root / ".build.info")
    shutil.copy2(DIAGNOSTICS_CAPTURE / "forever" / ".flavor.info", root / FLAVOR / ".flavor.info")
    folder = root / FLAVOR / "WTF" / "Account" / ACCOUNT / "1" / CHARACTER / "SavedVariables"
    folder.mkdir(parents=True)
    (folder / "Battlehoned.lua").write_bytes(data)
    shutil.copytree(LOG_CAPTURE, root / FLAVOR / "Logs")
    return root


def _arguments(kind: str, root: Path) -> list[str]:
    """What each command is given: the captured character and install."""
    character = ["--character", CHARACTER]
    at = ["--root", str(root)]
    if kind == "log practice-trends":
        return ["--character", NAME]
    if kind in (
        "market history",
        "snap list",
        "snap verify",
        "profile list",
        "mcp log",
        "talents list",
        "looks list",
    ):
        return []
    if kind in ("filemap gaps", "install show", "char kept"):
        return at
    if kind == "live recap":
        return [*character, "--character-only", *at]
    if kind == "addons updates":
        return ["--all", *at]
    if kind.startswith("sv list"):
        return [*character, *at]
    if kind.startswith(("addons ", "doctor")):
        return at
    return [*character, *at]


_USER_VARIABLES = ("HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "XDG_DATA_HOME")


def _environment(home: Path, root: Path) -> dict[str, str]:
    env = {k: v for k, v in os.environ.items() if not k.startswith("BATTLEHONED_")}
    for name in _USER_VARIABLES:
        env[name] = str(home)
    for name in ("HTTPS_PROXY", "HTTP_PROXY", "ALL_PROXY", "https_proxy", "http_proxy"):
        env[name] = DEAD_PROXY
    env["all_proxy"] = DEAD_PROXY
    env.pop("NO_PROXY", None)
    env.pop("no_proxy", None)
    env["BATTLEHONED_WOW_ROOT"] = str(root)
    return env


def _run(env: dict[str, str], cwd: Path, *argv: str) -> subprocess.CompletedProcess[str]:
    if argv[:2] == ("addons", "updates"):
        program = ["-c", _REPLAYED_UPDATES, str(QUESTIE_REPLY)]
    else:
        program = ["-m", "battlehoned"]
    return subprocess.run(
        [sys.executable, "-P", *program, *argv],
        env=env,
        cwd=cwd,
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
        timeout=600,
        check=False,
    )


def _child_data_dir(env: dict[str, str], kind: str = "data") -> Path:
    """The children's user data (or config) directory."""
    probe = subprocess.run(
        [
            sys.executable,
            "-P",
            "-c",
            f"import platformdirs; print(platformdirs.user_{kind}_path('battlehoned'))",
        ],
        env=env,
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
        timeout=60,
        check=True,
    )
    return Path(probe.stdout.strip())


def build(out_dir: Path = OUT_DIR, only: Sequence[str] = ()) -> list[Path]:
    """Run every allowlisted command (or those in `only`) and write its
    fixture; the paths written."""
    from battlehoned import syncpacket

    written: list[Path] = []
    with tempfile.TemporaryDirectory(prefix="battlehoned-m26-11-") as tmp:
        base = Path(tmp).resolve()
        home = base / "home"
        root = home / "World of Warcraft"
        root.mkdir(parents=True)
        shutil.copy2(CAPTURE / ".build.info", root / ".build.info")
        shutil.copytree(CAPTURE / "forever", root / FLAVOR)
        shutil.copytree(LOG_CAPTURE, root / FLAVOR / "Logs")
        questie = root / FLAVOR / "Interface" / "AddOns" / "Questie"
        questie.mkdir(parents=True)
        (questie / "Questie.toc").write_text(QUESTIE_TOC, encoding="utf-8", newline="\n")
        env = _environment(home, root)
        data = _child_data_dir(env)
        if base not in data.resolve().parents:
            raise SystemExit(f"the user data directory does not follow HOME here: {data}")
        # `char twink` reads game tables it would download from wago.tools;
        # the recordings of the capture's version are planted in the cache.
        tables = data / "gamedata" / "tables" / VERSION
        tables.mkdir(parents=True, exist_ok=True)
        for table in TWINK_TABLES:
            whole = WAGO / f"{table}.{VERSION}.csv"
            recorded = whole if whole.is_file() else WAGO / f"{table}.{VERSION}.subset.csv"
            shutil.copy2(recorded, tables / f"{table}.csv")
        # The race table (a side for `char twink`) was not recorded at this
        # build; 70058's stands in, so that nothing is downloaded.
        shutil.copy2(WAGO / "ChrRaces.1.60.1.70058.csv", tables / "ChrRaces.csv")
        shutil.copytree(_character_folder(root, CHARACTER), _character_folder(root, KEPT))
        took = _run(env, base, "snap", "create", "--flavor", FLAVOR, "--json")
        if took.returncode != 0:
            raise SystemExit(f"snap create failed: {took.stderr}")
        shutil.rmtree(_character_folder(root, KEPT))
        saved_profile = _run(
            env, base, "profile", "save", "constructed", "--preset", "ui", "--flavor", FLAVOR
        )
        if saved_profile.returncode != 0:
            raise SystemExit(f"profile save failed: {saved_profile.stderr}")
        _constructed_extras(data)

        me = syncpacket.CharacterRef(name=NAME, realm=REALM, region=REGION)
        out_dir.mkdir(parents=True, exist_ok=True)
        # `make_report_item` builds the redactor and the path sanitizer from
        # this process's home and user folders: point them at the sandbox.
        saved = {name: os.environ.get(name) for name in _USER_VARIABLES}
        os.environ.update({name: env[name] for name in _USER_VARIABLES})
        diagnostics = _diagnostics_install(home)
        try:
            for kind in only or syncpacket.REPORT_KINDS:
                at = diagnostics if kind in DIAGNOSTICS_KINDS else root
                written.append(_one(kind, me, env, base, at, out_dir))
        finally:
            for name, value in saved.items():
                if value is None:
                    os.environ.pop(name, None)
                else:
                    os.environ[name] = value
    return written


def _plant_whole(tables: Path) -> None:
    """The whole tables of `LEVEL_30_VERSION`, and the icon and race tables
    that build has no recording of, from the older ones."""
    for table in TWINK_TABLES:
        for name, unpack in (
            (f"{table}.{LEVEL_30_VERSION}.csv", None),
            (f"{table}.{LEVEL_30_VERSION}.csv.gz", gzip.decompress),
            (f"{table}.{LEVEL_30_VERSION}.csv.xz", lzma.decompress),
            (f"{table}.{VERSION}.csv", None),
            (f"{table}.{VERSION}.subset.csv", None),
        ):
            if (WAGO / name).is_file():
                data = (WAGO / name).read_bytes()
                (tables / f"{table}.csv").write_bytes(unpack(data) if unpack else data)
                break
    shutil.copy2(WAGO / "ChrRaces.1.60.1.70058.csv", tables / "ChrRaces.csv")


def build_level_30(out_dir: Path = LEVEL_30_OUT) -> Path:
    """The demo level 30 character's `char twink` fixture."""
    from battlehoned import syncpacket

    with tempfile.TemporaryDirectory(prefix="battlehoned-m31-01-") as tmp:
        base = Path(tmp).resolve()
        home = base / "home"
        root = home / "World of Warcraft"
        root.mkdir(parents=True)
        info = (CAPTURE / ".build.info").read_bytes()
        if VERSION.encode() not in info:
            raise SystemExit(f"the capture's .build.info does not name {VERSION}")
        (root / ".build.info").write_bytes(
            info.replace(VERSION.encode(), LEVEL_30_VERSION.encode())
        )
        shutil.copytree(CAPTURE / "forever", root / FLAVOR)
        saved_at = int(LEVEL_30_SAVED.timestamp()) * 1_000_000_000
        saves = Path("WTF", "Account", ACCOUNT, "1", CHARACTER, "SavedVariables")
        # The capture's one save in that folder, under the addon's name of the time.
        [save] = sorted((LEVEL_30_CAPTURE / "forever" / saves).glob("*.lua"))
        later = root / FLAVOR / saves / save.name
        shutil.copyfile(save, later)
        os.utime(later, ns=(saved_at, saved_at))
        env = _environment(home, root)
        data = _child_data_dir(env)
        if base not in data.resolve().parents:
            raise SystemExit(f"the user data directory does not follow HOME here: {data}")
        tables = data / "gamedata" / "tables" / LEVEL_30_VERSION
        tables.mkdir(parents=True, exist_ok=True)
        _plant_whole(tables)
        me = syncpacket.CharacterRef(name=NAME, realm=REALM, region=REGION)
        saved = {name: os.environ.get(name) for name in _USER_VARIABLES}
        os.environ.update({name: env[name] for name in _USER_VARIABLES})
        try:
            return _one("char twink", me, env, base, root, out_dir, LEVEL_30_SYNCED)
        finally:
            for name, value in saved.items():
                if value is None:
                    os.environ.pop(name, None)
                else:
                    os.environ[name] = value


def _one(
    kind: str,
    me: Any,
    env: dict[str, str],
    base: Path,
    root: Path,
    out_dir: Path,
    synced_at: datetime = SYNCED_AT,
) -> Path:
    """Run `kind` and write its fixture."""
    from battlehoned import syncpacket

    done = _run(
        env, base, *syncpacket.report_command(kind).split(), *_arguments(kind, root), "--json"
    )
    if done.returncode != 0:
        raise SystemExit(f"{kind} exited {done.returncode}: {done.stderr[-2000:]}")
    body = json.loads(done.stdout)
    # `char kept` goes only for opted-in characters: the constructed one is.
    item = syncpacket.make_report_item(
        kind,
        me,
        body,
        install_root=root,
        synced_at=synced_at,
        opted_in={(FLAVOR, ACCOUNT, f"1/{KEPT}")},
    )
    text = json.dumps(item.model_dump(mode="json"), indent=2, ensure_ascii=False) + "\n"
    for leak in (ACCOUNT, str(base), str(ROOT)):
        if leak in text:
            raise SystemExit(f"{kind}: the report still names {leak!r}")
    path = out_dir / fixture_name(kind)
    path.write_text(text, encoding="utf-8", newline="\n")
    return path


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    parser.add_argument("--only", action="append", default=[], metavar="KIND")
    parser.add_argument("--level-30", action="store_true", help="the demo level 30 gear fixture")
    args = parser.parse_args(argv)
    if args.level_30:
        print(f"wrote {build_level_30().relative_to(ROOT).as_posix()}")
        return 0
    for path in build(only=args.only):
        print(f"wrote {path.relative_to(ROOT).as_posix()}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
