import path from "node:path";

import type { NextConfig } from "next";

/**
 * `GITHUB_PAGES=true` switches the app to a static export published under
 * `https://sandgraal.github.io/GSE-Architect/` (see
 * `.github/workflows/pages.yml`). It is set by that workflow and nowhere
 * else: `next dev`, the plain `pnpm --filter web build`, the Playwright
 * smoke suite (which runs `next start`) and Vercel all keep the default
 * server build with no `basePath`.
 *
 * Pages serves the site from a repository subpath, so the export needs
 * `basePath`/`assetPrefix`; it has no Next image optimiser, so images are
 * unoptimised; and it resolves a nested route only as a directory, so
 * `trailingSlash` emits `about/index.html` rather than `about.html`.
 */
const isGitHubPages = process.env["GITHUB_PAGES"] === "true";
const PAGES_BASE_PATH = "/GSE-Architect";

/**
 * Workspace packages are consumed as TypeScript source (no build step), so
 * Next has to transpile them. This list holds only what the app actually
 * imports; `@gse/core` and `@gse/rotations` join it when M2 adds the editor
 * and M4 the wizard.
 *
 * `outputFileTracingRoot` points at the workspace root so the tracer follows
 * the pnpm symlinks into `packages/` instead of guessing.
 */
const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@gse/wow-data", "@gse/ui-tokens"],
  outputFileTracingRoot: path.join(import.meta.dirname, "..", ".."),
  ...(isGitHubPages
    ? {
        output: "export" as const,
        trailingSlash: true,
        images: { unoptimized: true },
        basePath: PAGES_BASE_PATH,
        assetPrefix: PAGES_BASE_PATH,
      }
    : {}),
};

export default nextConfig;
