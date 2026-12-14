"""Write the web app's report fixtures from the captured install (M26-11).

`web/fixtures/reports/<kind>.json` holds, for each kind in
`wowlab_core.syncpacket.REPORT_MODELS`, the `ReportItem` that `wowlab sync`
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
- runs each command as a player would (`python -P -m wowlab_core ... --json`,
  stdin closed) for the captured character;
- rewrites every absolute path (`syncpacket.PathSanitizer`, ADR-0050
  decision 6: relative inside the install, `<path>` for the user data
  directory, the home, this checkout and anything else), then replaces the
  account folder and the login name (`advice.redactor`), and refuses to
  write a report that still names the account folder, the temporary
  folder or the checkout;
- runs `addons updates --all` with a constructed `Questie` folder added
  whose TOC names its GitHub repository, in a child whose https handler
  replays `fixtures/github/Questie--Questie.2026-12-01.json` and whose
  sockets refuse; `sv list` three times (plain, `--orphans`,
  `--unreadable`), one kind each.

The output is not byte-stable across machines (file times come from the
checkout), so there is no `--check`. `tests/web/test_report_fixtures.py`
checks the committed files instead: one per kind, each a valid `ReportItem`
body for today's model, with no account-level identifier. When a report
model changes, that test fails and this script is the fix. The provenance
row is in `lab/core/tests/fixtures/README.md`.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
from datetime import UTC, datetime
from pathlib import Path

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
from wowlab_core import addongithub, cli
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
sys.argv = ["wowlab", *sys.argv[2:]]
cli.app(prog_name="wowlab")
"""


def fixture_name(kind: str) -> str:
    """`char show` -> `char-show.json`, `sv list --orphans` -> `sv-list--orphans.json`."""
    return kind.replace(" --", "--").replace(" ", "-") + ".json"


def _arguments(kind: str, root: Path) -> list[str]:
    """What each command is given: the captured character and install."""
    character = ["--character", CHARACTER]
    at = ["--root", str(root)]
    if kind == "log practice-trends":
        return ["--character", NAME]
    if kind in ("market history", "snap list"):
        return []
    if kind == "addons updates":
        return ["--all", *at]
    if kind.startswith("sv list"):
        return [*character, *at]
    if kind.startswith(("addons ", "doctor")):
        return at
    return [*character, *at]


def _environment(home: Path, root: Path) -> dict[str, str]:
    env = {k: v for k, v in os.environ.items() if not k.startswith("WOWLAB_")}
    for name in ("HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "XDG_DATA_HOME"):
        env[name] = str(home)
    for name in ("HTTPS_PROXY", "HTTP_PROXY", "ALL_PROXY", "https_proxy", "http_proxy"):
        env[name] = DEAD_PROXY
    env["all_proxy"] = DEAD_PROXY
    env.pop("NO_PROXY", None)
    env.pop("no_proxy", None)
    env["WOWLAB_WOW_ROOT"] = str(root)
    return env


def _run(env: dict[str, str], cwd: Path, *argv: str) -> subprocess.CompletedProcess[str]:
    if argv[:2] == ("addons", "updates"):
        program = ["-c", _REPLAYED_UPDATES, str(QUESTIE_REPLY)]
    else:
        program = ["-m", "wowlab_core"]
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


def _child_data_dir(env: dict[str, str]) -> Path:
    probe = subprocess.run(
        [
            sys.executable,
            "-P",
            "-c",
            "import platformdirs; print(platformdirs.user_data_path('wowlab'))",
        ],
        env=env,
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
        timeout=60,
        check=True,
    )
    return Path(probe.stdout.strip())


def build(out_dir: Path = OUT_DIR) -> list[Path]:
    """Run every allowlisted command and write its fixture; the paths written."""
    from wowlab_core import advice, syncpacket

    written: list[Path] = []
    with tempfile.TemporaryDirectory(prefix="wowlab-m26-11-") as tmp:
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
        took = _run(env, base, "snap", "create", "--flavor", FLAVOR, "--json")
        if took.returncode != 0:
            raise SystemExit(f"snap create failed: {took.stderr}")

        saved = {k: os.environ.get(k) for k in ("HOME", "USERPROFILE")}
        os.environ["HOME"] = os.environ["USERPROFILE"] = str(home)
        try:
            redactor = advice.redactor(root)
        finally:
            for key, value in saved.items():
                if value is None:
                    os.environ.pop(key, None)
                else:
                    os.environ[key] = value

        # ADR-0050 decision 6: no path goes up. The install's paths become
        # relative, the data directory's, the home's and this checkout's
        # (a package path) `<path>`.
        paths = syncpacket.PathSanitizer(
            root, flavor_folders=[FLAVOR], others=[data, home, ROOT, base]
        )

        me = syncpacket.CharacterRef(name=NAME, realm=REALM, region=REGION)
        out_dir.mkdir(parents=True, exist_ok=True)
        for kind in syncpacket.REPORT_KINDS:
            done = _run(env, base, *kind.split(), *_arguments(kind, root), "--json")
            if done.returncode != 0:
                raise SystemExit(f"{kind} exited {done.returncode}: {done.stderr[-2000:]}")
            body = json.loads(done.stdout)
            item = syncpacket.make_report_item(
                kind, me, body, paths=paths, replace=redactor, synced_at=SYNCED_AT
            )
            text = json.dumps(item.model_dump(mode="json"), indent=2, ensure_ascii=False) + "\n"
            for leak in (ACCOUNT, str(base), str(ROOT)):
                if leak in text:
                    at = text.index(leak)
                    raise SystemExit(
                        f"{kind}: the report still names {leak!r}: {text[at - 80 : at + 200]}"
                    )
            path = out_dir / fixture_name(kind)
            path.write_text(text, encoding="utf-8", newline="\n")
            written.append(path)
    return written


def main() -> int:
    for path in build():
        print(f"wrote {path.relative_to(ROOT).as_posix()}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
