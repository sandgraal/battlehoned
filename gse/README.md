# GSE-Architect

Build World of Warcraft macros that actually work — and keep getting better at them.

GSE-Architect is a personal toolkit for players who run **Gnome Sequencer Enhanced
(GSE 3.x)** one-button rotations. It builds, validates, simulates, stores and exports GSE
Collections, Sequences, Variables and Macros; it generates a levelling-aware All-In-One
rotation from your class, spec and level; and it uses AI to explain, critique and revise
your macros — while staying honest about the one thing GSE can never do.

> **The one fact that shapes everything:** GSE cannot read combat state — no buffs,
> cooldowns, resources, health or enemy count. A GSE "priority" is statistical weighting
> compiled out of combat, not decision logic. This tool never pretends otherwise. We win on
> correctness instead: macros that always import, always compile, never stall, and degrade
> gracefully while you level.

**Preview:** <https://sandgraal.github.io/GSE-Architect/> — this is a static export of the
editor. The AI features and Blizzard character import need a server (moving to Vercel; see
the [roadmap](docs/ROADMAP.md)), so they don't run on the Pages preview.

---

## What you can do today

- **Generate a rotation with the All-In-One wizard.** Pick class, spec and level, toggle a
  few play habits, and get a priority-based one-button sequence — with the unlock level on
  every line, a live "grows with you" timeline, and a step-budget preview so you never ship
  a macro that blows the 255-step ceiling.
- **Edit every block by hand.** A real tree editor for all GSE block types (Loop, If,
  Repeat, Action, Pause, Embed), version tabs and routing, live per-block character counts,
  and a click simulator that shows you what the sequence actually does, step by step.
- **Validate before you copy.** A 45-rule catalogue (`E_…`/`W_…`) checks macro syntax, GSE
  limits and levelling traps. The copy button doesn't light up until the export is clean.
- **Import what you already have.** Paste a `!GSE3!` string — or even a legacy pre-3.2.28
  string — and edit it. Import is decode-only and never touches protected content.
- **Export that imports.** Every `!GSE3!` string is produced from the real wire format
  (CBOR → DEFLATE → Base64) with integer keys intact, so it imports and compiles in game.
- **Keep every version.** Each save is an immutable revision with a structural diff — a
  history you can look back through as you refine a rotation over a whole expansion.
- **Refine with honest AI.** Claude can explain a sequence in plain language, critique it
  against the rule catalogue (never inventing rules), adapt it to how you play, and turn
  "it stalled at level 23" into a proposed next revision you accept or reject. It never
  claims GSE reads combat state, because it cannot.
- **Pre-fill from your character.** Optionally pull class, spec, level and talent loadout
  from your Blizzard profile so the generated rotation reflects *your* character.

Everything runs locally in your browser against IndexedDB — no account required to get an
answer.

## Where it's going

GSE-Architect is growing from a GSE editor into a broader personal WoW macro workbench.
The near-term plan:

- **Turn the AI on.** The AI engine is built and tested; the next step is wiring it into
  the editor and deploying to a server so it runs for real.
- **Editor quick wins.** Spell-name search (no more typing raw spell IDs), one-click
  revision restore, and file / addon-pack downloads straight from the export panel.
- **Full coverage.** Templates for every class and spec — including tanks and healers —
  and generation for Collections, Variables and Macros, not just Sequences.
- **Know if a rotation is good.** A quality score that maps your sequence to a
  SimulationCraft rotation and tells you how close to optimal it runs.
- **A general macro builder.** Plain (non-GSE) WoW macros too: add, edit and delete them,
  with helpers for conditionals, modifiers, `/castsequence` and `#showtooltip`.
- **A local companion app.** Push macros straight into your WoW folder and pull your
  existing ones back — your files only, transparently, never touching other addons' data.
- **An AI coach that learns.** Guidance that improves across your revisions and your
  in-game feedback, proactively suggesting how to make a rotation better.

The full milestone plan is in [`docs/ROADMAP.md`](docs/ROADMAP.md).

## For developers

Architecture, the wire-format spec, the agent workflow, setup and every design decision
live in [`docs/DEVELOPERS.md`](docs/DEVELOPERS.md) → start there.

---

GSE is by TimothyLuke; World of Warcraft is a trademark of Blizzard Entertainment. This
project is not affiliated with either, studies the GSE format for interoperability only,
and never copies its source or produces its protected (`!GSE3!+`) exports.
