import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { setupLine } from "@/lib/setupline";
import { isSetupLine, setupCommand, UV_POSIX, UV_WINDOWS } from "@/lib/setupcommand";

// The one line a player pastes (M30-03). The POSIX form is run for real in
// bash, zsh and dash against stand-in `uv`, `curl` and `wowlab` programs, so
// what each program receives is what the shell made of the line. PowerShell is
// not available here: its form is checked by rules (below), and what only a
// real Windows PC can prove is said in the PR.

const CODE = `wli_${"0a".repeat(32)}`;
const KEY = `sb_publishable_${"c".repeat(12)}`;
const LINE = setupLine({ url: "https://abcdefgh.supabase.co", key: KEY }, CODE, "https://site.example") ?? "";

const scratch = mkdtempSync(join(tmpdir(), "m30-03-"));
afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});

describe("setupCommand", () => {
  it("is one line holding the setup line once", () => {
    expect(isSetupLine(LINE)).toBe(true);
    for (const shell of ["posix", "powershell"] as const) {
      const text = setupCommand(shell, LINE) ?? "";
      expect(text).not.toMatch(/[\r\n]/);
      expect(text.split(LINE)).toHaveLength(2);
      expect(text).toContain(`wowlab setup '${LINE}'`);
      expect(text).toContain("uv tool install --python 3.12 --upgrade 'wowlab[tray]'");
      expect(text).not.toContain("wli_");
    }
  });

  it("makes none from anything but a setup line", () => {
    for (const bad of ["", "wls1.", "wls1.a b", "wls1.a'; rm -rf ~; '", "wls1.a\nb", "wli_x", "wls1.a$(id)", `${LINE}"`]) {
      expect(isSetupLine(bad)).toBe(false);
      expect(setupCommand("posix", bad)).toBeNull();
      expect(setupCommand("powershell", bad)).toBeNull();
    }
  });

  it("uses the uv installer lines of docs.astral.sh, and no other download", () => {
    expect(UV_POSIX).toBe("curl -LsSf https://astral.sh/uv/install.sh | sh");
    expect(UV_WINDOWS).toBe('powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"');
    for (const shell of ["posix", "powershell"] as const) {
      const urls = (setupCommand(shell, LINE) ?? "").match(/https?:\/\/\S+/g) ?? [];
      expect(urls.map((u) => u.replace(/["';]+$/, ""))).toHaveLength(1);
    }
  });

  it("is exactly these two lines, for a constructed code", () => {
    // The text the page shows (kept in the PR report too).
    expect(setupCommand("posix", "wls1.EXAMPLE")).toBe(
      "command -v uv >/dev/null 2>&1 || curl -LsSf https://astral.sh/uv/install.sh | sh; " +
        'export PATH="$HOME/.local/bin:$PATH"; ' +
        "uv tool install --python 3.12 --upgrade 'wowlab[tray]' && wowlab setup 'wls1.EXAMPLE'",
    );
    expect(setupCommand("powershell", "wls1.EXAMPLE")).toBe(
      "if (-not (Get-Command uv -ErrorAction SilentlyContinue)) { " +
        'powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex" }; ' +
        '$env:Path = "$env:USERPROFILE\\.local\\bin;$env:Path"; ' +
        "uv tool install --python 3.12 --upgrade 'wowlab[tray]'; " +
        "if ($?) { wowlab setup 'wls1.EXAMPLE' }",
    );
  });
});

describe("the PowerShell form, by rule (pwsh is not run here)", () => {
  const text = setupCommand("powershell", LINE) ?? "";

  it("holds the setup line only inside single quotes, where PowerShell expands nothing", () => {
    // Everything between single quotes, then what is left outside them.
    const inside = [...text.matchAll(/'([^']*)'/g)].map((m) => m[1]);
    expect(inside).toEqual(["wowlab[tray]", LINE]);
    const outside = text.replace(/'[^']*'/g, "''");
    expect(outside).not.toContain(LINE);
    expect(text.split("'").length % 2).toBe(1);
  });

  it("has no backtick, no variable or sub-expression but the three fixed ones, no here-string or splat", () => {
    expect(text).not.toMatch(/`|@|<#|#>|--%|\$\(|\$\{/);
    expect([...text.matchAll(/\$[A-Za-z?]\w*(:\w+)?/g)].map((m) => m[0])).toEqual([
      "$env:Path",
      "$env:USERPROFILE",
      "$env:Path",
      "$?",
    ]);
    // The only double-quoted strings are the official installer's and the PATH one.
    expect([...text.matchAll(/"([^"]*)"/g)].map((m) => m[1])).toEqual([
      "irm https://astral.sh/uv/install.ps1 | iex",
      "$env:USERPROFILE\\.local\\bin;$env:Path",
    ]);
  });

  it("goes on to wowlab only when uv's install succeeded, and takes care of the PATH of this window", () => {
    expect(text).toContain("if ($?) { wowlab setup");
    expect(text.indexOf('$env:Path = "$env:USERPROFILE\\.local\\bin;$env:Path"')).toBeLessThan(text.indexOf("uv tool install"));
    expect(text.indexOf("Get-Command uv")).toBeLessThan(text.indexOf("install.ps1"));
  });

  it("uses only the characters PowerShell and its pasting handle plainly", () => {
    expect(text).toMatch(/^[A-Za-z0-9 _.:;$?\\/\-'"(){}[\]|=,]+$/);
  });
});

// ─── the POSIX form, really parsed and run ──────────────────────────────

function have(shell: string): boolean {
  return spawnSync(shell, ["-c", "exit 0"], { stdio: "ignore" }).status === 0;
}

const SHELLS: [string, string[]][] = [
  ["bash", []],
  ["bash", ["--posix"]],
  ["zsh", ["-f"]],
  ["zsh", ["-f", "-o", "magic_equal_subst", "-o", "extended_glob", "-o", "sh_word_split", "-o", "no_nomatch"]],
  ["zsh", ["-f", "-o", "csh_null_glob"]],
  ["dash", []],
  ["sh", []],
];

const recorder = (out: string, name: string) =>
  `#!/bin/sh\nprintf '%s\\n' "$@" > '${out}/${name}.args'\n`;

/** A fresh home and a folder of stand-ins; `withUv` has `uv` and `wowlab` already on the PATH. */
function sandbox(withUv: boolean) {
  const dir = mkdtempSync(join(scratch, "box-"));
  const home = join(dir, "home");
  const stubs = join(dir, "stubs");
  const out = join(dir, "out");
  for (const d of [home, stubs, out]) mkdirSync(d, { recursive: true });
  const put = (folder: string, name: string, body: string) => {
    writeFileSync(join(folder, name), body);
    chmodSync(join(folder, name), 0o755);
  };
  if (withUv) {
    put(stubs, "uv", recorder(out, "uv"));
    put(stubs, "wowlab", recorder(out, "wowlab"));
    put(stubs, "curl", `#!/bin/sh\ntouch '${out}/curl-called'\n`);
  } else {
    // No uv: the installer (a script `curl` prints) puts uv in ~/.local/bin,
    // as the real one does, and `uv tool install` then puts wowlab beside it.
    const uv =
      `#!/bin/sh\nprintf '%s\\n' "$@" > '${out}/uv.args'\n` +
      `printf '#!/bin/sh\\nprintf "%%s\\\\n" "$@" > "${out}/wowlab.args"\\n' > "$HOME/.local/bin/wowlab"\n` +
      `chmod +x "$HOME/.local/bin/wowlab"\n`;
    const installer =
      `mkdir -p "$HOME/.local/bin"\ncat > "$HOME/.local/bin/uv" <<'UV'\n${uv}UV\nchmod +x "$HOME/.local/bin/uv"\n`;
    put(stubs, "curl", `#!/bin/sh\ntouch '${out}/curl-called'\ncat <<'EOS'\n${installer}EOS\n`);
  }
  const run = (shell: string, flags: string[], command: string) =>
    spawnSync(shell, [...flags, "-c", command], {
      env: { PATH: `${stubs}:/usr/bin:/bin`, HOME: home, OUT: out, NODE_ENV: "test" },
      encoding: "utf-8",
      cwd: dir,
    });
  const args = (name: string) =>
    existsSync(join(out, `${name}.args`)) ? readFileSync(join(out, `${name}.args`), "utf-8").split("\n").slice(0, -1) : null;
  return { run, args, called: (name: string) => existsSync(join(out, name)), home };
}

describe("the POSIX form in real shells", () => {
  const command = setupCommand("posix", LINE) ?? "";

  it("has no character a shell reads in its own way (history, glob, home, comment, backtick)", () => {
    expect(command).toMatch(/^[A-Za-z0-9 _.:;$/\-'"()=,[\]|&>]+$/);
    expect(command).not.toMatch(/[!`~*?#<\\{}]/);
  });

  for (const [shell, flags] of SHELLS) {
    const name = `${shell} ${flags.join(" ")}`.trim();
    const it_ = have(shell) ? it : it.skip;

    it_(`${name}: with uv present, passes the right words and never downloads`, () => {
      const box = sandbox(true);
      const result = box.run(shell, flags, command);
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(box.args("uv")).toEqual(["tool", "install", "--python", "3.12", "--upgrade", "wowlab[tray]"]);
      expect(box.args("wowlab")).toEqual(["setup", LINE]);
      expect(box.called("curl-called")).toBe(false);
    });

    it_(`${name}: with no uv, installs it and finds wowlab in this same window`, () => {
      const box = sandbox(false);
      const result = box.run(shell, flags, command);
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(box.called("curl-called")).toBe(true);
      expect(box.args("uv")).toEqual(["tool", "install", "--python", "3.12", "--upgrade", "wowlab[tray]"]);
      expect(box.args("wowlab")).toEqual(["setup", LINE]);
    });
  }

  it("does not run `wowlab setup` when the install failed", () => {
    const box = sandbox(true);
    const failing = command.replace("uv tool install", "false tool install");
    const result = box.run("bash", [], failing);
    expect(result.status).not.toBe(0);
    expect(box.args("wowlab")).toBeNull();
  });
});
