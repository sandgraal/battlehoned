// The shared quoting of copied commands (M26-19), with hostile names. Where
// a real shell is on the machine (bash and zsh on macOS, bash and pwsh on
// GitHub's ubuntu-latest), each quoted command is also run through it, with a
// small Node script as the program, and the arguments that script receives
// must be the words the page meant. Hostile characters are written as \u
// escapes so this file holds none of them raw.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { copySafe } from "@/lib/safetext";
import {
  commandForms,
  guessShell,
  parseShell,
  posixWord,
  powershellUnsafe,
  powershellWord,
  quoteCommand,
  REFUSED_CONTROL,
  REFUSED_POWERSHELL,
} from "@/lib/shellquote";

/** Names a report could carry that a shell would act on, all copy-safe. */
const HOSTILE = [
  "it's",
  "''",
  "a'b'c",
  "$(id)",
  "${HOME}",
  "$HOME",
  "$env:USERPROFILE",
  "`whoami`",
  "a`nb",
  "a;b",
  "a & b",
  "a | b",
  "a > b",
  "(a)",
  "{a}",
  "@a",
  "#a",
  "a,b",
  "-y",
  "--yes",
  "--",
  "-foo.bar",
  "-foo:bar",
  "~",
  "~root",
  "=ls",
  "a==ls",
  "a=b:=ls",
  "--x==ls",
  "--x=a:=ls",
  "--x=~",
  "a=~",
  "*",
  "a?b",
  "[ab]",
  "!",
  "1kb",
  "0x10",
  "1e3",
  ".5",
  "My Addon",
  "a\\b",
  "\u201ca\u201d",
  "\u201ea",
  "\u2013y",
  "\u2014y",
  "a\u00a0b",
  "Zo\u00eb",
  "\u041f\u0440\u0438\u0432\u0435\u0442",
  "20261214T070233.343067Z-d08d8161",
];

/** Copy-safe, but PowerShell would not pass them on as shown. */
const POWERSHELL_REFUSED = ["a\u2018b", "a\u2019b", "a\u201ab", "a\u201bb", 'a"b', 'say "hi"', "a b\\", "", "--%"];

/** Refused for both shells by `copySafe`. */
const CONTROL = [
  "a\nb",
  "a\rb",
  "a\tb",
  "a\u0000b",
  "a\u0007b",
  "A\u001b[201~\u0015touch /tmp/pwned",
  "a\u0085b",
  "a\u200bb",
  "a\u200eb",
  "a\u202eb",
  "a\u2066b",
  "a\u2028b",
  "a\u2029b",
  "a\ufeffb",
];

/** A POSIX single-quoted word, read back: `'\''` is one quote. */
function readPosix(word: string): string | null {
  if (!word.startsWith("'")) {
    const bare = /^[\p{L}\p{N}_./:@%+,-]+$/u.test(word) || /^--?[A-Za-z0-9-]+=[A-Za-z0-9_./@%+,-]*$/.test(word);
    return bare ? word : null;
  }
  const m = /^'((?:[^']|'\\'')*)'$/.exec(word);
  return m ? (m[1] ?? "").replace(/'\\''/g, "'") : null;
}

/**
 * A PowerShell single-quoted word, read back by PowerShell's own rule: any
 * of the four single-quote characters ends the string unless doubled. A
 * quoted word must hold no lone one of them.
 */
function readPowerShell(word: string): string | null {
  if (!word.startsWith("'")) return /^[A-Za-z_-][A-Za-z0-9_./:=-]*$/.test(word) ? word : null;
  const m = /^'((?:[^'\u2018-\u201b]|'')*)'$/.exec(word);
  return m ? (m[1] ?? "").replace(/''/g, "'") : null;
}

