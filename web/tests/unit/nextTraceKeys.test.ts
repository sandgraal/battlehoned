import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import nextConfig from "../../next.config";

// Every page that imports the best-item readers has a key in
// `outputFileTracingIncludes`, so the generated files ship with it even when
// Next's own trace misses them (M26-31).

const APP = path.join(process.cwd(), "src", "app");

function pages(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? pages(path.join(dir, e.name)) : e.name === "page.tsx" ? [path.join(dir, e.name)] : [],
  );
}

function route(file: string): string {
  const rel = path.relative(APP, path.dirname(file)).split(path.sep).filter((p) => !/^\(.*\)$/.test(p));
  return `/${rel.join("/")}`;
}

describe("the best-item files are traced into every page that reads them", () => {
  const readers = pages(APP).filter((f) => /@\/lib\/(lookupReadiness|twinkbrackets)"/.test(readFileSync(f, "utf8")));

  it("finds the pages that read them (so the scan itself is not empty)", () => {
    expect(readers.map(route).sort()).toEqual(
      expect.arrayContaining(["/c/[id]", "/search", "/search/example", "/characters/listed/[region]/[name]"]),
    );
  });

  it.each(readers.map((f) => [route(f)]))("%s has a key", (key) => {
    const includes = nextConfig.outputFileTracingIncludes ?? {};
    expect(includes[key]).toContain("./src/generated/twink-best/**/*.json");
  });
});
