#!/usr/bin/env python3
"""PostToolUse(Edit|Write): keep source files prettier-clean as they are written.

Runs `pnpm exec prettier --write` on the edited file through the checkout's
own `node_modules` (so the pinned prettier version is used). Never blocks; if
the environment is missing it does nothing and `make lint` reports the drift
later.
"""

from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from _common import checkout_root, read_hook_input

FORMATTED_SUFFIXES = (".ts", ".tsx", ".js", ".mjs", ".cjs", ".json", ".css", ".md", ".yml", ".yaml")


def main() -> None:
    data = read_hook_input() or {}
    if data.get("tool_name") not in {"Edit", "Write", "MultiEdit"}:
        return
    file_path = str(data.get("tool_input", {}).get("file_path", ""))
    if not file_path.endswith(FORMATTED_SUFFIXES):
        return
    path = Path(file_path)
    if not path.is_absolute():
        path = Path(str(data.get("cwd") or ".")) / path
    if not path.exists():
        return
    root = checkout_root(path.parent)
    if (
        root is None
        or not (root / "node_modules" / ".bin" / "prettier").exists()
        or shutil.which("pnpm") is None
    ):
        return
    subprocess.run(
        ["pnpm", "exec", "prettier", "--write", "--log-level", "silent", str(path)],
        cwd=str(root),
        capture_output=True,
        timeout=50,
        check=False,
    )


if __name__ == "__main__":
    main()
