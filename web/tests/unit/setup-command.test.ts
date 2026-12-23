import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { setupLine } from "@/lib/setupline";
import { isSetupLine, setupCommand, UV_POSIX, UV_WINDOWS, BATTLEHONED_REQUIREMENT } from "@/lib/setupcommand";

// The one line a player pastes (M30-03). The POSIX form is run for real in
// bash, zsh and dash against stand-in `uv`, `curl` and `battlehoned` programs, so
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
      expect(text).toContain(`battlehoned setup '${LINE}'`);
      expect(text).toContain(`uv tool install --python 3.12 --upgrade '${BATTLEHONED_REQUIREMENT}'`);
      expect(text).not.toContain("wli_");
    }
  });

  it("makes none from anything but a setup line", () => {
    for (const bad of [
      "",
      "wls1.",
      "wls1.a b",
      "wls1.a'; rm -rf ~; '",
      "wls1.a\nb",
      "wli_x",
      "wls1.a$(id)",
      `${LINE}"`,
    ]) {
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
        "uv tool install --python 3.12 --upgrade 'battlehoned[tray]>=0.8.0' && battlehoned setup 'wls1.EXAMPLE'",
    );
    expect(setupCommand("powershell", "wls1.EXAMPLE")).toBe(
      "if (-not (Get-Command uv -ErrorAction SilentlyContinue)) { " +
        'powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex" }; ' +
        '$env:Path = "$env:USERPROFILE\\.local\\bin;$env:Path"; ' +
        "uv tool install --python 3.12 --upgrade 'battlehoned[tray]>=0.8.0'; " +
        "if ($?) { battlehoned setup 'wls1.EXAMPLE' }",
    );
  });
});

