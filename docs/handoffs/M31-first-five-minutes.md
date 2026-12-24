# M31: the first five minutes

Owner decision, 2026-12-23, after reading the README and the wiki and using
the site: "it feels still new and not checked". The owner approved phase 1
of the plan below the same day ("Start phase 1"). This wave is polish and
adds no feature. It is an owner-approved exception to the freeze of
2026-12-22, which allows bug fixes only: it rewords and reorders pages of
frozen areas too (match recaps, the 3D box). ADR-0050 carries the amendment
of 2026-12-23.

## What was found (2026-12-23, the live site signed out and a demo copy)

1. Every page explains before it shows. The readiness page has a paragraph
   on how its percentage is worked out above the gear.
2. Words of the project reach the player: "Weights: affliction", "game
   tables of 1.60.1.70888", `_forever_`, "Provisional", "Desired state",
   "bracket", a raw binding name such as `QUESTIE_TOGGLE_JOURNEY`.
3. The gear comparison looks weakest where it is seen first: the example
   lookup shows 4% with most slots "Not scored" or "Empty", and the demo
   character is scored on 7 of 17 slots.
4. Unfinished pieces are on show: two-letter placeholder icons, an empty 3D
   box in the middle of the gear page, terminal commands on Backups.
5. Every page has the same shape: banner, lock line, paragraph.
6. Nobody clicks through it: the owner found the "Queued" button by pressing
   it once (M30-29).

## Page rules for this wave

These add to `.claude/rules/player-copy.md`, for pages under `web/`.

- **The answer is the first thing on the page.** The page's own data comes
  before any sentence about how it is made. A page head is a title and at
  most one short line.
- **How it works is closed by default.** Method, sources, limits and
  standing caveats go in one `<details className="explain">` per section,
  titled "How this works", closed. A caveat that changes how to read this
  one result stays beside it, in one line.
- **What the page needs is said once, where it is missing.** "This needs the
  app on your computer" appears only when the data is not there, as the
  empty state, with the one button that fixes it. A page that has its data
  does not say how it got it.
- **No project words.** No build number, no flavor folder name, no
  weight-set name without a label a player knows ("Affliction"), no
  "bracket" (say "level 39"), no raw binding or constant name without a
  readable label, no "Provisional" without what it means ("The match is
  still being saved"). Technical detail a player may want once goes inside
  "How this works".
- **Commands are for the terminal corner.** A page for players shows
  buttons. The copyable command for the same thing goes in one closed
  `<details>` titled "In a terminal" at the bottom of its section, once per
  section, with one operating-system switch per page.
- **Nothing unfinished is shown.** No placeholder icon made of two letters:
  a real icon from the set the site has, or text alone. An optional or
  frozen feature with nothing in it is not in the middle of a core page: it
  moves below the page's own data, closed, or to its own page.
- **Numbers read like the game's.** One decimal at most; "1 death", not
  "1 deaths"; local time where the browser knows it.
- **Keep what tests name.** `data-testid`s stay unless the element goes;
  the tests move with the text.

Each ticket gives, in its report, a before and after of the first screen of
its page (what a player reads without scrolling, as text).

## Shared pieces

M31-02 adds the `.explain` style to `web/src/app/globals.css`. The other
tickets use `<details className="explain">` and do not edit `globals.css`;
a page's own stylesheet is that ticket's. Until M31-02 merges the element
shows as a plain closed disclosure, which is acceptable.

Who owns which file while tickets run together: M31-02 owns
`web/src/components/character/Gear.tsx` and the character pages; M31-01
keeps to library code, generators, fixtures and reason strings, and its
reason strings in `Gear.tsx` go through M31-02's branch or after it.

## Order

M31-01 (scoring), M31-02 (character page), M31-03 (keys) and M31-06
(matches) run together. M31-04 (Backups) waits for M30-29, which changes the
same page. M31-05 (readiness and lookup) waits for M31-01. M31-07 is the
owner's click-through with the conductor.
