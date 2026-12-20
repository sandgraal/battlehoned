#!/usr/bin/env python3
"""Summarise subagent dispatches from this checkout's Claude Code transcripts.

Reads ``~/.claude/projects/<encoded checkout path>/<session>/subagents/*.jsonl``
and the ``.meta.json`` beside each. Prints one line per dispatch and the totals
per role, or, with ``--rows``, ``docs/handoffs/dispatch-log.md`` table rows.
This is the evidence the ``/conduct`` routing table is revised from.

Tokens are counted once per API response (a transcript repeats a response's
usage on each of its content blocks). Active minutes skip gaps longer than 15
minutes, which are waits between review rounds rather than work.

Stdlib only; runs on the system python3 (3.9+).
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

ROLES = (
    "security-reviewer",
    "domain-reviewer",
    "code-reviewer",
    "test-writer",
    "implementer",
    "pr-shepherd",
)
BUCKETS = {
    "test-writer": "graders",
    "code-reviewer": "review",
    "domain-reviewer": "review",
    "security-reviewer": "review",
    "implementer": "build",
    "pr-shepherd": "admin",
}
TICKET = re.compile(r"\b(M\d+-\d{2}[A-Z0-9]*|H-\d{2})\b")
VERDICT = re.compile(r"verdict:\s*`?([A-Z_]+(?:\(\d+\))?)")
IDLE_GAP_SECONDS = 15 * 60


@dataclass
class Dispatch:
    started: datetime
    role: str
    ticket: str
    model: str
    output_tokens: int
    input_tokens: int
    tool_uses: int
    active_minutes: float
    outcome: str


@dataclass
class Totals:
    runs: int = 0
    output_tokens: int = 0
    input_tokens: int = 0
    active_minutes: float = 0.0


def transcript_dir(explicit: Optional[str]) -> Path:
    if explicit:
        return Path(explicit).expanduser()
    common = subprocess.run(
        ["git", "rev-parse", "--path-format=absolute", "--git-common-dir"],
        capture_output=True,
        text=True,
        check=True,
    ).stdout.strip()
    checkout = str(Path(common).parent)
    encoded = re.sub(r"[^A-Za-z0-9]", "-", checkout)
    return Path.home() / ".claude" / "projects" / encoded


def parse_time(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def text_of(content: Any) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return " ".join(
            str(part.get("text", "")) for part in content if isinstance(part, dict)
        )
    return ""


def role_of(meta_role: str, prompt: str) -> str:
    """Custom agent types register at session start; before that, a
    general-purpose agent is told to act as a role in its prompt."""
    if meta_role in ROLES:
        return meta_role
    head = prompt[:400]
    mentioned = [(head.find(role), role) for role in ROLES if role in head]
    if mentioned:
        return min(mentioned)[1]
    return meta_role or "unknown"


def outcome_of(role: str, report: str) -> str:
    verdicts = VERDICT.findall(report)
    if verdicts:
        return str(verdicts[-1])
    if report.lstrip().startswith("BLOCKED"):
        return "BLOCKED"
    if role == "pr-shepherd" and "MERGED" in report:
        return "MERGED"
    if "pushed:" in report:
        return "PUSHED"
    return "-"


def read_dispatch(path: Path) -> Optional[Dispatch]:
    meta_role = ""
    meta = path.with_suffix(".meta.json")
    if meta.exists():
        try:
            meta_role = str(json.loads(meta.read_text(encoding="utf-8")).get("agentType") or "")
        except (OSError, ValueError):
            meta_role = ""

    stamps: List[datetime] = []
    usage_by_response: Dict[str, Dict[str, Any]] = {}
    prompt = report = model = ""
    tool_uses = 0
    with path.open(encoding="utf-8") as handle:
        for line in handle:
            try:
                entry = json.loads(line)
            except ValueError:
                continue
            if entry.get("timestamp"):
                stamps.append(parse_time(entry["timestamp"]))
            message = entry.get("message") or {}
            if entry.get("type") == "user" and not prompt:
                prompt = text_of(message.get("content"))
            if entry.get("type") != "assistant":
                continue
            name = message.get("model") or ""
            if name and not name.startswith("<"):
                model = name
            if message.get("usage"):
                key = message.get("id") or entry.get("requestId") or entry.get("uuid")
                usage_by_response[str(key or len(usage_by_response))] = message["usage"]
            for part in message.get("content") or []:
                if not isinstance(part, dict):
                    continue
                if part.get("type") == "tool_use":
                    tool_uses += 1
                elif part.get("type") == "text" and part.get("text"):
                    report = part["text"]

    if not stamps:
        return None
    stamps.sort()
    gaps = ((later - earlier).total_seconds() for earlier, later in zip(stamps, stamps[1:]))
    active_seconds = sum(gap for gap in gaps if gap <= IDLE_GAP_SECONDS)
    usages = list(usage_by_response.values())
    role = role_of(meta_role, prompt)
    ticket = TICKET.search(prompt[:400])
    return Dispatch(
        started=stamps[0],
        role=role,
        ticket=ticket.group(1) if ticket else "-",
        model=model.replace("claude-", "") or "-",
        output_tokens=sum(int(u.get("output_tokens", 0)) for u in usages),
        input_tokens=sum(
            int(u.get("input_tokens", 0))
            + int(u.get("cache_read_input_tokens", 0))
            + int(u.get("cache_creation_input_tokens", 0))
            for u in usages
        ),
        tool_uses=tool_uses,
        active_minutes=active_seconds / 60,
        outcome=outcome_of(role, report),
    )


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(
        description="Summarise subagent dispatches from Claude Code transcripts."
    )
    parser.add_argument("--transcripts", help="transcript directory (default: this checkout's)")
    parser.add_argument("--session", default="", help="only sessions whose id starts with this")
    parser.add_argument("--since", help="only dispatches started on or after this UTC date, YYYY-MM-DD")
    parser.add_argument("--rows", action="store_true", help="print dispatch-log.md table rows")
    args = parser.parse_args(argv)

    root = transcript_dir(args.transcripts)
    paths = sorted(root.glob(f"{args.session}*/subagents/*.jsonl"))
    dispatches = [d for d in (read_dispatch(p) for p in paths) if d is not None]
    if args.since:
        floor = datetime.strptime(args.since, "%Y-%m-%d").replace(tzinfo=timezone.utc)
        dispatches = [d for d in dispatches if d.started >= floor]
    if not dispatches:
        print(f"no subagent transcripts under {root}", file=sys.stderr)
        return 1
    dispatches.sort(key=lambda d: d.started)

    for d in dispatches:
        if args.rows:
            print(
                f"| {d.started:%Y-%m-%d} | {d.ticket} | {d.role} | {d.model} "
                f"| {d.output_tokens // 1000} out / {d.input_tokens // 1000} in "
                f"| {d.tool_uses} | {d.active_minutes:.0f} | {d.outcome} | - |"
            )
        else:
            print(
                f"{d.started:%m-%d %H:%M}  {d.role:<17} {d.ticket:<8} {d.model:<14} "
                f"out {d.output_tokens // 1000:>5}k  in {d.input_tokens // 1000:>6}k  "
                f"tools {d.tool_uses:>4}  active {d.active_minutes:>4.0f}m  {d.outcome}"
            )
    if args.rows:
        return 0

    per_role: Dict[str, Totals] = defaultdict(Totals)
    per_bucket: Dict[str, int] = defaultdict(int)
    for d in dispatches:
        totals = per_role[d.role]
        totals.runs += 1
        totals.output_tokens += d.output_tokens
        totals.input_tokens += d.input_tokens
        totals.active_minutes += d.active_minutes
        per_bucket[BUCKETS.get(d.role, "other")] += d.output_tokens
    all_output = sum(per_bucket.values()) or 1

    print("\nrole               runs   out k     in k  active m  share of out")
    for role, t in sorted(per_role.items(), key=lambda item: -item[1].output_tokens):
        print(
            f"{role:<17} {t.runs:>5} {t.output_tokens // 1000:>7} {t.input_tokens // 1000:>8} "
            f"{t.active_minutes:>9.0f}  {t.output_tokens / all_output:>11.0%}"
        )
    shares = sorted(per_bucket.items(), key=lambda item: -item[1])
    print("\n" + "  ".join(f"{name} {tokens / all_output:.0%}" for name, tokens in shares))
    build = per_bucket.get("build", 0)
    if build:
        ratio = (per_bucket.get("graders", 0) + per_bucket.get("review", 0)) / build
        print(f"graders + review : build, output tokens = {ratio:.1f} : 1")
    return 0


if __name__ == "__main__":
    sys.exit(main())
