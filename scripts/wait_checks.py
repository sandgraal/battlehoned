#!/usr/bin/env python3
"""Block until a commit's CI is decided, then print one short summary.

For pr-shepherd: one blocking Bash call replaces a hand-written poll loop,
and the agent reads a few lines instead of every poll's output.

    python3 scripts/wait_checks.py <sha> [--interval 180] [--budget 560]

"Required" means the contexts in .github/rulesets/main.json plus the suite
("Lint, typecheck, tests"), which holds the merge though it is not in the
ruleset. A required check that has not appeared yet counts as pending, so a
partial list right after a push never reads as green.

Exit codes:
  0  every required check passed and the suite read SUCCESS
     (non-required failures are listed)
  1  a required check failed, or the suite was skipped or neutral (listed)
  2  usage or gh error
  3  budget used up with required checks still pending: call again

The default budget stays under the Bash tool's 600 s cap. Stdlib only, so the
system python3 (3.9) runs it.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REPO = "sandgraal/battlehoned"
SUITE = "Lint, typecheck, tests"
OK = {"success", "skipped", "neutral"}


def required_contexts() -> set[str]:
    ruleset = json.loads((ROOT / ".github/rulesets/main.json").read_text(encoding="utf-8"))
    found: set[str] = {SUITE}
    for rule in ruleset.get("rules", []):
        params = rule.get("parameters") or {}
        for check in params.get("required_status_checks", []):
            found.add(check["context"])
    return found


def check_runs(sha: str) -> dict[str, tuple[str, str]]:
    try:
        out = subprocess.run(
            [
                "gh",
                "api",
                "--paginate",
                f"repos/{REPO}/commits/{sha}/check-runs?per_page=100",
                "--jq",
                '.check_runs[] | [.name, .status, (.conclusion // "-")] | @tsv',
            ],
            capture_output=True,
            text=True,
            check=False,
        )
    except OSError as exc:  # gh missing: an error (exit 2), never "a check failed"
        raise RuntimeError(f"cannot run gh: {exc}") from exc
    if out.returncode != 0:
        raise RuntimeError(out.stderr.strip() or "gh api failed")
    runs: dict[str, tuple[str, str]] = {}
    for line in out.stdout.splitlines():
        parts = line.split("\t")
        if len(parts) == 3:
            runs[parts[0]] = (parts[1], parts[2])
    return runs


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("sha")
    ap.add_argument("--interval", type=int, default=180, help="seconds between polls")
    ap.add_argument("--budget", type=int, default=560, help="seconds before giving up (exit 3)")
    args = ap.parse_args()

    required = required_contexts()
    start = time.monotonic()
    while True:
        try:
            runs = check_runs(args.sha)
        except RuntimeError as exc:
            print(f"error: {exc}")
            return 2
        pending = sorted(
            name for name in required if name not in runs or runs[name][0] != "completed"
        )
        if not pending:
            break
        if time.monotonic() - start + args.interval > args.budget:
            print(f"{args.sha[:7]}: still pending after {int(time.monotonic() - start)} s:")
            for name in pending:
                print(f"  {name}: {runs.get(name, ('not started', '-'))[0]}")
            return 3
        time.sleep(args.interval)

    # The suite must read SUCCESS on the exact head (pr-shepherd's merge rule);
    # a skipped or neutral suite holds the merge like a failure.
    failed_req = sorted(
        n for n in required if runs[n][1] not in ({"success"} if n == SUITE else OK)
    )
    failed_other = sorted(
        n
        for n, (status, concl) in runs.items()
        if n not in required and status == "completed" and concl not in OK
    )
    print(f"{args.sha[:7]}: {len(required)} required checks done, {len(runs)} runs in all")
    for name in failed_req:
        print(f"  REQUIRED {name}: {runs[name][1]}")
    for name in failed_other:
        print(f"  not required {name}: {runs[name][1]}")
    if failed_req:
        return 1
    print("required: all green")
    return 0


if __name__ == "__main__":
    sys.exit(main())
