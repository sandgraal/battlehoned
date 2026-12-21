/**
 * `import.meta.glob` is a Vite transform that Vitest applies to test files.
 * It is typed here, for tests only, so graders can read the fixture corpus
 * without adding Node's types to a package whose `src/` must stay Node-free.
 */
export {};

declare global {
  interface ImportMeta {
    glob(
      pattern: string | string[],
      options: { query: "?raw"; import: "default"; eager: true },
    ): Record<string, string>;
  }
}
