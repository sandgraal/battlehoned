"""Shared helpers for the Claude Code hook scripts in this directory.

Constraints: Python 3.9+ and the standard library only. Hooks run on whatever
`python3` a contributor's machine has, before any project environment exists,
so nothing here may import from the project or from third-party packages.
"""

from __future__ import annotations

import glob
import json
import os
import re
import shlex
import subprocess
import sys
from pathlib import Path
from typing import Any

# Contributor machines without a package manager keep user binaries here.
# Appended, not prepended: the hooks themselves call git/gh/make and must not
# resolve them from a user-writable directory ahead of the system ones.
_HOME_BIN = str(Path.home() / ".local" / "bin")
if _HOME_BIN not in os.environ.get("PATH", "").split(os.pathsep):
    os.environ["PATH"] = os.environ.get("PATH", "") + os.pathsep + _HOME_BIN

# Paths only the conductor (main session) may change. Subagents report the
# need instead. Shell writes to these are blocked for everyone so that edits
# always go through Edit/Write, where the hook can see them. Matched
# case-insensitively: the default macOS filesystem is case-insensitive.
HARNESS_PATHS = (".claude/", "AGENTS.md", "CLAUDE.md", "docs/DECISIONS.md", "docs/BACKLOG.md")
PROTECTED_ALWAYS = ("LICENSE",)
MIGRATIONS_DIR = "supabase/migrations/"
REVIEW_DIR_MARKER = "/tests/review/"

# Directory names where destructive deletes are routine and safe (matched as
# whole path segments of the normalised path), plus temp roots as prefixes.
SCRATCH_SEGMENTS = frozenset(
    {
        "node_modules",
        ".venv",
        "__pycache__",
        ".pytest_cache",
        ".ruff_cache",
        ".mypy_cache",
        ".next",
        ".turbo",
        ".vercel",
        "out",  # Next.js static export (`output: "export"`)
        "dist",
        "build",
        "coverage",
        "htmlcov",
        "scratchpad",
        "playwright-report",
        "test-results",
    }
)
SCRATCH_PREFIXES = ("/tmp/", "/private/tmp/", "/var/folders/", "/private/var/folders/")


def read_hook_input() -> dict[str, Any] | None:
    """Parse the JSON payload Claude Code writes to stdin. None when unusable."""
    raw = sys.stdin.read()
    if not raw.strip():
        return None
    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        return None
    return data if isinstance(data, dict) else None


def deny(event: str, reason: str) -> None:
    """Block the tool call: JSON decision on stdout, human reason on stderr, exit 2."""
    payload = {
        "hookSpecificOutput": {
            "hookEventName": event,
            "permissionDecision": "deny",
            "permissionDecisionReason": reason,
        }
    }
    print(json.dumps(payload))
    print(f"Blocked by {Path(sys.argv[0]).name}: {reason}", file=sys.stderr)
    sys.exit(2)


# ─── paths ───────────────────────────────────────────────────────────────────

_VAR = re.compile(r"\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?")


def expand_vars(token: str, cwd: str) -> tuple[str, bool]:
    """Expand the shell variables a path can plausibly use.

    Returns (expanded, fully_resolved). Unknown variables are left in place
    and reported as unresolved so the caller can refuse to guess.
    """
    known = {
        "CLAUDE_PROJECT_DIR": os.environ.get("CLAUDE_PROJECT_DIR", ""),
        "PWD": cwd,
        "HOME": str(Path.home()),
        "TMPDIR": os.environ.get("TMPDIR", "/tmp"),
    }
    if re.search(r"\$\{(?![A-Za-z_][A-Za-z0-9_]*\})", token) or token.startswith(("~+", "~-")):
        return token, False  # ${VAR:-…}, ${#VAR}, ~+ and ~- are never resolved here
    unresolved = False

    def sub(m: re.Match[str]) -> str:
        nonlocal unresolved
        val = known.get(m.group(1))
        if not val:
            unresolved = True
            return m.group(0)
        return val

    out = _VAR.sub(sub, token)
    if "$" in out:
        # `$@`, `$*`, `$!`, `$1`…: special parameters can expand to nothing, so a
        # path that still holds a `$` is not the path the shell will use.
        unresolved = True
    if out.startswith("~"):
        out = str(Path.home()) + out[1:]
    return out, not unresolved


