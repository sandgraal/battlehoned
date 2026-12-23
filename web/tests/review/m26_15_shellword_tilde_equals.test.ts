// Probe from review of m26/15-web-practice; reproduces shellWord leaving a
// leading "~" (bash, zsh) or "=" (zsh) bare, so the copied snap command
// carries a different id from the one the page shows.
//   npx vitest run --config tests/review/vitest.config.ts
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { shellWord, snapCommand } from "@/lib/practice";

/** What `shell` passes as the one argument after `--` for the copied text. */
function argAfterDashes(shell: string, id: string): string {
  const cmd = snapCommand("show", id).replace(/^battlehoned snap show -- /, "");
  return execFileSync(shell, ["-f", "-c", `printf '%s' ${cmd}`], { encoding: "utf8" });
}

const SHELLS = ["/bin/bash", "/bin/zsh"].filter((s) => existsSync(s));

describe("shellWord keeps the id the page shows", () => {
  for (const shell of SHELLS) {
    it(`positive control (${shell}): quoting already covers spaces and quotes`, () => {
      for (const id of ["a b", "it's", "$(id)", "20261214T070233.343067Z-d08d8161"]) {
        expect(argAfterDashes(shell, id)).toBe(id);
      }
    });

    it(`a leading tilde stays the id (${shell})`, () => {
      for (const id of ["~", "~root", "~+"]) {
        expect(argAfterDashes(shell, id)).toBe(id);
      }
    });
  }

  it("a leading equals sign is quoted (zsh expands =cmd to its path)", () => {
    expect(shellWord("=ls")).not.toBe("=ls");
  });
});
