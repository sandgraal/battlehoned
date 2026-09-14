#!/usr/bin/env python3
"""SessionStart: print where the project stands so the session can orient in one read.

Output (stdout) is added to the session context, so it is kept short:
branch and working-tree state, the conductor lock if one is held, then the
eligible ticket frontier from docs/BACKLOG.md. A ticket counts as done when
its heading is ticked (`## [x] M1-02 — …`) or a merged PR title carries
`(M1-02)` (best effort via `gh`, skipped when offline).

The conductor lock (`.claude/conductor.lock`, gitignored) is advisory: the
`/conduct` skill writes it at orient and removes it at end of session so a
second session sees that a conductor is already live before it dispatches.
This hook only reports it; it never denies anything, because two legitimate
sessions must never lock each other out.
"""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from _common import checkout_root, read_hook_input

# Ticket ids: M<milestone>-<nn> or H-<nn> (harness), with an optional suffix
# of capitals and digits: M1-02T (grader twin of M1-02), M1-01T2, M3-03F.
# Ids are matched whole, so M1-01T never stands in for M1-01T2 or M1-01.
TICKET_ID = r"(?:M\d+|H)-\d+[A-Z0-9]*"
HEADING = re.compile(rf"^## \[( |x)\] ({TICKET_ID}) — (.+?)\s*$")
DEPENDS = re.compile(r"\*\*Depends on:\*\*\s*(.*?)(?:·|$)")
TICKET = re.compile(rf"(?<![A-Za-z0-9-])({TICKET_ID})(?![A-Za-z0-9-])")
MERGED_TITLE = re.compile(rf"\(({TICKET_ID})\)")


def _run(args: list[str], cwd: Path, timeout: int = 8) -> str:
    try:
        out = subprocess.run(
            args, cwd=str(cwd), capture_output=True, text=True, timeout=timeout, check=False
        )
    except (OSError, subprocess.TimeoutExpired):
        return ""
    return out.stdout.strip()


def merged_ticket_ids(root: Path) -> set[str]:
    if shutil.which("gh") is None:
        return set()
    raw = _run(["gh", "pr", "list", "--state", "merged", "--limit", "300", "--json", "title"], root)
    if not raw:
        return set()
    try:
        titles = [str(item.get("title", "")) for item in json.loads(raw)]
    except (json.JSONDecodeError, AttributeError):
        return set()
    found: set[str] = set()
    for title in titles:
        found.update(m.group(1) for m in MERGED_TITLE.finditer(title))
    return found


STALE_LOCK_HOURS = 12


def conductor_lock_line(root: Path, now: datetime | None = None) -> str | None:
    """One advisory line about `.claude/conductor.lock`, or None when unlocked."""
    lock = root / ".claude" / "conductor.lock"
    if not lock.exists():
        return None
    try:
        data = json.loads(lock.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return "[gse] conductor lock present but unreadable — run ListAgents before /conduct"
    if not isinstance(data, dict):
        return "[gse] conductor lock present but unreadable — run ListAgents before /conduct"
    name = str(data.get("name") or "unnamed session")
    session = str(data.get("session") or "?")
    started = str(data.get("started") or "")
    age = ""
    try:
        began = datetime.fromisoformat(started.replace("Z", "+00:00"))
        if began.tzinfo is None:
            began = began.replace(tzinfo=timezone.utc)
        current = now or datetime.now(timezone.utc)
        hours = (current - began).total_seconds() / 3600
        age = f", {hours:.0f}h ago"
        if hours > STALE_LOCK_HOURS:
            age += f" (older than {STALE_LOCK_HOURS}h — probably stale)"
    except ValueError:
        pass
    return (
        f"[gse] conductor lock: {name} (session {session}) since {started or '?'}{age}"
        " — another conductor may be live; run ListAgents before /conduct"
    )


def frontier(backlog_text: str, merged: set[str]) -> tuple[list[str], list[str], int]:
    """Return (eligible ticket lines, blocked ticket lines, done count)."""
    tickets: list[tuple[str, str, bool, set[str]]] = []
    current: tuple[str, str, bool] | None = None
    deps: set[str] = set()
    for line in backlog_text.splitlines():
        m = HEADING.match(line)
        if m:
            if current:
                tickets.append((current[0], current[1], current[2], deps))
            current = (m.group(2), m.group(3), m.group(1) == "x")
            deps = set()
            continue
        if current:
            d = DEPENDS.search(line)
            if d:
                deps = set(TICKET.findall(d.group(1)))
    if current:
        tickets.append((current[0], current[1], current[2], deps))
    done = {t[0] for t in tickets if t[2]} | merged
    eligible: list[str] = []
    blocked: list[str] = []
    for tid, title, _ticked, tdeps in tickets:
        if tid in done:
            continue
        missing = sorted(tdeps - done)
        if missing:
            blocked.append(f"{tid} {title} (needs {', '.join(missing)})")
        else:
            eligible.append(f"{tid} {title}")
    return eligible, blocked, len(done & {t[0] for t in tickets})


def main() -> None:
    data = read_hook_input() or {}
    root = checkout_root(Path(str(data.get("cwd") or Path.cwd())).resolve())
    if root is None:
        return
    branch = _run(["git", "branch", "--show-current"], root) or "(detached)"
    status = _run(["git", "status", "--short"], root)
    dirty = len(status.splitlines())
    print(f"[gse] branch={branch} dirty_files={dirty}")
    lock_line = conductor_lock_line(root)
    if lock_line:
        print(lock_line)
    backlog = root / "docs" / "BACKLOG.md"
    if backlog.exists():
        eligible, blocked, done = frontier(
            backlog.read_text(encoding="utf-8"), merged_ticket_ids(root)
        )
        print(f"[gse] backlog: {done} done, {len(eligible)} eligible, {len(blocked)} blocked")
        for line in eligible[:8]:
            print(f"  ready   {line}")
        for line in blocked[:4]:
            print(f"  blocked {line}")
    print("[gse] conductor entry point: /conduct next  (docs/AGENT_WORKFLOW.md)")


if __name__ == "__main__":
    main()
