/**
 * Builder helpers and honesty copy for the plain macro builder (M12-01,
 * ADR-0016).
 *
 * The helpers are text snippets a player inserts while writing a macro:
 * conditionals, modifiers, `/castsequence`, `#showtooltip` and target lines
 * (the five the ticket names). Every snippet is ordinary WoW macro text and is
 * validated by the same `@gse/core` macro-line check as everything else.
 *
 * Honesty (ADR-0016, hard invariant): the descriptions below explain that a
 * `[condition]` is chosen by the game at the moment you press the key —
 * press-time text selection — and never claim it reads combat state. The
 * `MACRO_HONESTY_NOTE` is the disclosure the builder shows, kept here so a test
 * can assert it carries no combat-state claim (`findCombatStateClaims`).
 */

/** One insertable snippet with a short, honest description. */
export interface MacroHelper {
  id: string;
  label: string;
  /** The text inserted into the macro body. */
  snippet: string;
  /** What it does, in press-time terms — never combat-state reactivity. */
  description: string;
}

export interface MacroHelperGroup {
  id: string;
  title: string;
  helpers: MacroHelper[];
}

export const MACRO_HELPER_GROUPS: readonly MacroHelperGroup[] = [
  {
    id: "directives",
    title: "Icon",
    helpers: [
      {
        id: "showtooltip",
        label: "#showtooltip",
        snippet: "#showtooltip\n",
        description:
          "Shows the icon and tooltip of the spell the macro would cast, so the button looks right on your bars.",
      },
    ],
  },
  {
    id: "conditionals",
    title: "Conditionals",
    helpers: [
      {
        id: "cond-harm",
        label: "[harm]",
        snippet: "[harm] ",
        description:
          "The game picks this line only when your current target is an enemy the instant you press the key.",
      },
      {
        id: "cond-help",
        label: "[help]",
        snippet: "[help] ",
        description:
          "The game picks this line only when your current target is friendly at the instant you press the key.",
      },
      {
        id: "cond-combat",
        label: "[combat]",
        snippet: "[combat] ",
        description:
          "Chosen when your character is flagged in combat as you press the key — a yes/no flag, not what is happening in the fight.",
      },
    ],
  },
  {
    id: "modifiers",
    title: "Modifiers",
    helpers: [
      {
        id: "mod-shift",
        label: "[mod:shift]",
        snippet: "[mod:shift] ",
        description: "The game picks this line only while you hold Shift as you press the key.",
      },
      {
        id: "mod-ctrl",
        label: "[mod:ctrl]",
        snippet: "[mod:ctrl] ",
        description: "The game picks this line only while you hold Ctrl as you press the key.",
      },
      {
        id: "mod-alt",
        label: "[mod:alt]",
        snippet: "[mod:alt] ",
        description: "The game picks this line only while you hold Alt as you press the key.",
      },
    ],
  },
  {
    id: "targets",
    title: "Targeting",
    helpers: [
      {
        id: "target-mouseover",
        label: "@mouseover",
        snippet: "[@mouseover] ",
        description: "Directs the line at the unit under your cursor when you press the key.",
      },
      {
        id: "target-focus",
        label: "@focus",
        snippet: "[@focus] ",
        description: "Targets the unit you have saved in your focus slot.",
      },
      {
        id: "target-line",
        label: "/target",
        snippet: "/target ",
        description: "Sets your current target by name or unit.",
      },
    ],
  },
  {
    id: "commands",
    title: "Casting",
    helpers: [
      {
        id: "cast",
        label: "/cast",
        snippet: "/cast ",
        description: "Casts a spell by name or id.",
      },
      {
        id: "castsequence",
        label: "/castsequence",
        snippet: "/castsequence reset=combat ",
        description:
          "Steps through a comma-separated list one entry per press, advancing only when the current entry succeeds; a reset returns it to the first entry.",
      },
    ],
  },
];

/**
 * The disclosure the builder shows above the editor. It states plainly what a
 * macro `[condition]` is and is not, so nothing on the page implies combat-
 * state reactivity. Kept here so a test can assert it against the honesty lint.
 */
export const MACRO_HONESTY_NOTE =
  "A macro's [conditions] are read by the game the instant you press the key: they pick which line runs from things like your modifier keys, your current target, or a yes/no combat flag. " +
  "They are text chosen at press time, not decision logic. A plain macro cannot read cooldowns, buffs, health, resources or how many enemies are near you, and none of these helpers change that.";

/** A starter body offered for a brand-new macro, so the editor is never blank. */
export const MACRO_STARTER_BODY = "#showtooltip\n/cast ";
