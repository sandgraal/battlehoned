"""The command line's own reasons, and the reading of its Click tree.

A leaf of the command tree is read once, here, into what the command
reference (`scripts/gen_command_reference.py`) lists as command-line only and
what the parity table (`scripts/gen_ui_parity.py`) checks. The reasons a leaf
is refused whole (`_EXCLUDED_LEAVES`), the parameters and flags that stay on
the command line, and the plan-run shape of a `--yes` leaf are the command
line's to say, so they live under `wowlab_core.cli`, not in a page server.
Nothing here opens an install or runs a command; it only reads the tree.
"""

from __future__ import annotations

import functools
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from typing import Any

# A `--yes` leaf whose plan run has none of §16.1's three shapes is refused
# until it declares what a plan of it is (none does on 2026-10-19).
_EXCLUDED_YES = "--yes with no plan run the UI can confirm"
_EXCLUDED_UI = "the UI itself"
# Leaves refused whole for a reason of their own, by leaf path. `snap export`
# (M16-04) always writes the file it is named, so the reason of the owner's
# 2026-10-15 ruling on `looks page --out` refuses all of it: its FILE is
# required, so refusing only that parameter would leave a leaf no run reaches.
_EXCLUDED_LEAVES: dict[tuple[str, ...], str] = {
    ("ui",): _EXCLUDED_UI,
    # M26-16 (ADR-0050 amendment of 2026-12-14, ADR-0054): a plan queued on
    # the site is applied on this computer by the companion or `sync apply`,
    # never from a page.
    (
        "sync",
        "apply",
    ): "plans from the site are applied on this computer by the companion or the command line, never from a page",
    # M27-23: whether this computer answers the site's read requests is set
    # in a terminal only, as what wowlab mcp may hand over is.
    ("sync", "requests"): "answering the site's read requests is turned on in a terminal only",
    ("sync", "setup"): "setting up syncing asks for a login code in a terminal only",
    # M26-41 (ADR-0053): the login entry is the player's own, from a terminal.
    # `wowlab companion` itself is the group's callback, not a leaf.
    ("companion", "login", "on"): "start at login is turned on in a terminal only",
    ("companion", "login", "off"): "start at login is turned off in a terminal only",
    ("companion", "login", "show"): "start at login is looked at in a terminal only",
    ("snap", "export"): "it creates a file anywhere outside an install",
    # M19-09: the owner's ruling of 2026-11-19 (§20.8 decision 9) offers
    # `snap rm` on the command line only. It declares `--yes`, so this entry
    # takes it out of the confirm step too.
    ("snap", "rm"): "removing a snapshot is offered on the command line only",
    # M22-11: `blizzard login` asks for the API client's secret, hidden, in
    # a terminal; a run from the page has no terminal, and a form would hand
    # the secret to the page and a child's input.
    ("blizzard", "login"): "the API client's secret is typed in a terminal, not into a page",
    # M22-11 (conductor's decision in review): `blizzard logout` removes the
    # kept API client at once, with no plan and no confirm step.
    ("blizzard", "logout"): "removing the API client is offered on the command line only",
    # M23-06: `art key set` asks for the SteamGridDB key, hidden, in a
    # terminal, as `blizzard login` asks for the secret; `art key remove`
    # forgets it at once, as `blizzard logout` does.
    ("art", "key", "set"): "the SteamGridDB key is typed in a terminal, not into a page",
    ("art", "key", "remove"): "removing the SteamGridDB key is offered on the command line only",
    # M25-24 (ADR-0043 (1)): an addon site's key is typed in a terminal, as
    # the SteamGridDB key is; removing it is the command line's too.
    ("addons", "key", "set"): "an addon site's key is typed in a terminal, not into a page",
    ("addons", "key", "remove"): "removing an addon site's key is offered on the command line only",
    # M25-04 (ADR-0046 (2)): the page sends a picture's bytes to its own
    # route, `POST /api/art/add`, which runs `art add -`; a form never names
    # a file on this machine for the server to read.
    (
        "art",
        "add",
    ): "the page sends the picture itself, from Choose art: Use my image, never a file's path",
    # M25-40 (ADR-0049): what `wowlab mcp` may hand the player's Claude Code
    # is set only in a terminal, never from a page. `wowlab mcp` itself is
    # the group's callback, not a leaf, so no run reaches it.
    ("mcp", "allow"): "what wowlab mcp may hand your Claude Code is set in a terminal only",
    ("mcp", "deny"): "what wowlab mcp may hand your Claude Code is set in a terminal only",
}

