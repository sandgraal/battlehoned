---
paths:
  - "apps/web/**"
---

# Web conventions

- Next.js App Router, React 19, TypeScript strict, Tailwind 4, pnpm. Server components by default; client components only for interaction (the block editor, the wizard, the simulator).
- Read `docs/PRODUCT.md` before building any page. Its quality bar is part of every web ticket's acceptance: empty, loading and error states designed; keyboard navigable; WCAG AA contrast on the dark theme; readable on a phone; every export shows its validation result before the copy button is enabled.
- **No account is required** to build, validate, simulate or export. Cloud sync and sharing (M6) are an optional claim; nothing in M1–M5 may import a Supabase client into a page that works offline.
- All GSE logic goes through `@gse/core`. Pages never re-implement step math, encoding, or validation; if a UI needs a number the package does not expose, add it to the package with a test.
- Dark theme by default. Class colours and quality colours come from the shared token package with accessible-contrast variants; never hard-code a hex.
- Spell and item names, icons and unlock levels come from `@gse/wow-data` at a named `game_version`, never from string constants. Every place that shows game data shows which game version it is for.
- Wowhead tooltips only through the official tooltip script with attribution, linked by spell id. No scraping of Wowhead, gse.tools or wowlazymacros.
- **Honesty copy.** Nowhere may the UI imply GSE reacts to buffs, cooldowns, resources or health in combat. "Priority" is explained as statistical weighting; the click simulator's disclosure says what it does and does not model.
- AI features call a server route; the browser never holds an Anthropic key. AI output is parsed, validated by `@gse/core`, and shown as a proposed revision the user accepts, never applied silently.
- Every export panel shows the string's length against the Discord limits (2000 / 4000) and offers the addon-pack path when it is over.