describe("POSIX words", () => {
  it("leaves plain words bare and quotes the rest", () => {
    expect(posixWord("_forever_")).toBe("_forever_");
    expect(posixWord("--flavor=_x_")).toBe("--flavor=_x_");
    expect(posixWord("1/Zo\u00eb-Rizzen")).toBe("1/Zo\u00eb-Rizzen");
    expect(posixWord("it's")).toBe("'it'\\''s'");
    expect(posixWord("$(id)")).toBe("'$(id)'");
    expect(posixWord("`id`")).toBe("'`id`'");
    expect(posixWord("a;b")).toBe("'a;b'");
    expect(posixWord("~")).toBe("'~'");
    expect(posixWord("=ls")).toBe("'=ls'");
    expect(posixWord("a==ls")).toBe("'a==ls'");
    expect(posixWord("a=b:=ls")).toBe("'a=b:=ls'");
    expect(posixWord("a=b")).toBe("'a=b'");
    expect(posixWord("--x=a:b")).toBe("'--x=a:b'");
    expect(posixWord("--x==ls")).toBe("'--x==ls'");
    expect(posixWord("--character=1/Zo\u00eb")).toBe("'--character=1/Zo\u00eb'");
    expect(posixWord("")).toBe("''");
  });

  it("reads back as the same word, for every hostile name", () => {
    for (const w of [...HOSTILE, ...POWERSHELL_REFUSED]) expect(readPosix(posixWord(w)), JSON.stringify(w)).toBe(w);
  });
});

describe("PowerShell words", () => {
  it("leaves only plain ASCII words bare", () => {
    expect(powershellWord("battlehoned")).toBe("battlehoned");
    expect(powershellWord("--flavor=_forever_")).toBe("--flavor=_forever_");
    expect(powershellWord("--subtree=Interface/AddOns/Questie")).toBe("--subtree=Interface/AddOns/Questie");
    expect(powershellWord("Sandgraal-Rizzen-keybinds.toml")).toBe("Sandgraal-Rizzen-keybinds.toml");
    expect(powershellWord("-y")).toBe("-y");
  });

  it("quotes what PowerShell would read as code, a number, an array or its own token", () => {
    expect(powershellWord("--")).toBe("'--'");
    expect(powershellWord("1/Sandgraal-Rizzen")).toBe("'1/Sandgraal-Rizzen'");
    expect(powershellWord("1kb")).toBe("'1kb'");
    expect(powershellWord("0x10")).toBe("'0x10'");
    expect(powershellWord("a,b")).toBe("'a,b'");
    expect(powershellWord("@a")).toBe("'@a'");
    expect(powershellWord("$env:USERPROFILE")).toBe("'$env:USERPROFILE'");
    expect(powershellWord("`whoami`")).toBe("'`whoami`'");
    expect(powershellWord("a;b")).toBe("'a;b'");
    expect(powershellWord("-foo.bar")).toBe("'-foo.bar'");
    expect(powershellWord("--subtree=WTF/Pawn.lua")).toBe("'--subtree=WTF/Pawn.lua'");
    expect(powershellWord("--flavor=a:b")).toBe("'--flavor=a:b'");
    expect(powershellWord("\u2013y")).toBe("'\u2013y'");
    expect(powershellWord("Zo\u00eb")).toBe("'Zo\u00eb'");
  });

  it("doubles a single quote", () => {
    expect(powershellWord("it's")).toBe("'it''s'");
    expect(powershellWord("''")).toBe("''''''");
  });

  it("reads back as the same word, for every hostile name it accepts", () => {
    for (const w of HOSTILE) {
      expect(powershellUnsafe(w), JSON.stringify(w)).toEqual([]);
      expect(readPowerShell(powershellWord(w)), JSON.stringify(w)).toBe(w);
    }
  });

  it("refuses the typographic single quotes, a double quote, a trailing backslash and an empty word", () => {
    expect(powershellUnsafe("a\u2018b")).toEqual(["U+2018"]);
    expect(powershellUnsafe("a\u2019b")).toEqual(["U+2019"]);
    expect(powershellUnsafe("a\u201ab")).toEqual(["U+201A"]);
    expect(powershellUnsafe("a\u201bb")).toEqual(["U+201B"]);
    expect(powershellUnsafe('a"b')).toEqual(["U+0022"]);
    expect(powershellUnsafe("a b\\")).toEqual(["a trailing backslash"]);
    expect(powershellUnsafe("")).toEqual(["an empty name"]);
    expect(powershellUnsafe("--%")).toEqual(["PowerShell's stop-parsing token --%"]);
    for (const w of ["--%x", "a--%", " --%", "-%", "\u2014%"]) expect(powershellUnsafe(w), w).toEqual([]);
    // A lone typographic quote would end the string: the reader proves the danger.
    expect(readPowerShell(powershellWord("a\u2019b"))).toBeNull();
  });
});