describe("the PowerShell form, by rule (pwsh is not run here)", () => {
  const text = setupCommand("powershell", LINE) ?? "";

  it("holds the setup line only inside single quotes, where PowerShell expands nothing", () => {
    // Everything between single quotes, then what is left outside them.
    const inside = [...text.matchAll(/'([^']*)'/g)].map((m) => m[1]);
    expect(inside).toEqual([BATTLEHONED_REQUIREMENT, LINE]);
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

  it("goes on to battlehoned only when uv's install succeeded, and takes care of the PATH of this window", () => {
    expect(text).toContain("if ($?) { battlehoned setup");
    expect(text.indexOf('$env:Path = "$env:USERPROFILE\\.local\\bin;$env:Path"')).toBeLessThan(
      text.indexOf("uv tool install"),
    );
    expect(text.indexOf("Get-Command uv")).toBeLessThan(text.indexOf("install.ps1"));
  });

  it("uses only the characters PowerShell and its pasting handle plainly", () => {
    expect(text).toMatch(/^[A-Za-z0-9 _.:;$?\\/\-'"(){}[\]|=,>]+$/);
    // `>` (inside the requirement) is a redirect anywhere outside single quotes.
    expect(text.replace(/'[^']*'/g, "''")).not.toContain(">");
  });
});

// ─── the POSIX form, really parsed and run ──────────────────────────────

// Under CI (GitHub sets CI=true) a missing shell fails the run, as in
// shellquote.test.ts: web.yml installs zsh, and ubuntu-latest ships bash, dash
// and pwsh. Locally a missing one is skipped.
const ON_CI = Boolean(process.env.CI);

function which(name: string): string | null {
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    const p = join(dir, name);
    if (dir && existsSync(p)) return p;
  }
  return null;
}

const FOUND = { bash: which("bash"), zsh: which("zsh"), dash: which("dash"), sh: which("sh"), pwsh: which("pwsh") };

describe("the shells the line is run through", () => {
  for (const [name, path] of Object.entries(FOUND)) {
    it.skipIf(!ON_CI)(`${name} is installed under CI`, () => {
      expect(path, `${name} is missing: web.yml must provide it`).not.toBeNull();
    });
  }
});

const SHELLS: [string, string[]][] = [
  ["bash", []],
  ["bash", ["--posix"]],
  ["zsh", ["-f"]],
  ["zsh", ["-f", "-o", "magic_equal_subst", "-o", "extended_glob", "-o", "sh_word_split", "-o", "no_nomatch"]],
  ["zsh", ["-f", "-o", "csh_null_glob"]],
  ["dash", []],
  ["sh", []],
];

const recorder = (out: string, name: string, exit = 0) =>
  `#!/bin/sh\nprintf '%s\\n' "$@" > '${out}/${name}.args'\nexit ${exit}\n`;

/** A fresh home and a folder of stand-ins; `withUv` has `uv` and `battlehoned` already on the PATH. */
function sandbox(withUv: boolean, uvExit = 0) {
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
    put(stubs, "uv", recorder(out, "uv", uvExit));
    put(stubs, "battlehoned", recorder(out, "battlehoned"));
    put(stubs, "curl", `#!/bin/sh\ntouch '${out}/curl-called'\n`);
  } else {
    // No uv: the installer (a script `curl` prints) puts uv in ~/.local/bin,
    // as the real one does, and `uv tool install` then puts battlehoned beside it.
    const uv =
      `#!/bin/sh\nprintf '%s\\n' "$@" > '${out}/uv.args'\n` +
      `printf '#!/bin/sh\\nprintf "%%s\\\\n" "$@" > "${out}/battlehoned.args"\\n' > "$HOME/.local/bin/battlehoned"\n` +
      `chmod +x "$HOME/.local/bin/battlehoned"\n`;
    const installer = `mkdir -p "$HOME/.local/bin"\ncat > "$HOME/.local/bin/uv" <<'UV'\n${uv}UV\nchmod +x "$HOME/.local/bin/uv"\n`;
    put(stubs, "curl", `#!/bin/sh\ntouch '${out}/curl-called'\ncat <<'EOS'\n${installer}EOS\n`);
  }
  const run = (shell: string, flags: string[], command: string) =>
    spawnSync(shell, [...flags, "-c", command], {
      env: { PATH: `${stubs}:/usr/bin:/bin`, HOME: home, OUT: out, NODE_ENV: "test" },
      encoding: "utf-8",
      cwd: dir,
    });
  /** PowerShell needs more of its own environment than a POSIX shell does. */
  const runPwsh = (pwsh: string, command: string) =>
    spawnSync(pwsh, ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", command], {
      env: { ...process.env, PATH: `${stubs}${delimiter}${process.env.PATH ?? ""}`, HOME: home, OUT: out },
      encoding: "utf-8",
      cwd: dir,
    });
  const args = (name: string) =>
    existsSync(join(out, `${name}.args`))
      ? readFileSync(join(out, `${name}.args`), "utf-8")
          .split("\n")
          .slice(0, -1)
      : null;
  return { run, runPwsh, args, called: (name: string) => existsSync(join(out, name)), home };
}

describe("the POSIX form in real shells", () => {
  const command = setupCommand("posix", LINE) ?? "";

  it("has no character a shell reads in its own way (history, glob, home, comment, backtick)", () => {
    expect(command).toMatch(/^[A-Za-z0-9 _.:;$/\-'"()=,[\]|&>]+$/);
    expect(command).not.toMatch(/[!`~*?#<\\{}]/);
  });

  for (const [shell, flags] of SHELLS) {
    const name = `${shell} ${flags.join(" ")}`.trim();
    const it_ = which(shell) !== null ? it : it.skip;

    it_(`${name}: with uv present, passes the right words and never downloads`, () => {
      const box = sandbox(true);
      const result = box.run(shell, flags, command);
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(box.args("uv")).toEqual(["tool", "install", "--python", "3.12", "--upgrade", BATTLEHONED_REQUIREMENT]);
      expect(box.args("battlehoned")).toEqual(["setup", LINE]);
      expect(box.called("curl-called")).toBe(false);
    });

    it_(`${name}: with no uv, installs it and finds battlehoned in this same window`, () => {
      const box = sandbox(false);
      const result = box.run(shell, flags, command);
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(box.called("curl-called")).toBe(true);
      expect(box.args("uv")).toEqual(["tool", "install", "--python", "3.12", "--upgrade", BATTLEHONED_REQUIREMENT]);
      expect(box.args("battlehoned")).toEqual(["setup", LINE]);
    });
  }

  it("does not run `battlehoned setup` when the install failed", () => {
    const box = sandbox(true);
    const failing = command.replace("uv tool install", "false tool install");
    const result = box.run("bash", [], failing);
    expect(result.status).not.toBe(0);
    expect(box.args("battlehoned")).toBeNull();
  });
});

describe("the PowerShell form in a real pwsh", () => {
  const command = setupCommand("powershell", LINE) ?? "";
  const pwsh = FOUND.pwsh;

  // The branch that installs uv runs the Windows installer and cannot run
  // here; what only a Windows PC proves is listed in the PR.
  it.skipIf(pwsh === null)(
    "with uv present, passes the right words, and the redirect-looking requirement is one word",
    () => {
      const box = sandbox(true);
      const result = box.runPwsh(pwsh ?? "", command);
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(box.args("uv")).toEqual(["tool", "install", "--python", "3.12", "--upgrade", BATTLEHONED_REQUIREMENT]);
      expect(box.args("battlehoned")).toEqual(["setup", LINE]);
      expect(box.called("curl-called")).toBe(false);
    },
  );

  it.skipIf(pwsh === null)("does not run `battlehoned setup` when the install failed", () => {
    const box = sandbox(true, 1);
    box.runPwsh(pwsh ?? "", command);
    expect(box.args("uv")).not.toBeNull();
    expect(box.args("battlehoned")).toBeNull();
  });
});
