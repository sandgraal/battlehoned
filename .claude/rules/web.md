---
paths:
  - "web/**"
---

# The web app (`web/`)

- ADR-0050 and ADR-0051 rule here. TypeScript is strict, Next.js uses the App Router, and Node 22 is the target. Dependencies are pinned by `web/package-lock.json`; adding one needs a line in the PR body.
- **Never reimplement a Python parser.** The site reads only the sync packets, whose types are generated (`web/src/generated/`, from `scripts/gen_sync_schema.py`). Never edit generated files by hand.
- **Opponent names are private to the uploader.** A public page, share card or API response shows the player's own figures and class-level counts only.
- **Every table has row-level security.** No route uses the service key where the player's own session would do. Secrets live in Vercel's environment and `.env` (gitignored), never in the repository.
- **Blizzard's API terms:** cache for 30 days at most, credit Blizzard as the data source, and offer no paid tiers or donation prompts. The site's name and URL contain neither "WoW" nor "Warcraft".
- **Quiet launch:** `noindex` everywhere, and no analytics script beyond one cookieless page counter (ADR-0050 decision 13).
- **Tests:** Vitest for units and Playwright for pages. They use fixtures, never live Supabase or Blizzard (ADR-0012); a live check is a manual script.
- **Load rule:** run the unit tests and the targeted Playwright specs, and leave the full matrix to CI.
