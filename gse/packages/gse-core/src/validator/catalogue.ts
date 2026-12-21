/**
 * The rule catalogue — `docs/MACRO_CONVENTIONS.md` §4, transcribed in table
 * order. The graders parse the doc at test time and require this list to
 * equal it exactly: an id here without a doc row, or a doc row without an id
 * here, fails `make test-core`. Add a rule by adding its doc row first.
 */
import type { RuleDescriptor } from "./index";

const ERRORS = [
  "E_BLOCK_255",
  "E_STEPS_255",
  "E_UNKNOWN_COMMAND",
  "E_UNKNOWN_CONDITIONAL",
  "E_TALENT_COND",
  "E_ITEM_VIA_CAST",
  "E_SPELL_VIA_USE",
  "E_CURSOR_ON_STRUCTURED_BLOCK",
  "E_CASTSEQ_UNKNOWN_SPELL",
  "E_CASTSEQ_GEN_SPENDER",
  "E_CLICK_INTO_MACRO_BLOCKS",
  "E_TYPE_CASE",
  "E_VERSION_ROUTE_MISSING",
  "E_SPECID_INVALID",
  "E_GSEVERSION",
  "E_EMPTY_VERSION",
  "E_RESERVED_NAME",
] as const;

const WARNINGS = [
  "W_KEYPRESS_LEGACY",
  "W_GCD_IN_REPEAT",
  "W_INTERRUPT_IN_BODY",
  "W_COOLDOWN_NO_COMBAT",
  "W_CHANNEL_NO_NOCHANNELING",
  "W_TRINKET_DOUBLE_INJECT",
  "W_RESET_SECONDS",
  "W_NULL_TERMINATOR",
  "W_PRIORITY_TOO_LONG",
  "W_PAUSE_IN_PRIORITY",
  "W_PAUSE_MS",
  "W_CLICK_RATE_LOW",
  "W_TARGETENEMY",
  "W_SPELL_NAME",
  "W_TOGGLE_NO_BANG",
  "W_CHAT_IN_BODY",
  "W_OVER_DISCORD",
  "W_OVER_DISCORD_NITRO",
  "W_NO_DEPENDENCIES",
  "W_CHECKSUM_PRESENT",
  "W_UNKNOWN_BLOCK_TYPE",
  "W_UNKNOWN_SECURE_TYPE",
  "W_UNKNOWN_STEP_FUNCTION",
  "W_RANDOM_REPEAT",
  "W_PAUSE_NOOP",
  "W_VERSION_STEPFUNCTION_IGNORED",
  "W_NO_LEVEL_CONTEXT",
  "W_PROTO_KEY_DROPPED",
] as const;

export type ErrorRuleId = (typeof ERRORS)[number];
export type WarningRuleId = (typeof WARNINGS)[number];
export type RuleId = ErrorRuleId | WarningRuleId;

/** Every §4 id with the severity of the table it sits under. */
export const RULE_CATALOGUE: readonly RuleDescriptor[] = [
  ...ERRORS.map((id): RuleDescriptor => ({ id, severity: "error" })),
  ...WARNINGS.map((id): RuleDescriptor => ({ id, severity: "warning" })),
];

/**
 * The version-level rule ids (§4 finding shape): they carry `versionKey` and
 * no `blockPath`. For these only, the validator drops the compiler's
 * `blockPath: String(versionKey)`.
 */
export const VERSION_LEVEL_RULES: ReadonlySet<string> = new Set([
  "E_STEPS_255",
  "E_EMPTY_VERSION",
  "W_VERSION_STEPFUNCTION_IGNORED",
]);