_JSON = "--json"
_YES = "--yes"
_DRY_RUN = "--dry-run"
_EXPECT = "--expect"
_DOCTOR = ("doctor",)
# The plan-run shapes (§16.1), as `/api/commands` names them. Which one a
# `--yes` leaf has is read from what it declares (`_confirm_shape`); the set
# of leaves is the tree's, never listed here.
_SHAPE_DRY_RUN = "dry_run"
_SHAPE_DOCTOR = "doctor"
_SHAPE_DECLINED = "declined"

# Flags the server gives a leaf on every run, as it gives `--json`, and never
# the page, by leaf path (M16-42). `sv dump` reads any file it is named, so
# from the UI it reads only one in the install: `--install-only` refuses any
# other before reading a byte of it. A leaf here that does not declare its
# flag as a plain flag is excluded (`_EXCLUDED_FORCED`), never run without it.
_FORCED_FLAGS: Mapping[tuple[str, ...], tuple[str, ...]] = {
    ("sv", "dump"): ("--install-only",),
}
_EXCLUDED_FORCED = "a flag the UI always passes is missing"


@dataclass(frozen=True)
class _Param:
    """One declared parameter of a leaf, as the argv builder reads it."""

    name: str
    kind: str  # "argument", "option" or "flag"
    multiple: bool
    opt: str  # the option text a value is attached to, or the flag's; "" for an argument
    required: bool
    help: str
    supported: bool  # False: a shape this builder does not pass (any value is refused)


@dataclass(frozen=True)
class _Leaf:
    path: tuple[str, ...]
    help: str
    params: Mapping[str, _Param]
    json_opt: str | None
    excluded: str | None
    # The plan-run shape of a `--yes` leaf that goes through the confirm step
    # (`_SHAPE_DRY_RUN`, `_SHAPE_DOCTOR` or `_SHAPE_DECLINED`); None for
    # every other leaf.
    confirm: str | None = None
    # For `_SHAPE_DECLINED`: the fields of the plan's report whose values,
    # joined by `:`, the confirmed run passes back as `--expect`
    # (`cli.EXPECT_FIELDS`).
    pin: tuple[str, ...] | None = None
    # The flags the server adds to every run of this leaf (`_FORCED_FLAGS`).
    forced: tuple[str, ...] = ()


def _opts(param: Any) -> list[str]:
    return [*getattr(param, "opts", ()), *getattr(param, "secondary_opts", ())]


@functools.cache
def _cli_contract() -> tuple[str, Mapping[tuple[str, ...], tuple[str, ...]]]:
    """What the CLI exports for the declined shape (§16.1): the line
    `_confirm` ends a declined run with, and the report fields each command
    that declares `--expect` names its pin in."""
    from wowlab_core import cli

    return cli.CONFIRM_DECLINED, dict(cli.EXPECT_FIELDS)


def _value_option(param: Any, opt: str) -> bool:
    """Whether `param` is an option that takes exactly one value at `opt`."""
    return (
        not getattr(param, "is_flag", False)
        and getattr(param, "param_type_name", "") == "option"
        and opt in getattr(param, "opts", ())
        and getattr(param, "nargs", 1) == 1
        and not getattr(param, "multiple", False)
        and not getattr(param, "count", False)
    )


def _plain_flag(param: Any, opt: str) -> bool:
    """Whether `param` is a flag that giving `opt` alone turns on: no
    `--no-…` twin, no count, no other flag value."""
    return (
        bool(getattr(param, "is_flag", False))
        and opt in getattr(param, "opts", ())
        and not getattr(param, "secondary_opts", ())
        and getattr(param, "flag_value", True) is True
        and not getattr(param, "count", False)
    )


def _confirm_shape(
    path: tuple[str, ...],
    json_opt: str | None,
    yes: Any,
    dry_run: Any | None,
    expect: Any | None,
) -> str | None:
    """The plan-run shape of a `--yes` leaf, read from what it declares
    (§16.1), or None when it has none (it is then excluded): a leaf with no
    `--json` to read a marker from, or whose `--yes` is not a plain flag,
    has none. Else: a plain `--dry-run` flag is the dry-run shape (`--dry-run
    --json`); `doctor` is its own; a leaf with no `--dry-run` that declares
    a one-value `--expect` and whose report field for it the CLI exports
    (`cli.EXPECT_FIELDS`) is the declined shape (`--json` alone, ended by
    `_confirm`'s `cli.CONFIRM_DECLINED`). Nothing else."""
    if json_opt is None or not _plain_flag(yes, _YES):
        return None
    if dry_run is not None:
        return _SHAPE_DRY_RUN if _plain_flag(dry_run, _DRY_RUN) else None
    if path == _DOCTOR:
        return _SHAPE_DOCTOR
    if expect is not None and _value_option(expect, _EXPECT) and path in _cli_contract()[1]:
        return _SHAPE_DECLINED
    return None