describe("both forms of a command", () => {
  it("keeps -- before a positional, and a leading - after it", () => {
    const f = commandForms(["battlehoned", "snap", "restore", "--", "-y"]);
    expect(f.posix).toEqual({ text: "battlehoned snap restore -- -y", shown: "battlehoned snap restore -- -y" });
    expect(f.powershell).toEqual({ text: "battlehoned snap restore '--' -y", shown: "battlehoned snap restore '--' -y" });
  });

  it("refuses both for a control, format or separator character, and shows it as a code", () => {
    for (const w of CONTROL) {
      expect(copySafe(w), JSON.stringify(w)).toBe(false);
      const f = commandForms(["battlehoned", "addons", "updates", "--", w]);
      expect(f.posix.refused).toBe(REFUSED_CONTROL);
      expect(f.powershell.refused).toBe(REFUSED_CONTROL);
      expect(copySafe(f.posix.shown)).toBe(true);
      expect(copySafe(f.powershell.shown)).toBe(true);
      expect(f.posix.shown).toContain("\u27e8U+");
      expect(f.powershell.shown).toContain("\u27e8U+");
    }
  });

  it("refuses only PowerShell's form for what PowerShell would misread", () => {
    for (const w of POWERSHELL_REFUSED) {
      const f = commandForms(["battlehoned", "snap", "show", "--", w]);
      expect(f.posix.refused, JSON.stringify(w)).toBeUndefined();
      expect(f.powershell.refused, JSON.stringify(w)).toBe(REFUSED_POWERSHELL);
    }
    expect(commandForms(["battlehoned", "--", "a\u2019b"]).powershell.shown).toBe("battlehoned '--' 'a\u27e8U+2019\u27e9b'");
  });

  it("offers both for every hostile name either accepts", () => {
    for (const w of HOSTILE) {
      const f = commandForms(["battlehoned", "--", w]);
      expect(f.posix.refused, JSON.stringify(w)).toBeUndefined();
      expect(f.powershell.refused, JSON.stringify(w)).toBeUndefined();
    }
  });
});

