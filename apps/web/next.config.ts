import path from "node:path";

import type { NextConfig } from "next";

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
};

export default nextConfig;
