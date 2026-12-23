# ruff: noqa: F811
"""The folder prompt of `battlehoned setup` never quotes a setup line or a login
code back (M30-02), in any form the player may paste them."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
from test_cli_setup import LINE, quiet, run  # noqa: F401
from test_cli_sync import CODE, Site, root, runner, site, user_data  # noqa: F401

from battlehoned import cli, install


@pytest.mark.parametrize(
    "form",
    ["line", "quoted", "single", "command", "quoted-command", "spaces", "code"],
)
def test_a_line_or_code_in_any_form_at_the_folder_prompt_is_never_quoted_constructed(
    form: str, root: Path, site: Site, quiet: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv(install.ENV_ROOT)
    monkeypatch.setattr(install, "default_roots", lambda *a, **k: [])
    typed = {
        "line": LINE,
        "quoted": f'"{LINE}"',
        "single": f"'{LINE}'",
        "command": f"battlehoned setup {LINE}",
        "quoted-command": f'"battlehoned setup {LINE}"',
        "spaces": f"   {LINE}   ",
        "code": CODE,
    }[form]
    done = run(LINE, stdin=(typed + "\n") * 3)
    assert done.exit_code != 0
    out = done.output.replace(typed, "")  # the terminal's own echo of what was typed
    flat = "".join(out.split())
    assert LINE not in flat and CODE not in flat and "wls1." not in flat
    assert "setup line from the site, not a folder" in " ".join(out.split())
    assert CODE not in str(done.exception or "") and LINE not in str(done.exception or "")


def test_the_line_given_as_the_root_option_is_never_quoted_constructed(
    site: Site, quiet: Any
) -> None:
    done = runner.invoke(cli.app, ["setup", "--root", LINE])
    assert done.exit_code != 0
    assert LINE not in "".join(done.output.split()).replace(LINE, "", 0)
    assert "".join(done.output.split()).count(LINE) == 0


def test_setup_root_in_a_usual_place_forgets_the_folder_kept_before_constructed(
    root: Path, site: Any, quiet: Any, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import shutil

    from battlehoned import keptroot

    other = tmp_path / "Other Games" / "World of Warcraft"
    shutil.copytree(root, other)
    keptroot.save(other)
    monkeypatch.delenv(install.ENV_ROOT)
    monkeypatch.setattr(install, "default_roots", lambda *a, **k: [root])
    done = run("--root", str(root), LINE, stdin="y\ny\ny\nn\ny\ny\ny\n")
    assert done.exit_code == 0, done.output
    assert "battlehoned forgot the folder it kept before" in " ".join(done.output.split())
    assert keptroot.read() is None
    assert install.discover().root == root  # what every later command and the companion find


def test_step_five_claims_nothing_false_when_the_older_folder_could_not_be_forgotten_constructed(
    root: Path, site: Any, quiet: Any, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import shutil

    from battlehoned import keptroot, sync

    other = tmp_path / "Other Games" / "World of Warcraft"
    shutil.copytree(root, other)
    keptroot.save(other)
    monkeypatch.delenv(install.ENV_ROOT)
    monkeypatch.setattr(install, "default_roots", lambda *a, **k: [root])

    def refuse() -> bool:
        raise sync.SyncError("no permission")

    monkeypatch.setattr(keptroot, "forget", refuse)
    done = run("--root", str(root), LINE, stdin="y\ny\ny\nn\ny\ny\ny\n")
    assert done.exit_code == 0, done.output
    said = " ".join(done.output.split())
    assert f"battlehoned and the companion at login still use {other}" in said
    assert "only in the usual places" not in said and "Set BATTLEHONED_WOW_ROOT" not in said
