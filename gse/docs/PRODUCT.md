# Product

What GSE-Architect is for, who uses it, and what "good" means to a player.
Every player-facing ticket is measured against the quality bar at the end.
`domain-reviewer` grades against this document.

## The moment

A player has a new alt at level 23, or a main whose macro broke on patch
day. Today they search a forum for someone else's macro, paste it, and
find out in combat that it does nothing (unlearned spell in a
castsequence), or that it never compiled (256 steps). GSE-Architect's job
is to make the first paste work: **pick class, spec and level → a
validated sequence with its step count and the exact lines it will grow
into → copy → `/gse` import → bind → play.** Under a minute, no account.

Every other feature exists because that moment earned a return visit:
the editor when they want to change something, the history when they want
back what worked, the AI when they want to say "burst on shift, and stop
stealing my target".

## Personas

**The leveller.** New alt every season. Wants one button that works at
level 23 and still works at 47 without visiting a forum again. Cares that
nothing stalls. Will never open the block editor.

**The lazy-macro main.** One or two characters at max level, runs Mythic+
and Heroic raid with one-button macros from WoW Lazy Macros. Wants a
sequence that respects their habits: no auto-target in dungeons,
cooldowns on a modifier, AoE version on a second bind. Reads the
validation report; trusts the step count.

**The author.** Writes and shares macros for others. Wants the block
editor to be exact, the compiler simulator to match the game, version
routing, the human-readable export, the addon-pack path, and revision
history with diffs so they can answer "what changed in 1.3".

**The sharer.** Guild officer or Discord regular who posts macros for
others. Wants a stable link, a length that fits Discord, and a page that
explains what the macro assumes.

## Principles

1. **No account to get an answer.** The landing page is the paste box and
   the wizard. Claiming a workspace is optional and later (M6).
2. **Honest about GSE.** Nothing implies the macro reacts to buffs,
   cooldowns, resources or health. "Priority" is explained as weighting
   where it matters; the simulator's disclosure says what it does not
   model. Overclaiming generates support tickets and distrust.
3. **Answer first, evidence one click away.** The export string and its
   validation state are the headline; step math, block lengths, per-line
   unlock levels, the activation guide and the raw model are behind a
   disclosure, never gone.
4. **Every export is validated.** The copy button is disabled while errors
   exist; warnings are shown with their rule id and a fix. A macro that
   leaves this tool imports and compiles.
5. **Grows with you, provably.** A levelling bundle lists which lines are
   dormant now and at which level each wakes up; the level slider shows it.
6. **Respect the player's habits.** Auto-target, cooldown mode
   (automatic / modifier / manual), AoE strategy (second version / inline
   swap / stub macro), pet handling and click rate are choices with
   consequences explained, not defaults imposed.
7. **WoW-native visual language.** Dark theme by default; class and quality
   colours from tokens with accessible variants; spell icons; Wowhead
   tooltips by spell id with attribution.
8. **Built to be shared.** Length shown against Discord's limits; the
   addon-pack path offered when over; stable URLs and OG cards from M6.
9. **History is the product.** A save is a revision; nothing is lost;
   diffs are structural; AI proposals are diffs you accept.
10. **Player's data, player's control.** Local first; nothing leaves the
    browser until they claim; AI routes receive the macro, never their
    character name or realm.

## Quality bar for every player-facing ticket

A web ticket is not done until all of these are true and were checked by
`domain-reviewer`:

- **States.** Empty (no creations yet; wizard with no template for this
  spec yet — copy says drafts are marked verify), loading, and error states
  are designed, not defaulted. An import failure names the prefix or the
  decode stage and offers a one-click report that captures the string
  (with consent).
- **Validation visible.** Errors and warnings with rule ids, block paths,
  and fixes; step count and block lengths per version; export length.
- **Honesty copy.** Each wizard bundle and each simulator view carries the
  GSE-limits disclosure. No "smart rotation" language.
- **Unlock levels.** Every generated line shows the level it becomes
  active; dormant lines are visibly dormant at the chosen level.
- **Accessibility.** Keyboard navigable, visible focus, AA contrast on the
  dark theme, severity never by colour alone, icons with text alternatives.
- **Mobile.** The export string, its validation state, and the activation
  guide are usable on a phone; the block editor may be desktop-first.
- **Offline.** Everything in M1–M5 works with the network off after first
  load; no page imports a Supabase client.
- **Copy accuracy.** Spell names and icons from game data at the
  creation's game version, shown with that version; nothing from string
  constants.
- **Versioned output.** Every export names the game version and the GSE
  version it targets.

## Anti-features

- No claims of in-combat intelligence. No "auto-interrupt". No key
  repeater bundled or recommended by name.
- No protected content: never decode, store or re-emit `!GSE3!+`.
- No scraping of Wowhead, gse.tools or wowlazymacros; no Blizzard image
  assets committed.
- No dark patterns around claiming; no ads inside results.
- No shaming: critiques cite a rule id and a fix.

## Later, on purpose

Public share pages with OG cards; Blizzard character import to pre-fill
level and spec; addon-pack generation; template contributions with review;
Discord bot (paste in Discord, get validation back); per-spec "what people
run" descriptive lane from public forum posts, labelled as such; importing
a plain WoW macro (not a GSE string) and decomposing it into GSE blocks,
the way WLM's GSE Builder does (`docs/COMPETITIVE_LANDSCAPE.md`, M0-05);
guild- or supporter-gated private sharing of a creation, the way gse.tools
locks content to Patreon supporters (`docs/COMPETITIVE_LANDSCAPE.md`,
M0-05) — ours would need its own honesty and consent design, not a copy of
theirs. None of these ship before the wizard's first paste works for a
levelling character.

## The wider workbench (2026-09-16)

The tool is growing from a GSE editor into a personal WoW macro workbench.
The direction (milestones in `docs/ROADMAP.md`, decisions in ADR-0014…0018):
a server-backed AI that actually runs; a **general macro builder** for plain
(non-GSE) macros — add, edit, delete, with conditional/modifier helpers; a
**rotation quality score** so a player can tell if a rotation is good; **full
class/spec coverage** including tanks and healers, and generation for
Collections, Variables and Macros, not just Sequences; a **local companion
app** that pushes macros straight into the WoW folder and pulls existing ones
back; and an **AI coach** that learns across the player's revisions and
in-game feedback to guide improvement.

Two things stay fixed no matter how wide the tool gets (ADR-0013). **Honesty:**
nothing — not the general macro builder's `[conditions]`, not the quality
score, not the coach — may claim or imply a macro reacts to combat state; a
score is labelled an estimate. **Correctness and consent:** every emitted
artifact still decodes and validates via `@gse/core`; the companion touches
only the user's own files, transparently, and never another addon's data
without an explicit action. The wider surface is the most tempting place to
over-claim, which is exactly why these lines hold hardest here.
