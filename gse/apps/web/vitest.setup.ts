/**
 * Vitest setup shared by every suite. It only extends `expect` with the
 * `@testing-library/jest-dom` matchers, which is safe in the default Node
 * environment as well as in the jsdom environment the component tests opt into
 * with a `// @vitest-environment jsdom` docblock.
 */
import "@testing-library/jest-dom/vitest";
