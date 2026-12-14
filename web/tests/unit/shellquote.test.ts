// The shared quoting of copied commands (M26-19), with hostile names. Where
// a real shell is on the machine (bash and zsh on macOS, bash and pwsh on
// GitHub's ubuntu-latest), each quoted command is also run through it, with a
// small Node script as the program, and the arguments that script receives
// must be the words the page meant. Hostile characters are written as \u
// escapes so this file holds none of them raw.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

import { describe, expect, it } from "vitest";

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
  "--%",
  "--",
  "-foo.bar",
  "-foo:bar",
  "~",
  "~root",
  "=ls",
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
const POWERSHELL_REFUSED = ["a\u2018b", "a\u2019b", "a\u201ab", "a\u201bb", 'a"b', 'say "hi"', "a b\\", ""];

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
  if (!word.startsWith("'")) return /^[\p{L}\p{N}_./:@%+,-][\p{L}\p{N}_./:=@%+,-]*$/u.test(word) ? word : null;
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
    expect(posixWord("")).toBe("''");
  });

  it("reads back as the same word, for every hostile name", () => {
    for (const w of [...HOSTILE, ...POWERSHELL_REFUSED]) expect(readPosix(posixWord(w)), JSON.stringify(w)).toBe(w);
  });
});

describe("PowerShell words", () => {
  it("leaves only plain ASCII words bare", () => {
    expect(powershellWord("wowlab")).toBe("wowlab");
    expect(powershellWord("--flavor=_forever_")).toBe("--flavor=_forever_");
    expect(powershellWord("--subtree=Interface/AddOns/Questie")).toBe("--subtree=Interface/AddOns/Questie");
    expect(powershellWord("Sandgraal-Rizzen-keybinds.toml")).toBe("Sandgraal-Rizzen-keybinds.toml");
    expect(powershellWord("-y")).toBe("-y");
  });

  it("quotes what PowerShell would read as code, a number, an array or its own token", () => {
    expect(powershellWord("--")).toBe("'--'");
    expect(powershellWord("--%")).toBe("'--%'");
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
    // A lone typographic quote would end the string: the reader proves the danger.
    expect(readPowerShell(powershellWord("a\u2019b"))).toBeNull();
  });
});

describe("both forms of a command", () => {
  it("keeps -- before a positional, and a leading - after it", () => {
    const f = commandForms(["wowlab", "snap", "restore", "--", "-y"]);
    expect(f.posix).toEqual({ text: "wowlab snap restore -- -y", shown: "wowlab snap restore -- -y" });
    expect(f.powershell).toEqual({ text: "wowlab snap restore '--' -y", shown: "wowlab snap restore '--' -y" });
  });

  it("refuses both for a control, format or separator character, and shows it as a code", () => {
    for (const w of CONTROL) {
      expect(copySafe(w), JSON.stringify(w)).toBe(false);
      const f = commandForms(["wowlab", "addons", "updates", "--", w]);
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
      const f = commandForms(["wowlab", "snap", "show", "--", w]);
      expect(f.posix.refused, JSON.stringify(w)).toBeUndefined();
      expect(f.powershell.refused, JSON.stringify(w)).toBe(REFUSED_POWERSHELL);
    }
    expect(commandForms(["wowlab", "--", "a\u2019b"]).powershell.shown).toBe("wowlab '--' 'a\u27e8U+2019\u27e9b'");
  });

  it("offers both for every hostile name either accepts", () => {
    for (const w of HOSTILE) {
      const f = commandForms(["wowlab", "--", w]);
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

// ─── through real shells, where they are installed ──────────────────────────

function which(name: string): string | null {
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    const p = join(dir, name);
    if (dir && existsSync(p)) return p;
  }
  return null;
}

const ARGV_SCRIPT = (() => {
  const dir = mkdtempSync(join(tmpdir(), "m26-19-argv-"));
  const file = join(dir, "argv.js");
  writeFileSync(file, "process.stdout.write(JSON.stringify(process.argv.slice(2)));\n");
  return file;
})();

/** The words after the program, as each shell hands them to a native program. */
function viaPosix(shell: string, words: string[]): string[] {
  const line = quoteCommand("posix", [process.execPath, ARGV_SCRIPT, ...words]);
  return JSON.parse(execFileSync(shell, ["-f", "-c", line], { encoding: "utf8" })) as string[];
}

function viaPowerShell(pwsh: string, words: string[]): string[] {
  const line = `& ${quoteCommand("powershell", [process.execPath, ARGV_SCRIPT, ...words])}`;
  return JSON.parse(
    execFileSync(pwsh, ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", line], { encoding: "utf8" }),
  ) as string[];
}

const POSIX_SHELLS = ["bash", "zsh"].map(which).filter((s): s is string => s !== null);
const PWSH = which("pwsh");

describe("through a real POSIX shell", () => {
  for (const shell of POSIX_SHELLS) {
    it(`passes every hostile name as one word (${shell})`, () => {
      const words = ["snap", "show", "--", ...HOSTILE, ...POWERSHELL_REFUSED];
      expect(viaPosix(shell, words)).toEqual(words);
    });
  }
});

describe.skipIf(PWSH === null)("through PowerShell", () => {
  it("passes every accepted hostile name, and --, as one word", { timeout: 30_000 }, () => {
    const words = ["snap", "show", "--", ...HOSTILE];
    expect(viaPowerShell(PWSH ?? "", words)).toEqual(words);
  });

  it("would not pass a typographic single quote on as shown, which is why it is refused", { timeout: 30_000 }, () => {
    const naive = (w: string) => `'${w.replace(/'/g, "''")}'`;
    const line = `& ${naive(process.execPath)} ${naive(ARGV_SCRIPT)} ${naive("a\u2019b")}`;
    let out: string;
    try {
      out = execFileSync(PWSH ?? "", ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", line], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      });
    } catch {
      out = "error";
    }
    expect(out).not.toBe(JSON.stringify(["a\u2019b"]));
  });
});
