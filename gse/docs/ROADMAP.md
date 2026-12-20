# Roadmap

Where GSE-Architect is going, and why. Milestones M0–M7 are largely complete (see
[`docs/BACKLOG.md`](BACKLOG.md)); this document covers the future. Milestone numbers are
planning handles, not commitments to order — anything with no unmet dependency can run in
parallel. The tickets that implement each milestone live in the backlog.

## The shift

GSE-Architect started as a format-exact GSE editor. It is growing into a **personal WoW
macro workbench**: still honest, still correctness-first, but broader — a server-backed AI
that actually runs, a general (non-GSE) macro builder, a way to tell if a rotation is any
good, complete class/spec coverage, and a local companion that pushes macros straight into
the game. The decisions behind this are ADR-0014 through ADR-0018 in
[`docs/DECISIONS.md`](DECISIONS.md).

Two lines do not move, no matter how far the tool grows (ADR-0013): **correctness** (every
export decodes and validates via `@gse/core`; integer keys stay integers; unknown fields
are preserved; revisions are immutable; game data is versioned) and **honesty** (nothing
ever claims a sequence reacts to combat state — not the copy, not the AI, not the coach).

## Milestones

### M8 — Ship the AI cockpit + server deployment
The AI engine (explain, refine, critique, revise, draft, library) is built and tested but
has no UI and can't run on the static export. Wire it into the editor and workspace, and
deploy to Vercel with secrets server-side and a static/local fallback. **This is the
highest-leverage work: a finished engine with no cockpit.** (ADR-0014.)

### M9 — Editor & UX quick wins
The everyday-friction fixes the QA sweep found:
- Spell-name search / autocomplete in the block editor (no more raw spell IDs).
- One-click revision restore (history you can actually go back to).
- File download and addon-pack export from the export panel (the copy already promises it).
- A global nav/shell and back-links.
- Persist preferences: last spec/level, click-rate, and a saved character roster.
- Retire the stale landing-page copy.
- Broaden the Playwright suite to the wizard, editor, import/export and AI flows.

### M10 — Full coverage
- Rotation templates for **all 40 specs**, including tanks and healers (with honest scope
  notes where a one-button rotation is a poor fit).
- Promote templates from `draft` toward `verified` against real captures.
- Generation for **Collections, Variables and Macros**, not just Sequences — the "all
  combos" build-out.

### M11 — Rotation quality scoring
Map a GSE sequence to a SimulationCraft rotation and score how close to optimal it runs,
surfacing a quality number and targeted lint. Borrows the approach of the MIT-licensed
`gse-makrowerkstatt` (attributed). Where SimC runs — a backend job or the local companion —
is settled in ADR-0017.

### M12 — General macro builder
A first-class builder for plain (non-GSE) WoW macros alongside the GSE tooling: add, edit
and delete character and account macros, with helpers for conditionals, modifiers,
`/castsequence`, `#showtooltip` and target lines — and the same validate-before-you-save
discipline. (ADR-0016.)

### M13 — Local companion app
A small desktop companion (Tauri/Electron) that reads and writes your WoW folder — WTF
SavedVariables and the macro store — and syncs with the web app, so a rotation goes
straight into the game. Built on strict, disclosure-informed trust rules (ADR-0015): your
own files only, transparent operations, no telemetry, no exfiltration of file contents, and
it never modifies another addon's data without an explicit action you take.

### M14 — Deeper AI coach
Make the AI integral rather than one-off: a coach that learns across your revisions and
your in-game feedback and proactively guides you toward a better rotation — still bound by
the no-combat-state invariant. It coaches how you *build* the macro; it never claims the
macro reacts mid-fight. (ADR-0018.)

## Deferred

- **M6 — Cloud sync (Supabase).** Optional and low-priority: a personal app with a local
  companion and file export/import needs cross-device cloud sync far less. Kept in the
  backlog, not scheduled.
- **M3-06 — Real-world macro corpus & benchmark.** In progress; feeds M11's scoring.