def _real_lenient(p: Path) -> Path:
    """realpath() for a path that may not exist yet: resolve the deepest existing ancestor."""
    p = Path(os.path.normpath(str(p)))
    missing: list[str] = []
    cur = p
    while not cur.exists() and cur != cur.parent:
        missing.append(cur.name)
        cur = cur.parent
    real = cur.resolve()
    for name in reversed(missing):
        real = real / name
    return real


def checkout_root(start: Path) -> Path | None:
    """Nearest ancestor holding a `.git` (directory in a checkout, file in a worktree)."""
    for candidate in [start, *start.parents]:
        if (candidate / ".git").exists():
            return candidate
    return None


def project_dir() -> Path | None:
    value = os.environ.get("CLAUDE_PROJECT_DIR", "")
    return Path(value).resolve() if value else None


def relative_to_checkout(file_path: str, cwd: str) -> tuple[Path | None, str]:
    """Return (checkout root, posix path relative to it) for a file that may not exist yet.

    The root is the main checkout (`CLAUDE_PROJECT_DIR`) or, for a path under
    `.claude/worktrees/<name>/`, that worktree — decided from the project
    directory, not from the nearest `.git`, so a stray `git init` inside a
    subdirectory cannot re-root a protected path. Symlinks are resolved on
    the deepest existing ancestor. Outside the project (tests, ad-hoc
    worktrees) the nearest `.git` is used.
    """
    p = Path(file_path)
    if not p.is_absolute():
        p = Path(cwd) / p
    p = _real_lenient(p)
    root: Path | None = None
    pd = project_dir()
    if pd is not None:
        try:
            parts = p.relative_to(pd).parts
        except ValueError:
            parts = ()
        if parts:
            if len(parts) >= 3 and parts[0] == ".claude" and parts[1] == "worktrees":
                root = pd / parts[0] / parts[1] / parts[2]
            else:
                root = pd
    if root is None:
        root = checkout_root(p.parent) or checkout_root(_real_lenient(Path(cwd)))
    if root is None:
        return None, p.as_posix()
    try:
        return root, p.relative_to(root).as_posix()
    except ValueError:
        return None, p.as_posix()  # outside every checkout we know about


