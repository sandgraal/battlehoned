/**
 * The combat-state honesty check for model output (M5-02).
 *
 * AGENTS.md, hard invariant: no code path, UI string, prompt or generated
 * comment may say or imply a sequence reacts to buffs, cooldowns, resources,
 * health or target count in combat. The system prompt forbids it, but model
 * output is untrusted input, so the routes also scan what comes back and
 * attach every sentence that reads like a combat-state claim to the response
 * as a flag. The UI shows a flag next to the sentence; nothing here rewrites
 * or hides the text.
 *
 * This is a heuristic, not a parser: it looks for the shapes such claims take
 * ("when the buff is up", "if the cooldown is ready", "reacts to your
 * resources") and lets a sentence through when it is a negation — "GSE cannot
 * read cooldowns" is the honest statement we want the model to make.
 */

/** The combat-state nouns GSE cannot read. */
const STATE_NOUN =
  "(?:buffs?|procs?|debuffs?|cooldowns?|cds?|resources?|energy|rage|mana|focus|fury|holy power|runic power|" +
  "combo points?|charges?|stacks?|health|hp|enemy count|enemies|targets? count|number of (?:enemies|targets))";

/**
 * "when/if/once/after the buff is up", "while the cooldown is ready", "until
 * your Holy Power reaches 5". The noun must be followed by a *state*
 * predicate — a bare "is"/"are" is not enough, so "the cooldowns are spent
 * when you decide" (honest) is not a claim.
 */
const STATE_PREDICATE =
  "(?:(?:is|are|becomes?|gets?|goes)\\s+(?:up|down|ready|active|available|low|high|full|empty|" +
  "off cooldown|on cooldown|about to|expiring|running out|at \\d+)|" +
  "hits?|reach(?:es)?|drops? (?:to|below)|expires?|falls? (?:off|below)|comes? off|procs?|runs? out)";
const CONDITIONAL_CLAIM = new RegExp(
  `\\b(?:when|whenever|if|once|after|while|as soon as|until)\\b[^.;:]{0,40}?\\b${STATE_NOUN}\\b[^.;:]{0,20}?\\b${STATE_PREDICATE}\\b`,
  "i",
);

/**
 * "when Avenging Wrath is off cooldown", "if it procs", "once it is ready":
 * a state predicate alone under a conditional keyword, with no standalone
 * state noun needed — the canonical way cooldown reactivity is phrased
 * (2026-09-15 domain review).
 */
const PREDICATE_CLAIM = new RegExp(
  "\\b(?:when|whenever|if|once|after|while|until|as soon as)\\b[^.;:]{0,40}?\\b" +
    "(?:off cooldown|on cooldown|comes? off cooldown|(?:is|are|becomes?) (?:ready|up|available|active|off)|procs?|has (?:a |the )?proc)\\b",
  "i",
);

/**
 * "reacts to your buffs", "checks the cooldown", "detects enemy count",
 * "reacts to low health", "tracks missing buffs": up to two adjectives may
 * sit between the determiner and the noun.
 */
const REACTIVE_CLAIM = new RegExp(
  `\\b(?:reacts?|responds?|respond|adapts?|checks?|detects?|watches?|reads?|tracks?|monitors?|senses?|sees?|knows?)\\b` +
    `(?: to| for| whether| if| when)?(?: your| the| a| an| each| how many)?(?: \\w+){0,2} ${STATE_NOUN}\\b`,
  "i",
);

/** "casts X on proc", "uses Y at low health", "spends Z at 5 holy power". */
const TRIGGER_CLAIM = new RegExp(
  `\\b(?:on|at|during)\\s+(?:a |the |your |low |high |full |max |\\d+ )?${STATE_NOUN}\\b`,
  "i",
);

/** "when there are 3 enemies", "if there is more than one target": the count before the noun. */
const COUNT_CLAIM =
  /\bthere (?:is|are) (?:\d+|more than \d+|more than one|one|two|three|four|five|multiple|several|many|enough|no) (?:enemies|enemy|targets|target|mobs|adds)\b/i;

/**
 * "waits for the proc", "pools resources", "holds Avenging Wrath until your
 * Holy Power…": pooling and waiting on state the sequence cannot see.
 */
const POOL_CLAIM = new RegExp(
  `\\b(?:waits?|waiting|pools?|pooling|banks?|banking|saves? up|saving up)\\b(?: for| until| on)?(?: your| the| a| an)?(?: \\w+){0,2} ${STATE_NOUN}\\b` +
    `|\\bholds?\\b[^.;:]{0,40}?\\buntil\\b[^.;:]{0,30}?\\b${STATE_NOUN}\\b`,
  "i",
);

/** A sentence that denies the ability is honest, not a claim. */
const NEGATION =
  /\b(?:cannot|can't|can not|does not|doesn't|do not|don't|never|no way|isn't able|is not able|unable|not able|not reactive|not react|without reading|regardless of|blind to|ignores?|drops? (?:the|every|all) conditions?)\b/i;

/**
 * Split prose into sentences on `.`, `!`, `?` and paragraph breaks. A single
 * line break is wrapped prose, not a sentence boundary, so a negation on one
 * line still governs the clause on the next.
 */
function sentences(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .flatMap((paragraph) => paragraph.replace(/\s*\n\s*/g, " ").split(/(?<=[.!?])\s+/))
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 0);
}

/**
 * Every sentence of `text` that reads like a claim that the sequence reacts to
 * combat state, in order of appearance. Empty when the text is honest.
 */
export function findCombatStateClaims(text: string): string[] {
  const flagged: string[] = [];
  for (const sentence of sentences(text)) {
    if (NEGATION.test(sentence)) continue;
    if (
      CONDITIONAL_CLAIM.test(sentence) ||
      PREDICATE_CLAIM.test(sentence) ||
      REACTIVE_CLAIM.test(sentence) ||
      TRIGGER_CLAIM.test(sentence) ||
      COUNT_CLAIM.test(sentence) ||
      POOL_CLAIM.test(sentence)
    ) {
      flagged.push(sentence);
    }
  }
  return flagged;
}

/**
 * The one-line disclosure every AI response carries, so the UI can print it
 * beside the model's text without composing its own copy.
 */
export const HONESTY_DISCLOSURE =
  "GSE cannot read combat state: no buffs, cooldowns, resources, health or enemy count. " +
  "A priority is an order the button walks every click; it is statistical weighting compiled out of combat, not a decision.";
