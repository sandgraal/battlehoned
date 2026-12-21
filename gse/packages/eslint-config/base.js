import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import globals from "globals";
import tseslint from "typescript-eslint";

/**
 * Paths no package should ever lint. `.claude/worktrees/` holds gitignored
 * copies of the whole repository; linting it would grade every other agent's
 * work-in-progress as if it were ours.
 */
export const ignores = [
  "**/node_modules/**",
  "**/dist/**",
  "**/build/**",
  "**/out/**",
  "**/.next/**",
  "**/.turbo/**",
  "**/coverage/**",
  "**/playwright-report/**",
  "**/test-results/**",
  "**/.claude/worktrees/**",
  ".claude/worktrees/**",
];

/**
 * ADR-0011 guardrails against prototype-pollution copy patterns.
 *
 * A decoded GSE model is an ordinary object that may legitimately keep a
 * `constructor` key whose value carries a `prototype` payload (ADR-0011
 * first/third amendments). Copying such a model with a pattern that walks
 * its own keys and writes them back by assignment — `Object.assign` into a
 * fresh `{}`, a `for…in` copy, a deep-merge library, a JSX prop spread, or a
 * hand-written recursive `t[k] = …` merge — routes through `[[Set]]` or an
 * inherited setter and either replaces the copy's prototype or pollutes
 * `Object.prototype`. The single safe copy/merge pair is `@gse/core`'s
 * `cloneModel`/`mergeModel` (M1-01, hardening note 3), which every rule
 * message below names.
 *
 * Object spread (`{ ...model }`), `Object.fromEntries`, `structuredClone`,
 * and `Object.defineProperty` are deliberately allowed: none of them invoke
 * a `__proto__` setter or write onto a shared prototype.
 */
const CLONE = "@gse/core's cloneModel/mergeModel";
const MERGE_MESSAGE = `ADR-0011: a hand-written recursive merge that assigns t[k] by bracket over a model's own keys pollutes Object.prototype through a kept constructor.prototype payload. Use ${CLONE}.`;
const LIB_MESSAGE = `ADR-0011: deep-merge libraries pollute Object.prototype from a model's own __proto__/constructor keys. Use ${CLONE}.`;

export const modelSafetyRules = {
  "no-restricted-syntax": [
    "error",
    {
      // `Object.assign({}, model)`: keys are written with [[Set]], so an own
      // `__proto__` key on the source reassigns the fresh target's prototype.
      selector:
        "CallExpression[callee.object.name='Object'][callee.property.name='assign'][arguments.0.type='ObjectExpression']",
      message: `ADR-0011: Object.assign into a fresh {} copies a model via [[Set]] and can replace the target's prototype through an own __proto__ key. Use ${CLONE}.`,
    },
    {
      // `for (const k in model) out[k] = model[k]`: iterates inherited keys and
      // copies `__proto__` back through the setter.
      selector: "ForInStatement",
      message: `ADR-0011: a for…in copy walks inherited keys and reassigns a fresh object's prototype through an own __proto__ key. Use ${CLONE}.`,
    },
    {
      // JSX prop spread of a whole model object routes every own key, including
      // a kept `constructor`, into the child's props.
      selector: "JSXSpreadAttribute",
      message: `ADR-0011: spreading a whole model object into JSX props forwards its own reserved keys. Spread only the fields you need, or clone with ${CLONE}.`,
    },
    {
      // Hand-written recursive copy/merge that assigns keys by bracket inside a
      // for…of over the source's entries/keys — the ADR-0011 third-amendment
      // pollution vector through a kept constructor.prototype payload.
      selector:
        "ForOfStatement AssignmentExpression[left.type='MemberExpression'][left.computed=true][left.property.type='Identifier']",
      message: MERGE_MESSAGE,
    },
    {
      // Same vector expressed with `Object.keys(...).forEach(k => t[k] = …)`.
      selector:
        "CallExpression[callee.property.name='forEach'] AssignmentExpression[left.type='MemberExpression'][left.computed=true][left.property.type='Identifier']",
      message: MERGE_MESSAGE,
    },
  ],
  "no-restricted-imports": [
    "error",
    {
      paths: [
        { name: "lodash.merge", message: LIB_MESSAGE },
        { name: "deepmerge", message: LIB_MESSAGE },
        { name: "merge-deep", message: LIB_MESSAGE },
      ],
    },
  ],
};

/**
 * The prototype-pollution import bans, reused where a package layers extra
 * `no-restricted-imports` bans on top. Extending this array keeps the ADR-0011
 * library bans in force instead of overriding them (a second
 * `no-restricted-imports` config for the same files replaces, not merges).
 */
export const modelSafetyImportPaths = modelSafetyRules["no-restricted-imports"][1].paths;

/**
 * M2-01: no `@supabase/*` import under `apps/web` until cloud sync (M6). The
 * app must build, validate, simulate and export fully offline
 * (`.claude/rules/web.md`); the local-first store is Dexie/IndexedDB
 * (`docs/IMPLEMENTATION_PLAN.md` §9). Cloud sync arrives as its own M6 feature.
 */
export const SUPABASE_IMPORT_MESSAGE =
  "M2-01: no @supabase/* import under apps/web until cloud sync (M6). " +
  "The app must build, validate, simulate and export fully offline; the " +
  "local-first store is Dexie/IndexedDB (docs/IMPLEMENTATION_PLAN.md §9).";

/**
 * `no-restricted-imports` options for `apps/web`: the ADR-0011 library bans
 * (extended, not replaced) plus the pre-M6 `@supabase/*` ban.
 */
export const webRestrictedImports = {
  paths: modelSafetyImportPaths,
  patterns: [{ group: ["@supabase/*", "@supabase/**"], message: SUPABASE_IMPORT_MESSAGE }],
};

/** Shared flat config for every TypeScript package in the workspace. */
export const baseConfig = [
  { ignores },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: "module",
      globals: { ...globals.node },
    },
    rules: {
      // Stub signatures keep their documented parameter names while the
      // implementation ticket is still open; `_name` opts out.
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { prefer: "type-imports", fixStyle: "inline-type-imports" },
      ],
      eqeqeq: ["error", "always", { null: "ignore" }],
      "no-console": ["warn", { allow: ["warn", "error"] }],
      ...modelSafetyRules,
    },
  },
  prettier,
];

export default baseConfig;