describe("guessing the shell", () => {
  it("reads the platform first, then the user-agent string", () => {
    expect(guessShell({ platform: "Windows" })).toBe("powershell");
    expect(guessShell({ platform: "macOS", userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" })).toBe("posix");
    expect(guessShell({ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" })).toBe("powershell");
    expect(guessShell({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" })).toBe("posix");
    expect(guessShell({})).toBe("posix");
  });

  it("keeps only a known choice", () => {
    expect(parseShell("posix")).toBe("posix");
    expect(parseShell("powershell")).toBe("powershell");
    for (const v of [null, "", "cmd", "PowerShell"]) expect(parseShell(v)).toBeNull();
  });
});

// ─── through real shells ─────────────────────────────────────────────────────
//
// Under CI (GitHub sets CI=true) a missing shell fails the run: web.yml
// installs zsh, and ubuntu-latest ships bash and pwsh. Locally a missing one
// is skipped. Each shell runs in a folder holding files a glob would match,
// with globbing on and off.

const ON_CI = Boolean(process.env.CI);

function which(name: string): string | null {
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    const p = join(dir, name);
    if (dir && existsSync(p)) return p;
  }
  return null;
}

const WORK = mkdtempSync(join(tmpdir(), "m26-19-argv-"));
const ARGV_SCRIPT = join(WORK, "argv.js");
writeFileSync(ARGV_SCRIPT, "process.stdout.write(JSON.stringify(process.argv.slice(2)));\n");
// What `*`, `a?b` and `[ab]` would match if a shell globbed them.
for (const f of ["a", "b", "axb", "ls"]) writeFileSync(join(WORK, f), "");

afterAll(() => {
  rmSync(WORK, { recursive: true, force: true });
});

/** The words after the program, as a POSIX shell hands them to a native program. */
function viaPosix(shell: string, options: string[], words: string[]): string[] {
  const line = quoteCommand("posix", [process.execPath, ARGV_SCRIPT, ...words]);
  return JSON.parse(execFileSync(shell, [...options, "-c", line], { encoding: "utf8", cwd: WORK })) as string[];
}

/** The same through PowerShell; `prefix` is PowerShell code run first. */
function viaPowerShell(pwsh: string, line: string, prefix = ""): string {
  return execFileSync(pwsh, ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", `${prefix}& ${line}`], {
    encoding: "utf8",
    cwd: WORK,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function psLine(words: string[], quote: (w: string) => string = powershellWord): string {
  return [process.execPath, ARGV_SCRIPT, ...words].map(quote).join(" ");
}

/** A quoter that knows only the `''` doubling: what the refusals guard against. */
const naivePowerShell = (w: string) => `'${w.replace(/'/g, "''")}'`;

const LEGACY = "$PSNativeCommandArgumentPassing = 'Legacy'; ";

const SHELL_PATHS = { bash: which("bash"), zsh: which("zsh"), pwsh: which("pwsh") };

describe("the shells the quoting is run through", () => {
  for (const [name, path] of Object.entries(SHELL_PATHS)) {
    it.skipIf(!ON_CI)(`${name} is installed under CI`, () => {
      expect(path, `${name} is missing: web.yml must provide it`).not.toBeNull();
    });
  }
});

const POSIX_RUNS: [string, string[]][] = [
  ["bash", []],
  ["bash", ["-f"]],
  ["zsh", []],
  ["zsh", ["-f"]],
  ["zsh", ["-o", "magicequalsubst"]],
  ["zsh", ["-o", "magicequalsubst", "-o", "extendedglob"]],
];

describe("through a real POSIX shell", () => {
  for (const [name, options] of POSIX_RUNS) {
    const shell = SHELL_PATHS[name as "bash" | "zsh"];
    it.skipIf(shell === null)(`passes every hostile name as one word (${name} ${options.join(" ")})`, () => {
      const words = ["snap", "show", "--", ...HOSTILE, ...POWERSHELL_REFUSED];
      expect(viaPosix(shell ?? "", options, words)).toEqual(words);
    });
  }

  it.skipIf(SHELL_PATHS.zsh === null)("would expand a bare a==ls under magicequalsubst, which is why = is quoted", () => {
    const line = `${posixWord(process.execPath)} ${posixWord(ARGV_SCRIPT)} a==ls`;
    let out: string;
    try {
      out = execFileSync(SHELL_PATHS.zsh ?? "", ["-o", "magicequalsubst", "-c", line], {
        encoding: "utf8",
        cwd: WORK,
        stdio: ["ignore", "pipe", "ignore"],
      });
    } catch {
      out = "error";
    }
    expect(out).not.toBe(JSON.stringify(["a==ls"]));
  });
});

describe.skipIf(SHELL_PATHS.pwsh === null)("through PowerShell", () => {
  const pwsh = SHELL_PATHS.pwsh ?? "";

  for (const [mode, prefix] of [
    ["Standard", ""],
    ["Legacy", LEGACY],
  ] as const) {
    it(`passes every accepted hostile name, and --, as one word (${mode} argument passing)`, { timeout: 30_000 }, () => {
      const words = ["snap", "show", "--", ...HOSTILE];
      expect(JSON.parse(viaPowerShell(pwsh, psLine(words), prefix))).toEqual(words);
    });
  }

  it("would not pass a typographic single quote on as shown, which is why it is refused", { timeout: 30_000 }, () => {
    for (const q of ["\u2018", "\u2019", "\u201a", "\u201b"]) {
      const w = `a${q}b`;
      let out: string;
      try {
        out = viaPowerShell(pwsh, psLine([w, "end"], naivePowerShell));
      } catch {
        out = "error";
      }
      expect(out, JSON.stringify(w)).not.toBe(JSON.stringify([w, "end"]));
    }
  });

  it("would drop a quoted --% and pass the rest unparsed, which is why it is refused", { timeout: 30_000 }, () => {
    const words = ["--%", "My Addon", "end"];
    expect(JSON.parse(viaPowerShell(pwsh, psLine(words, naivePowerShell)))).not.toEqual(words);
  });

  it(
    "would not pass a double quote or an empty word on as shown under Legacy, which is why they are refused",
    { timeout: 30_000 },
    () => {
      // A trailing backslash goes wrong on Windows only, where the program
      // parses the command line itself; on Linux .NET passes it through, so
      // it is not shown here.
      for (const w of ['a"b', 'say "hi"', ""]) {
        expect(powershellUnsafe(w), JSON.stringify(w)).not.toEqual([]);
        let out: string;
        try {
          out = viaPowerShell(pwsh, psLine([w, "end"], naivePowerShell), LEGACY);
        } catch {
          out = "error";
        }
        expect(out, JSON.stringify(w)).not.toBe(JSON.stringify([w, "end"]));
      }
    },
  );
});
