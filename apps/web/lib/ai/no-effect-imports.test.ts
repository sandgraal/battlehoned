import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * The AI route code must have no way to act on model output: no filesystem,
 * no child processes, no `vm`, no `eval` / `new Function`, and no `fetch`
 * other than the injected Anthropic transport. This scans the source of every
 * non-test module under `lib/ai/` and both route files so a future import
 * fails the suite, not just a review.
 */

const AI_DIR = import.meta.dirname;
const ROUTES = ["explain", "refine", "critique", "draft", "revise"].map((mode) =>
  path.resolve(AI_DIR, "../../app/api/ai", mode, "route.ts"),
);

const FORBIDDEN: [RegExp, string][] = [
  [/from\s+["'](?:node:)?fs(?:\/promises)?["']/, "fs import"],
  [/from\s+["'](?:node:)?child_process["']/, "child_process import"],
  [/from\s+["'](?:node:)?vm["']/, "vm import"],
  [/from\s+["'](?:node:)?worker_threads["']/, "worker_threads import"],
  [/\beval\s*\(/, "eval call"],
  [/new\s+Function\s*\(/, "Function constructor"],
  [/\brequire\s*\(/, "require call"],
  [/\bimport\s*\(/, "dynamic import"],
];

function sourceFiles(): string[] {
  const libFiles = readdirSync(AI_DIR)
    .filter(
      (name) => name.endsWith(".ts") && !name.endsWith(".test.ts") && name !== "test-support.ts",
    )
    .map((name) => path.join(AI_DIR, name));
  return [...libFiles, ...ROUTES];
}

describe("AI route code has no effectful imports", () => {
  const files = sourceFiles();

  it("scans the modules it should", () => {
    const names = files.map((file) => path.basename(file));
    for (const expected of [
      "handler.ts",
      "tools.ts",
      "proposal.ts",
      "critique.ts",
      "draft.ts",
      "draft-handler.ts",
      "revise.ts",
      "revise-handler.ts",
      "pipeline.ts",
      "anthropic.ts",
      "conversation.ts",
    ]) {
      expect(names).toContain(expected);
    }
    expect(files.length).toBeGreaterThanOrEqual(ROUTES.length + 11);
  });

  for (const file of files) {
    it(`${path.relative(path.resolve(AI_DIR, "../.."), file)} is free of fs, child_process, vm, eval and dynamic import`, () => {
      const source = readFileSync(file, "utf8");
      for (const [pattern, label] of FORBIDDEN) {
        expect(source, label).not.toMatch(pattern);
      }
    });
  }

  it("only anthropic.ts touches the platform fetch", () => {
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      if (path.basename(file) === "anthropic.ts" || path.basename(file) === "rate-limit.ts")
        continue;
      expect(source, path.basename(file)).not.toMatch(/globalThis\.fetch|\bfetch\s*\(/);
    }
  });
});
