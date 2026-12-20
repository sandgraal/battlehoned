/// <reference types="next" />
/// <reference types="next/image-types/global" />

// Hand-written on purpose. Next rewrites the generated `apps/web/next-env.d.ts`
// on every run and flips between a `next dev` and a `next build` variant, so
// that file is gitignored and this one is committed. `pnpm typecheck` runs
// before `pnpm build` in CI and needs these two directives to exist.
