/**
 * The one line a player pastes to set up a computer (M30-03). For each system
 * it installs uv when there is none, installs `battlehoned[tray]`, and runs
 * `battlehoned setup` with the player's setup line (`setupLine`, which holds the
 * login code).
 *
 * The uv installer lines are the official ones from
 * https://docs.astral.sh/uv/getting-started/installation/. Nothing else is
 * fetched or run: the setup line is passed as one single-quoted word, and only
 * a value made of `wls1.` and base64url characters is accepted, so no shell
 * reads anything into it. Both forms are one line, so a terminal runs all of it
 * when it is pasted.
 *
 * PATH: a uv installed by these lines is not on the current window's PATH
 * (the installer changes the profile, which only a new window reads). Both
 * forms put uv's own folder, `~/.local/bin` or `%USERPROFILE%\.local\bin`
 * (where `uv tool install` also puts `battlehoned`), in front for this window.
 */

import type { Shell } from "./shellquote";

const LINE = /^wls1\.[A-Za-z0-9_-]{1,8000}$/;

/** Whether `line` is a setup line these forms may carry (what `setupLine` makes). */
export function isSetupLine(line: string): boolean {
  return LINE.test(line);
}

/** The official uv installer, for macOS and Linux. */
export const UV_POSIX = "curl -LsSf https://astral.sh/uv/install.sh | sh";
/** The official uv installer, for Windows. */
export const UV_WINDOWS = 'powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"';

/**
 * What `uv tool install` is asked for, in one place: the first release that
 * has `battlehoned setup`. An older one fails here, before the login code is used.
 * It is single-quoted for both shells, so `[`, `]` and `>` are never read as a
 * glob or a redirect.
 */
export const BATTLEHONED_REQUIREMENT = "battlehoned[tray]>=0.8.0";

const INSTALL = `uv tool install --python 3.12 --upgrade '${BATTLEHONED_REQUIREMENT}'`;

/** The command for a shell, or null for anything but a setup line. */
export function setupCommand(shell: Shell, line: string): string | null {
  if (!isSetupLine(line)) return null;
  if (shell === "posix") {
    return (
      `command -v uv >/dev/null 2>&1 || ${UV_POSIX}; ` +
      `export PATH="$HOME/.local/bin:$PATH"; ` +
      `${INSTALL} && battlehoned setup '${line}'`
    );
  }
  return (
    `if (-not (Get-Command uv -ErrorAction SilentlyContinue)) { ${UV_WINDOWS} }; ` +
    `$env:Path = "$env:USERPROFILE\\.local\\bin;$env:Path"; ` +
    `${INSTALL}; ` +
    `if ($?) { battlehoned setup '${line}' }`
  );
}
