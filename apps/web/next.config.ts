import path from "node:path";

import type { NextConfig } from "next";

import { pagesBasePath } from "./lib/pages-base-path";

/**
 * `GITHUB_PAGES=true` switches the app to a static export for the GitHub
 * Pages preview (see `.github/workflows/pages.yml`). It is set by that
 * workflow and nowhere else: `next dev`, the plain `pnpm --filter web build`,
 * the Playwright smoke suite (which runs `next start`) and Vercel all keep the
 * default server build with no `basePath`.
 *
 * Pages serves a project site from a repository subpath, so the export needs
 * `basePath`/`assetPrefix`; it has no Next image optimiser, so images are
 * unoptimised; and it resolves a nested route only as a directory, so
 * `trailingSlash` emits `about/index.html` rather than `about.html`.
 *
 * The base path is the one Pages reports for the site: the workflow passes
 * `actions/configure-pages`' `base_path` output in as `NEXT_BASE_PATH` (`""`
 * is a site served from the root, such as a custom domain). Unset, it falls
 * back to this repository's project-site path, so a hand-run
 * `GITHUB_PAGES=true pnpm --filter web build` produces the same `out/` as the
 * workflow. Either way the value must pass the allow-list in
 * `lib/pages-base-path.ts` or the build fails.
 */
const isGitHubPages = process.env["GITHUB_PAGES"] === "true";
const DEFAULT_PAGES_BASE_PATH = "/GSE-Architect";

function gitHubPagesConfig(): NextConfig {
  const basePath = pagesBasePath(process.env["NEXT_BASE_PATH"], DEFAULT_PAGES_BASE_PATH);
  return {
    output: "export",
    trailingSlash: true,
    images: { unoptimized: true },
    basePath,
    assetPrefix: basePath,
  };
}

/**
 * Workspace packages are consumed as TypeScript source (no build step), so
 * Next has to transpile them. This list holds only what the app actually
 * imports; `@gse/core` joined it when M2 added the local-first store, and
 * `@gse/rotations` when M5-02 exposed `getTemplate` to the AI routes.
 *
 * `outputFileTracingRoot` points at the workspace root so the tracer follows
 * the pnpm symlinks into `packages/` instead of guessing.
 */
const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@gse/core", "@gse/rotations", "@gse/wow-data", "@gse/ui-tokens"],
  outputFileTracingRoot: path.join(import.meta.dirname, "..", ".."),
  ...(isGitHubPages ? gitHubPagesConfig() : {}),
};

export default nextConfig;