def _read_param(param: Any) -> _Param:
    name = str(param.name)
    help_text = str(getattr(param, "help", None) or "")
    required = bool(getattr(param, "required", False))
    nargs = getattr(param, "nargs", 1)
    if getattr(param, "param_type_name", "") == "argument":
        return _Param(name, "argument", nargs == -1, "", required, help_text, nargs in (1, -1))
    opts = [str(o) for o in getattr(param, "opts", ())]
    long = [o for o in opts if o.startswith("--")]
    opt = long[0] if long else (opts[0] if opts else "")
    if getattr(param, "is_flag", False):
        supported = (
            not getattr(param, "secondary_opts", ())
            and getattr(param, "flag_value", True) is True
            and not getattr(param, "count", False)
            and bool(opt)
        )
        return _Param(name, "flag", False, opt, required, help_text, supported)
    supported = nargs == 1 and not getattr(param, "count", False) and bool(long)
    multiple = bool(getattr(param, "multiple", False))
    return _Param(name, "option", multiple, opt, required, help_text, supported)


def _leaves(command: Any, path: tuple[str, ...] = ()) -> Iterable[tuple[tuple[str, ...], Any]]:
    if hasattr(command, "list_commands"):
        from typer._click import Context

        ctx = Context(command)
        for name in command.list_commands(ctx):
            sub = command.get_command(ctx, name)
            if sub is not None:
                yield from _leaves(sub, (*path, str(name)))
    else:
        yield path, command


def _read_tree(root: Any) -> dict[tuple[str, ...], _Leaf]:
    leaves: dict[tuple[str, ...], _Leaf] = {}
    for path, command in _leaves(root):
        params: dict[str, _Param] = {}
        json_opt: str | None = None
        yes: list[Any] = []
        dry_run: list[Any] = []
        expect: list[Any] = []
        for param in getattr(command, "params", ()):
            opts = _opts(param)
            if _YES in opts:
                yes.append(param)
            if _DRY_RUN in opts:
                dry_run.append(param)
            if _EXPECT in opts:
                expect.append(param)
            if _JSON in opts:
                json_opt = _JSON
                continue  # the server adds it itself; it is not a parameter here
            if getattr(param, "hidden", False):
                # An option `--help` does not show (`doctor --offline`, a
                # no-op kept for old scripts, M16-07) is not offered here,
                # and a request that names it is an unknown parameter.
                continue
            params[str(param.name)] = _read_param(param)
        excluded = None
        confirm = None
        pin = None
        forced = _FORCED_FLAGS.get(path, ())
        for flag in forced:
            owners = [p for p in getattr(command, "params", ()) if flag in _opts(p)]
            if len(owners) == 1 and _plain_flag(owners[0], flag):
                params.pop(str(owners[0].name), None)
            else:
                excluded = _EXCLUDED_FORCED
        if yes:
            if len(yes) == 1 and len(dry_run) <= 1 and len(expect) <= 1:
                confirm = _confirm_shape(
                    path,
                    json_opt,
                    yes[0],
                    dry_run[0] if dry_run else None,
                    expect[0] if expect else None,
                )
            if confirm is None:
                excluded = excluded or _EXCLUDED_YES
            else:
                # The server adds these itself, as it adds `--json`: the
                # plan run never carries `--yes`, and only a token adds it,
                # with the `--expect` value read from the plan's own report.
                own = [*yes, *(dry_run if confirm == _SHAPE_DRY_RUN else ())]
                if confirm == _SHAPE_DECLINED:
                    own += expect
                    pin = _cli_contract()[1][path]
                for param in own:
                    params.pop(str(param.name), None)
        if path in _EXCLUDED_LEAVES:
            excluded = _EXCLUDED_LEAVES[path]
        if excluded is not None:
            confirm = None
            pin = None
        # What `--help` prints: Click cuts the help at a form feed, after
        # which the command names its --json model for the command reference.
        help_text = str(getattr(command, "help", None) or "").split("\f", 1)[0].strip()
        leaves[path] = _Leaf(path, help_text, params, json_opt, excluded, confirm, pin, forced)
    return leaves