def is_on_origin_main(root: Path, rel: str) -> bool:
    """True if `rel` exists on origin/main (i.e. it has been merged)."""
    try:
        result = subprocess.run(
            ["git", "cat-file", "-e", f"origin/main:{rel}"],
            cwd=str(root),
            capture_output=True,
            timeout=10,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        return False
    return result.returncode == 0


def is_scratch_path(target: str, cwd: str) -> bool:
    p = Path(target)
    if not p.is_absolute():
        p = Path(cwd) / p
    norm = os.path.normpath(str(p))
    if norm.startswith(SCRATCH_PREFIXES):
        return True
    return any(seg in SCRATCH_SEGMENTS for seg in Path(norm).parts)


def _under(rel: str, prefix: str) -> bool:
    """Case-insensitive 'rel is prefix or lives under prefix (directory)'."""
    r, pre = rel.lower(), prefix.lower()
    if pre.endswith("/"):
        return r == pre.rstrip("/") or r.startswith(pre)
    return r == pre


def classify_edit(
    rel: str, root: Path | None, agent_type: str | None, exists: bool = False
) -> str | None:
    """Reason an Edit/Write must be denied, or None when it is allowed."""
    if any(_under(rel, p) for p in PROTECTED_ALWAYS):
        return f"{rel} is fixed (Apache-2.0). Changing the license is an owner decision."
    if _under(rel, MIGRATIONS_DIR) and root is not None and is_on_origin_main(root, rel):
        return (
            f"{rel} is already merged. Never edit a merged migration; "
            "create a new migration file (supabase migration new)."
        )
    if agent_type:
        if agent_type == "code-reviewer":
            if root is None or REVIEW_DIR_MARKER not in "/" + rel:
                return (
                    "code-reviewer writes only new probe files under tests/review/ inside "
                    "the checkout. Report other changes as findings for the implementer."
                )
            if exists:
                return "code-reviewer adds new probe files; it never edits an existing one."
            return None
        for prefix in HARNESS_PATHS:
            if _under(rel, prefix):
                return (
                    f"{prefix} is conductor-only. Subagents never edit the harness, "
                    "ADRs, or the backlog; describe the needed change in your final report."
                )
    return None


def shell_write_denial(rel: str, root: Path | None) -> str | None:
    """Reason a shell-level write of `rel` must be denied."""
    if any(_under(rel, p) for p in PROTECTED_ALWAYS):
        return f"{rel} is fixed and may not be rewritten from the shell."
    for prefix in HARNESS_PATHS:
        if _under(rel, prefix):
            return (
                f"shell write into {prefix} is blocked; use the Edit/Write tools so the "
                "path guard can see the change (harness edits are conductor-only)."
            )
    if _under(rel, MIGRATIONS_DIR) and root is not None and is_on_origin_main(root, rel):
        return f"{rel} is a merged migration; write a new migration file instead."
    return None


def shell_delete_denial(rel: str, root: Path | None, agent_type: str | None) -> str | None:
    """Reason a shell-level delete/move of `rel` must be denied.

    Deleting has no Edit/Write equivalent, so the conductor (main session,
    no `agent_type`) may remove or rename harness files from the shell.
    Subagents may not, and LICENSE / merged migrations stay fixed for all.
    """
    if any(_under(rel, p) for p in PROTECTED_ALWAYS):
        return f"{rel} is fixed and may not be removed."
    if _under(rel, MIGRATIONS_DIR) and root is not None and is_on_origin_main(root, rel):
        return f"{rel} is a merged migration; it is never removed or renamed."
    if agent_type:
        for prefix in HARNESS_PATHS:
            if _under(rel, prefix):
                return (
                    f"removing or moving {prefix} is conductor-only; subagents describe the "
                    "needed harness change in their final report."
                )
    return None


# ─── shell parsing ───────────────────────────────────────────────────────────
#
# The guard must see what bash runs. Where this parser cannot model a construct
# exactly it refuses the command (ShellParseError) instead of guessing: a
# refusal costs the agent a rewrite, a wrong guess is a bypass.

_OPERATORS = {";", ";;", "&&", "||", "|", "|&", "&", "(", ")", "\n"}
_WRAPPERS = {
    "sudo",
    "xargs",
    "exec",
    "time",
    "nice",
    "env",
    "command",
    "do",
    "then",
    "else",
    "timeout",
    "nohup",
    "caffeinate",
    "builtin",
}
_PUNCTUATION = "();<>|&\n"
_PUNCT_SET = frozenset(_PUNCTUATION)
_WORD_BREAK = frozenset(" \t\n;&|()<>")
# Punctuation inside quotes, after a backslash, or inside ${…} and ((…)) is data.
# The scanner swaps it for a private-use stand-in so `shlex` can never split a
# command on it, and `parse_command` swaps it back inside each token.
_STAND_IN = {ch: chr(0xE000 + k) for k, ch in enumerate(_PUNCTUATION)}
_STAND_IN_BACK = str.maketrans({v: k for k, v in _STAND_IN.items()})
# Placeholder names carry a private-use character, so no typed command can spell
# one; input that contains private-use characters is refused outright.
_MARK = ""
_SUBST_REF = re.compile("\\$__GSE" + _MARK + r"SUBST_(\d+)__")
_BODY_MARKER = re.compile("\\$__GSE" + _MARK + r"BODY_(\d+)__")
_PRIVATE_USE = re.compile("[-]")
_CASE = re.compile(r"case\s+\S+\s+in(?:\s|$)")
_MULTI_OPS = (
    "&>>",
    "&>|",
    "<<<",
    ";;",
    "&&",
    "||",
    "|&",
    ">>",
    ">|",
    "<>",
    "<<",
    "&>",
    ">&",
    "<&",
)
# Redirects that write, normalised to the two spellings callers inspect.
_WRITE_OPS = {
    ">": ">",
    ">>": ">>",
    ">|": ">",
    "<>": ">",
    "&>": ">",
    "&>>": ">>",
    "&>|": ">",
    ">&": ">",
}
MAX_COMMAND_CHARS = 262_144


class ShellParseError(ValueError):
    """A command the guards refuse to interpret; the message says why and how to fix it."""


def _unterminated(terminator: str) -> str:
    return (
        f"heredoc `{terminator}` is never terminated, so bash would swallow the rest of the "
        "command as its body; add the exact terminator line or split the command."
    )


def _not_inspected(what: str, instead: str) -> ShellParseError:
    return ShellParseError(f"{what} is not inspected by the shell guard; {instead}.")


def _unescape_backticks(raw: str) -> str:
    """Inside backticks bash turns `\\$`, `` \\` `` and `\\\\` into the plain character."""
    out: list[str] = []
    i = 0
    while i < len(raw):
        if raw[i] == "\\" and i + 1 < len(raw) and raw[i + 1] in "$`\\":
            out.append(raw[i + 1])
            i += 2
        else:
            out.append(raw[i])
            i += 1
    return "".join(out)


class _Scanner:
    """Quote-aware pre-pass over a shell command, ahead of `shlex`.

    - Comments: an unquoted, unescaped `#` at the start of a word, outside
      `${…}` and `((…))`, begins one; nothing else does.
    - Backslash-newline is removed (outside single quotes), as bash does.
    - Heredoc bodies are skipped. Terminators must match exactly (`<<-` strips
      leading tabs). A delimiter the scanner cannot read is refused. Each
      heredoc leaves a `$__GSE_BODY_<h>__` marker token in its command, and
      `$(…)`/backticks in an unquoted-delimiter body are collected under it.
    - `$(…)`, `$((…))` and backticks become unresolvable `$__GSE_SUBST_<n>__`
      placeholders; their raw text (backticks unescaped) is kept for recursive
      inspection, and a path built from one cannot be resolved.
    - Refused: `$'…'`, `$[…]`, quotes inside `${…}` or `((…))`, `case` inside
      `$(…)`, zsh glob qualifiers that run code, unclosed constructs.
    """

    def __init__(self, text: str) -> None:
        self.text = text
        self.substitutions: list[str] = []
        self.heredoc_substitutions: list[list[int]] = []

    def placeholder(self, raw: str) -> str:
        self.substitutions.append(raw)
        return f"$__GSE{_MARK}SUBST_{len(self.substitutions) - 1}__"

    def scan(self, i: int, nested: bool) -> tuple[str, int]:
        """Rewrite from `i`. With `nested`, stop at the `)` that closes a substitution."""
        s, n = self.text, len(self.text)
        out: list[str] = []
        quote = ""
        brace = 0
        parens = 0
        word_start = True
        pending: list[tuple[str, bool, bool, int]] = []  # terminator, dash, expands, heredoc id
        while i < n:
            c = s[i]
            if quote == "'":
                out.append(c if c == "'" else _STAND_IN.get(c, c))
                if c == "'":
                    quote = ""
                i += 1
                continue
            if c == "\\" and i + 1 < n:
                nxt = s[i + 1]
                if nxt == "\n":  # line continuation
                    i += 2
                    continue
                word_start = False
                if quote == '"' and nxt not in '$`"\\':
                    out.append("\\")  # a literal backslash inside double quotes
                    i += 1
                    continue
                out.append(_STAND_IN[nxt] if nxt in _STAND_IN else s[i : i + 2])
                i += 2
                continue
            if c == "$":
                if s.startswith("$$", i):
                    out.append("$$")  # the shell's PID; never the start of ${ or $(
                    i += 2
                    word_start = False
                    continue
                if s.startswith('$"', i) and not quote:
                    # Locale string: bash runs it as the plain double-quoted text.
                    i += 1
                    continue
                if s.startswith("$'", i) and not quote:
                    end = self.ansi_c_end(i + 2)
                    if "\\" in s[i + 2 : end]:
                        # The shell decodes \NNN, \xHH, \uHHHH…; the guard would see the escapes.
                        raise _not_inspected("$'…' with backslash escapes", "use a literal word")
                    body = s[i + 2 : end]
                    out.append("'" + "".join(_STAND_IN.get(ch, ch) for ch in body) + "'")
                    i = end + 1
                    word_start = False
                    continue
                if s.startswith("$[", i):
                    raise _not_inspected("$[…] arithmetic", "use $((…))")
                if s.startswith("$((", i):
                    end = self.arith_end(i + 3)
                    out.append(self.placeholder("((" + s[i + 3 : end] + "))"))
                    i = end + 2
                    word_start = False
                    continue
                if s.startswith("$(", i):
                    end = _Scanner(s).scan(i + 2, nested=True)[1]
                    out.append(self.placeholder(s[i + 2 : end]))
                    i = end + 1
                    word_start = False
                    continue
                if s.startswith("${", i):
                    brace += 1
                    out.append("${")
                    i += 2
                    word_start = False
                    continue
            if c == "`":
                end = self.backtick_end(i + 1)
                out.append(self.placeholder(_unescape_backticks(s[i + 1 : end])))
                i = end + 1
                word_start = False
                continue
            if brace:
                if c in "'\"":
                    raise _not_inspected("a quote inside ${…}", "simplify the expansion")
                if c == "(" and out and out[-1] == "${":
                    raise _not_inspected("a zsh ${(flags)…} expansion", "simplify the expansion")
                if c == "}":
                    brace -= 1
                out.append(_STAND_IN.get(c, c))
                i += 1
                continue
            if quote == '"':
                out.append(c if c == '"' else _STAND_IN.get(c, c))
                if c == '"':
                    quote = ""
                i += 1
                continue
            # Unquoted from here on.
            if c in "'\"":
                quote = c
                out.append(c)
                word_start = False
                i += 1
                continue
            if c == "#" and word_start:
                while i < n and s[i] != "\n":
                    i += 1
                continue
            if s.startswith((">>!", ">!"), i):
                op = ">>" if s.startswith(">>!", i) else ">"
                out.append(op)  # zsh clobber redirects write like > and >>
                i += len(op) + 1
                word_start = True
                continue
            if s.startswith("<<<", i):
                out.append("<<<")
                i += 3
                word_start = True
                continue
            if s.startswith("<<", i):
                terminator, dash, expands, end = self.heredoc_operator(i)
                heredoc_id = len(self.heredoc_substitutions)
                self.heredoc_substitutions.append([])
                pending.append((terminator, dash, expands, heredoc_id))
                out.append(f"{s[i:end]} $__GSE{_MARK}BODY_{heredoc_id}__ ")
                i = end
                word_start = True
                continue
            if c == "\n" and pending:
                out.append(c)
                i = self.skip_bodies(i + 1, pending)
                pending = []
                word_start = True
                continue
            if word_start and s.startswith("((", i):
                end = self.arith_end(i + 2)
                out.append("(( " + self.arith_text(i + 2, end) + " ))")
                i = end + 2
                word_start = False
                continue
            if nested and word_start and _CASE.match(s, i):
                raise _not_inspected("`case` inside $(…)", "run it outside the substitution")
            # `word(` is a glob qualifier or extended glob (zsh can run code from one);
            # `x=(…)`, `<(…)`, `>(…)` and a function definition `f()` are fine.
            glob_paren = bool(out) and out[-1][-1:] not in ("=", "<", ">", "$")
            if c == "(" and not word_start and not s.startswith("()", i) and glob_paren:
                raise _not_inspected("a glob qualifier or extended glob", "list the paths")
            if nested and c == "(":
                parens += 1
            elif nested and c == ")":
                if parens == 0:
                    return "".join(out), i
                parens -= 1
            out.append(c)
            word_start = c in _WORD_BREAK
            i += 1
        if pending:
            raise ShellParseError(_unterminated(pending[0][0]))
        if brace:
            raise ShellParseError("a ${…} expansion is never closed; rewrite the command plainly.")
        if nested:
            raise ShellParseError(
                "a `$(` command substitution is never closed; balance it or rewrite the "
                "command plainly."
            )
        return "".join(out), i

    def ansi_c_end(self, j: int) -> int:
        """Index of the `'` that closes a `$'…'` string whose body starts at `j`."""
        s, n = self.text, len(self.text)
        while j < n:
            if s[j] == "\\":
                j += 2
            elif s[j] == "'":
                return j
            else:
                j += 1
        raise ShellParseError("a $'…' string is never closed; rewrite it plainly.")

    def backtick_end(self, j: int) -> int:
        s, n = self.text, len(self.text)
        while j < n:
            if s[j] == "\\":
                j += 2
            elif s[j] == "`":
                return j
            else:
                j += 1
        raise ShellParseError(
            "a backtick substitution is never closed; use $(…) or quote the backtick."
        )

    def arith_end(self, j: int) -> int:
        """Index of the `)` that starts the `))` closing an arithmetic context opened before `j`."""
        s, n = self.text, len(self.text)
        depth = 0
        while j < n:
            c = s[j]
            if c in "'\"":
                raise _not_inspected("a quote inside ((…))", "simplify the expression")
            if c == "\\":
                j += 2
                continue
            if s.startswith("$((", j):
                j = self.arith_end(j + 3) + 2
                continue
            if s.startswith("$(", j):
                j = _Scanner(s).scan(j + 2, nested=True)[1] + 1
                continue
            if c == "`":
                j = self.backtick_end(j + 1) + 1
                continue
            if c == "(":
                depth += 1
            elif c == ")":
                if depth == 0:
                    if s.startswith("))", j):
                        return j
                    raise ShellParseError("a ((…)) expression is not closed with `))`.")
                depth -= 1
            j += 1
        raise ShellParseError("a ((…)) expression is never closed; rewrite it plainly.")

    def arith_text(self, j: int, end: int) -> str:
        """The inside of an arithmetic command: substitutions extracted, operators as data."""
        s = self.text
        out: list[str] = []
        while j < end:
            c = s[j]
            if s.startswith("$((", j):
                close = self.arith_end(j + 3)
                out.append(self.placeholder("((" + s[j + 3 : close] + "))"))
                j = close + 2
            elif s.startswith("$(", j):
                close = _Scanner(s).scan(j + 2, nested=True)[1]
                out.append(self.placeholder(s[j + 2 : close]))
                j = close + 1
            elif c == "`":
                close = self.backtick_end(j + 1)
                out.append(self.placeholder(_unescape_backticks(s[j + 1 : close])))
                j = close + 1
            else:
                out.append(_STAND_IN.get(c, c))
                j += 1
        return "".join(out)

    def heredoc_operator(self, i: int) -> tuple[str, bool, bool, int]:
        """Parse `<<[-] WORD` at `i`: (terminator, dash, body expands, end index)."""
        s, n = self.text, len(self.text)
        j = i + 2
        dash = j < n and s[j] == "-"
        if dash:
            j += 1
        while j < n and s[j] in " \t":
            j += 1
        word: list[str] = []
        quote = ""
        quoted = False
        while j < n:
            c = s[j]
            if quote:
                if c == quote:
                    quote = ""
                else:
                    word.append(c)
            elif c in "'\"":
                quote, quoted = c, True
            elif c == "\\" and j + 1 < n:
                quoted = True
                j += 1
                word.append(s[j])
            elif c in _WORD_BREAK:
                break
            elif c in "$`":
                raise _not_inspected("a heredoc delimiter with `$` or a backtick", "use EOF")
            else:
                word.append(c)
            j += 1
        if quote or not word:
            raise ShellParseError(
                "a heredoc operator has no readable delimiter; use a literal word such as EOF."
            )
        return "".join(word), dash, not quoted, j

    def skip_bodies(self, i: int, pending: list[tuple[str, bool, bool, int]]) -> int:
        """Skip the bodies of `pending` heredocs from `i`; return the index after the last."""
        s, n = self.text, len(self.text)
        for terminator, dash, expands, heredoc_id in pending:
            start = i
            while True:
                if i >= n:
                    raise ShellParseError(_unterminated(terminator))
                nl = s.find("\n", i)
                line_end = n if nl == -1 else nl
                line = s[i:line_end]
                if (line.lstrip("\t") if dash else line) == terminator:
                    if expands:
                        self.body_substitutions(s[start:i], heredoc_id)
                    i = line_end + 1
                    break
                i = line_end + 1
        return min(i, n)

    def body_substitutions(self, body: str, heredoc_id: int) -> None:
        """Collect substitutions from an unquoted-delimiter heredoc body; bash runs them."""
        i, n = 0, len(body)
        while i < n:
            c = body[i]
            if c == "\\":
                i += 2
                continue
            if body.startswith("$((", i):
                end = _Scanner(body).arith_end(i + 3)
                raw = "((" + body[i + 3 : end] + "))"
                i = end + 2
            elif body.startswith("$(", i):
                end = _Scanner(body).scan(i + 2, nested=True)[1]
                raw = body[i + 2 : end]
                i = end + 1
            elif c == "`":
                end = _Scanner(body).backtick_end(i + 1)
                raw = _unescape_backticks(body[i + 1 : end])
                i = end + 1
            else:
                i += 1
                continue
            self.placeholder(raw)
            self.heredoc_substitutions[heredoc_id].append(len(self.substitutions) - 1)


class ParsedCommand:
    """A shell command split into simple commands.

    `segments[k]` is the token list of one simple command and
    `segment_substitutions[k]` the indices into `substitutions` (raw command
    text) that run as part of it: its `$(…)`/backticks and the substitutions in
    its unquoted heredoc bodies. `has_subshell` is True when a bare `(` appears.
    """

    __slots__ = ("has_subshell", "segment_substitutions", "segments", "substitutions")

    def __init__(
        self,
        segments: list[list[str]],
        segment_substitutions: list[list[int]],
        substitutions: list[str],
        has_subshell: bool,
    ) -> None:
        self.segments = segments
        self.segment_substitutions = segment_substitutions
        self.substitutions = substitutions
        self.has_subshell = has_subshell


def _split_operators(run: str) -> list[str]:
    """Split a fused punctuation token (`);`, `)&&`, `&&\\n`) into operators."""
    ops: list[str] = []
    i = 0
    while i < len(run):
        for cand in _MULTI_OPS:
            if run.startswith(cand, i):
                ops.append(cand)
                i += len(cand)
                break
        else:
            ops.append(run[i])
            i += 1
    return ops


def parse_command(command: str) -> ParsedCommand:
    """Split a shell command into simple commands, their substitutions and heredoc bodies.

    Quoted or escaped punctuation never separates commands; an unquoted
    newline does, exactly like `;`. Write redirects (`>`, `>>`, `>|`, `<>`,
    `&>`, `>&`) come back as `>` or `>>` tokens followed by their target.
    Raises ShellParseError for anything it cannot follow; guards treat that as
    a reason to deny, never to skip.
    """
    if len(command) > MAX_COMMAND_CHARS:
        raise ShellParseError(
            f"command is over {MAX_COMMAND_CHARS} characters, too large to inspect; "
            "write the content to a file with the Write tool."
        )
    if _PRIVATE_USE.search(command):
        raise ShellParseError(
            "command contains private-use characters reserved by the shell guard; rewrite it."
        )
    scanner = _Scanner(command)
    text = scanner.scan(0, nested=False)[0]
    lexer = shlex.shlex(text, posix=True, punctuation_chars=_PUNCTUATION)
    lexer.whitespace = " \t\r"  # newline is a separator token, not whitespace
    lexer.whitespace_split = True
    lexer.commenters = ""  # the scanner removed real comments; any other `#` is data
    try:
        tokens = list(lexer)
    except ValueError as exc:
        raise ShellParseError(
            "command could not be tokenised (unbalanced quote?); rewrite it plainly."
        ) from exc
    segments: list[list[str]] = [[]]
    refs: list[list[int]] = [[]]
    has_subshell = False
    for raw_tok in tokens:
        if raw_tok and set(raw_tok) <= _PUNCT_SET:
            for op in _split_operators(raw_tok):
                if op in _OPERATORS:
                    has_subshell = has_subshell or op == "("
                    if segments[-1] or refs[-1]:
                        segments.append([])
                        refs.append([])
                else:
                    segments[-1].append(_WRITE_OPS.get(op, op))
            continue
        marker = _BODY_MARKER.fullmatch(raw_tok)
        if marker:
            refs[-1].extend(scanner.heredoc_substitutions[int(marker.group(1))])
            continue
        tok = raw_tok.translate(_STAND_IN_BACK)
        refs[-1].extend(int(m) for m in _SUBST_REF.findall(tok))
        segments[-1].append(tok)
    kept = [(seg, ref) for seg, ref in zip(segments, refs) if seg or ref]
    return ParsedCommand(
        [seg for seg, _ in kept], [ref for _, ref in kept], scanner.substitutions, has_subshell
    )


def split_segments(command: str) -> list[list[str]] | None:
    """`parse_command` segments, or None when the command cannot be followed."""
    try:
        return parse_command(command).segments
    except ShellParseError:
        return None


def command_position(seg: list[str], name: str) -> int | None:
    """Index of `name` when it is the command of this segment (allowing wrappers)."""
    for i, raw in enumerate(seg):
        tok = strip_expansions(raw)  # `$@git` runs git when `$@` is empty
        if not tok:
            continue  # a word that may expand to nothing is not the command
        base = tok.rsplit("/", 1)[-1]
        if base == name:
            return i
        if base in _WRAPPERS or tok.startswith("-") or "=" in tok or tok.isdigit():
            continue
        return None
    return None


_GIT_OPTS_WITH_VALUE = {"-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path"}


def git_subcommand(args: list[str]) -> tuple[str | None, list[str], list[str]]:
    """Split git args into (subcommand, global options, subcommand args).

    Skips values of `-C <dir>` and `-c <k=v>` so `git -c x=y commit` is still a
    commit and `git -C . push` is still a push.
    """
    i = 0
    globals_: list[str] = []
    while i < len(args):
        a = args[i]
        if a in _GIT_OPTS_WITH_VALUE:
            globals_.extend(args[i : i + 2])
            i += 2
            continue
        if a.startswith("-"):
            globals_.append(a)
            i += 1
            continue
        return a, globals_, args[i + 1 :]
    return None, globals_, []


def short_flag_present(args: list[str], letter: str) -> bool:
    """True if a short flag cluster (`-nm`, `-fu`) contains `letter`, even behind an expansion."""
    stripped = [strip_expansions(a) for a in args]
    return any(a.startswith("-") and not a.startswith("--") and letter in a[1:] for a in stripped)


def long_flag_present(args: list[str], flag: str, min_prefix: int = 8) -> bool:
    """True if `flag` or an unambiguous git-style prefix of it (>= min_prefix chars) is present."""
    return any(len(a) >= min_prefix and flag.startswith(a) for a in map(strip_expansions, args))


def inner_commands(seg: list[str]) -> list[str]:
    """Command strings passed to `bash -c`, `sh -c`, `eval`, … for recursive inspection."""
    for shell in ("bash", "sh", "zsh", "dash"):
        i = command_position(seg, shell)
        if i is None:
            continue
        rest = seg[i + 1 :]
        for j, raw in enumerate(rest):
            tok = strip_expansions(raw)
            if tok.startswith("-") and "c" in tok and j + 1 < len(rest):
                return [rest[j + 1]]
    i = command_position(seg, "eval")
    if i is not None:
        return [" ".join(seg[i + 1 :])]
    return []


_ANY_EXPANSION = re.compile(r"\$(?:\{[^}]*\}|[A-Za-z_][A-Za-z0-9_]*|[@*!#?$0-9-])")


def has_expansion(token: str) -> bool:
    """True when a token holds a parameter expansion or a substitution placeholder."""
    return _ANY_EXPANSION.search(token) is not None


def strip_expansions(token: str) -> str:
    """The token with every parameter expansion removed, as if each expanded to nothing."""
    return _ANY_EXPANSION.sub("", token)


def has_substitution(text: str) -> bool:
    """True when `text` holds a `$(…)`/backtick placeholder produced by `parse_command`."""
    return _SUBST_REF.search(text) is not None


_BRACE_GROUP = re.compile(r"\{([^{}]*)\}")
_MAX_EXPANSIONS = 64


def _expand_braces(word: str) -> list[str] | None:
    """Bash brace expansion of comma lists; None for `{a..b}` ranges or too many results."""
    results = [word]
    while True:
        expanded: list[str] = []
        changed = False
        for w in results:
            groups = [
                m for m in _BRACE_GROUP.finditer(w) if "," in m.group(1) or ".." in m.group(1)
            ]
            if not groups:
                expanded.append(w)
                continue
            group = groups[0]
            if ".." in group.group(1):
                return None
            changed = True
            head, tail = w[: group.start()], w[group.end() :]
            expanded.extend(head + alt + tail for alt in group.group(1).split(","))
        if len(expanded) > _MAX_EXPANSIONS:
            return None
        if not changed:
            return expanded
        results = expanded


def target_candidates(target: str, cwd: str) -> list[str] | None:
    """Every path a shell word may name: its brace alternatives and their existing glob matches.

    None when the word cannot be expanded safely (a `{a..b}` range or too many alternatives).
    """
    words = _expand_braces(target)
    if words is None:
        return None
    candidates: list[str] = []
    for word in words:
        candidates.append(word)
        if any(ch in word for ch in "*?["):
            pattern = word if Path(word).is_absolute() else str(Path(cwd) / word)
            candidates.extend(sorted(glob.glob(pattern))[:_MAX_EXPANSIONS])
    return candidates
