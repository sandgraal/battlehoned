/**
 * Vite's `?raw` suffix imports a file's text. The validator graders read the
 * rule catalogue from `docs/MACRO_CONVENTIONS.md` this way at test time, so the
 * doc and the graders cannot drift apart.
 */
declare module "*.md?raw" {
  const content: string;
  export default content;
}
