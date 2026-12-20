---
paths:
  - "packages/rotations/**"
  - "apps/web/**/wizard/**"
  - "apps/web/**/api/ai/**"
---

# AIO wizard and AI assist

- **Deterministic before AI.** The generator (`packages/rotations` templates + `@gse/wow-data` unlock levels + `@gse/core` validator) produces the sequence. Claude explains, adapts to the player's stated habits, critiques and proposes revisions. A revision that fails the validator is shown as failed with the rule ids; it is never auto-applied.
- **Levelling macros use plain `/cast <spellID>` priority lines**, ordered by value, optionally `[known:<id>]`-gated. Never `/castsequence` in a generated levelling sequence (it stalls forever on an unlearned spell). Max-level openers may use `/castsequence reset=combat` only when every spell in the list is known at the target level, generators and spenders are not mixed, and the template says so.
- Interrupts, hard defensives, externals and raid cooldowns are excluded from the rotation body by default; burst cooldowns default to `[mod:*]` gating or a stub macro line, with the reason shown ("so the cooldown is not wasted at the end of a pull").
- `@cursor` and other ground-targeted abilities go in the stub macro or a `macro`-type block, never a structured `spell` block.
- Every generated output is a bundle: the GSE sequence, the optional stub `/macro`, the activation guide (import, keybind per spec, click rate, `ActionButtonUseKeyDown` note) and the validation report with step count and block lengths.
- Template files carry provenance per line: `source: simc-apl <path@commit>` / `source: wowlazymacros <url>` / `source: author` and a `game_version`. Lines without provenance are `verify`.
- AI routes: system prompt states GSE's limits verbatim from `docs/MACRO_CONVENTIONS.md` §0; tool-use exposes `@gse/core` `validate`, `compile`, `simulate` and `@gse/wow-data` lookups so the model checks rather than guesses; prompt caching on the static prefix; rate limited per IP and per user; no character names, realms or emails in prompts or logs.
- Feedback loop: an in-game report ("it stalled after Judgment at level 23") becomes a structured note attached to the revision, the model proposes a new revision with a diff, the user accepts, and the accepted revision is a new immutable row.
