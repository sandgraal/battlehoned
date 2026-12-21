# Competitive landscape (M0-05)

Researched 2026-09-13. Every claim below is tagged **observed** (we saw it
rendered ourselves and can point at exactly where — this repo has no
browser tool, so "observed" is reserved for the few things a raw text fetch
resolves unambiguously, such as a page returning only its `<title>` and a
header, or a literal `"Loading…"` placeholder), **reported** (a forum post,
wiki page, or a text-extraction of a rendered page says so, with URL —
used for anything that passed through an AI summarization step and could
therefore be paraphrased rather than verbatim), or **inferred** (deduced
from `docs/GSE_FORMAT.md`'s source-tagged addon citations, or from the
absence of a feature in what we could observe or was reported). No account
was created on either site, no macro was pasted into either tool, and
nothing was downloaded.

Both `tools.wowlazymacros.com/gse-builder` and `gse.tools` are
JavaScript-rendered single-page apps. A plain fetch of `/gse-builder`
returned only the page shell (`<title>` and a header, no app content) and
`gse.tools/faq` returned a literal `"Loading help…"` placeholder on three
separate fetches — both **observed**. For everything else on `gse.tools`,
we relied on a web-fetch tool that renders the page and then summarizes it
through an AI text-extraction step; that step proved unreliable during this
research — one early fetch reported a quoted phrase ("no account required
to view") that does not appear anywhere on the site, confirmed absent by
three follow-up fetches. Every `gse.tools` claim below is therefore tagged
**reported**, never **observed**, and quotation marks are used only for
wording that repeated near-identically across independent fetches; every
other gse.tools claim is paraphrased without quotes. Where the rendered app
itself was unreachable or untrustworthy, the gap is filled from the WLM
forum announcement thread, the public GSE wiki, and the field list in
`docs/GSE_FORMAT.md` that documents what only gse.tools writes (`Notes`,
`Checksum v2`, `PlatformID`). No screenshots were captured or committed;
descriptions below stand in for them.

## Framing

Three things already do part of what GSE-Architect does. The in-game GSE
3.3 editor is the incumbent every player already has: it validates block
length live and explains the Priority step function in its own tooltip
copy, but it has no total step-count readout, no unlock-level awareness,
and no history — a save simply overwrites the version. WoW Lazy Macros'
new GSE Builder (announced 2025-12-08, still shipping features weekly as
of 2026-01-08) adds a visual rotation timeline with Wowhead tooltips on
top of decode/edit/export, aimed at the same "lazy macro main" persona
`docs/PRODUCT.md` names, but a forum reader could not get a straight answer
on whether that timeline accounts for cooldowns — an open honesty question,
not a confirmed one. gse.tools is not an editor at all; it is a sync and
distribution platform (the GSE Companion app uploads a player's sequences
on WoW close and can write community content back into `SavedVariables`),
plus the only place that mints the gse.tools-only `MetaData` fields our
format doc already documents: `Notes`, `PlatformID`, and the `Checksum v2`
signature. None of the three combine format-exact validation, step math,
level-aware generation, immutable revisions, and an AI revise loop — the
gap `docs/IMPLEMENTATION_PLAN.md` §2 already names.

## Feature matrix

Absence cells use two different phrasings on purpose: **"Not applicable"**
means the capability cannot exist for that tool by definition (gse.tools
has no in-browser block editor at all, so a 255-character counter is not a
missing feature, it is a category error to expect one). **"None
reported / none observed"** means we looked at the tagged source and it
never came up — the capability could exist and we simply have no evidence
either way.

| Capability | Paste from forum (no tool) | WLM GSE Builder | gse.tools | In-game GSE 3.3 editor |
|---|---|---|---|---|
| Import formats accepted | Whatever text the poster pasted; no parsing at all | `!GSE3!` strings via decode, plus a separate "Import from Macro Code" that parses plain macro text (**reported**, WLM forum, 2025-12-31) | No player-facing importer described anywhere we could fetch; the Companion app is described as writing community installs directly into `SavedVariables` (**reported**, gse.tools homepage, fetched 2026-09-13) | `!GSE3!` strings "from Discord, a forum post, or Wago" via an Import window (**observed**, GSE wiki *Editing Sequences*); legacy pre-3.2.28 strings not supported by current GSE (**source**, `docs/GSE_FORMAT.md` §1.1) |
| Export format produced | **Not applicable** — the pasted text is the only artifact; there is no tool to export from | One-click export, format unconfirmed from the rendered app; forum copy says only "one-click export" (**reported**, WLM forum, 2025-12-08) | **Not applicable** — publishing happens through Companion sync, not a browser export button; no export UI is described anywhere we could fetch (**inferred**, gse.tools homepage, fetched 2026-09-13) | Right-click → "generate a shareable export string," i.e. `!GSE3!` (**observed**, GSE wiki) |
| Validation of 255-char blocks | **Not applicable** — no tool | **None reported** — the announcement thread never mentions a character counter for GSE Builder specifically (only the separate Macro Builder advertises "255-character validation") (WLM forum, 2025-12-08) | **Not applicable** — gse.tools has no editing surface in anything we could fetch | Live character count per block, highlighted red past 255 (**observed**, GSE wiki) |
| Step-count preview (255-step ceiling) | **Not applicable** — no tool | **None reported** — not mentioned anywhere in the thread | **Not applicable** | **None observed** — the wiki page describes per-block character limits, never a total compiled step count for a version |
| Priority step math shown (`n(n+1)/2`) | **Not applicable** — no tool | A "visual timeline that simulates your rotation" exists (**reported**, WLM forum, 2025-12-28), but no post states it shows the step total or the growth formula | **Not applicable** | The tooltip explains the mechanism in words ("block 1, then blocks 1–2, then 1–3, … favouring earlier blocks") but does not compute or display a step count (**observed**, GSE wiki) |
| Pause math in clicks | **Not applicable** — no tool | **None reported** — not mentioned anywhere in the thread | **Not applicable** | A Clicks/Milliseconds/GCD dropdown exists (**observed**, GSE wiki), but nothing in the wiki page surfaces the `MS`→1000 ms upstream bug that `docs/GSE_FORMAT.md` §2.3 documents |
| Unlock-level awareness | **Not applicable** — no tool | **None reported** anywhere in the announcement thread; the tool edits an existing sequence, it does not generate one from class/spec/level (**inferred** from the feature list across the whole thread) | **Not applicable** — gse.tools syncs and distributes content, it does not generate it | **None observed** — the editor edits whatever spell id or name is typed; nothing in the wiki page describes a check against the target character's learned spells |
| Revision history | **Not applicable** — a forum post can be edited by its author, which is not a version history | **None reported** | The homepage describes syncing to the cloud, browsing/subscribing to community sequences, and auto-importing new content into `SavedVariables`, but never describes a diffable history a player can browse (**reported**, gse.tools homepage, fetched 2026-09-13) | **None observed** — saving a sequence overwrites it in place; nothing in the wiki page describes an in-addon version history |
| Offline / no-account use | Yes, trivially (reading a static post), but the pasted string still needs the in-game editor to do anything | A 2025-12-10 bug report shows export was blocked behind a login state that had gone invisible in the UI, and the fix was still a login-gated flow (**reported**, WLM forum, 2025-12-10) — unconfirmed whether *browsing/editing* also requires an account | Sign In / Sign Up is shown on every page and an account is clearly needed to sync via the Companion app or reach subscriber-only content; nothing we could fetch states whether browsing free public sequences requires signing in (**inferred** — absence of a stated requirement is not evidence either way; gse.tools homepage, fetched 2026-09-13; the FAQ, which might settle this, never rendered past `"Loading help…"`) | Yes — it is a WoW addon with no network dependency for local editing (**inferred** from being an addon) |
| Sharing | The forum post itself is the share mechanism; no stable link beyond the thread | **None reported** beyond the export string itself | Core feature: browsing and subscribing to community content, plus a "Guilds & Patreon Sharing" FAQ topic covering how guilds share private sequences with members and how Patreon creators lock content to supporters (**reported**, gse.tools homepage, fetched 2026-09-13) | Export string only; no hosting or stable link |
| Protected / sealed content handling | **Not applicable** | **None reported** | Only platform documented to mint gse.tools-only fields: `MetaData.Notes` (markdown, makes in-game `Help` read-only), `MetaData.PlatformID`, and the `Checksum` `v2:<base64url Ed25519 sig>` format; sealing (`!GSE3!+`) "lives on gse.tools" (**source**, `docs/GSE_FORMAT.md` §1.5, §1.7, §2.1) | Decrypts a `!GSE3!+` payload if present but never creates one (**source**, `docs/GSE_FORMAT.md` §1.5) |
| AI assistance | **Not applicable** | **None reported** in the thread | **None reported** anywhere we could fetch | **None observed** in the wiki page |
| Honesty copy about combat-state limits | **Not applicable** | **None reported**; a 2026-01-07 reader asked whether the rotation timeline "is just running the things without checking CDs and all that jazz" and got no on-record answer (WLM forum, 2026-01-07) — an open question, not a confirmed claim either way | **None reported** anywhere we could fetch | **None observed** — the tooltip explains mechanics, not limits |

## Must match to be credible

1. **A visual, spell-icon rotation preview with tooltips**, the way WLM's
   GSE Builder timeline does (**reported**, 2025-12-28 update). Without
   this, our validation-first UI looks like a text tool next to their
   visual one for the same "lazy-macro main" persona. Ties to
   `docs/BACKLOG.md` **M2-06 — Click simulator view** and **M3-05 — Icon
   resolution and Wowhead tooltip attribution**.
2. **Import that accepts a bare string from Discord, a forum post, or a
   pasted macro**, not just our own export format — both the in-game
   editor (**observed**, GSE wiki) and WLM's "Import from Macro Code"
   (**reported**, 2025-12-31) meet players where their string already is.
   Ties to `docs/BACKLOG.md` **M2-04 — Import box and export panel**.
3. **A live, in-view character counter per block** the moment a player
   types past 255, exactly as the in-game editor already does
   (**observed**, GSE wiki). A validator that only reports errors after a
   compile step reads as slower than the tool players already have. Ties
   to `docs/BACKLOG.md` **M1-06 — Validator** and `docs/IMPLEMENTATION_PLAN.md`
   §3 (block editor scope).

## We do better

1. **Step-count math shown before export, not just character count.**
   Nothing observed in any of the three — not the in-game editor's
   per-block counter, not WLM's timeline, not gse.tools — surfaces the
   total compiled step count or the `n(n+1)/2` Priority growth formula
   `docs/GSE_FORMAT.md` §2.4 documents. Ties to `docs/BACKLOG.md`
   **M4-03 — Validator gate and step-budget UI** and **M1-05 — Compiler
   simulator**.
2. **Immutable revisions with a structural diff.** The in-game editor
   overwrites in place; gse.tools auto-imports new content into
   `SavedVariables` when an author publishes an update, but nothing we
   could fetch describes a player-browsable, diffable history. Ties to
   `docs/BACKLOG.md` **M2-05 — Revision history and structural diff**.
3. **Level-aware generation with honest levelling copy.** No tool
   reviewed generates from class/spec/level, shows a per-line unlock
   level, or states which construct would stall on an unlearned spell.
   Ties to `docs/BACKLOG.md` **M4-05 — "Grows with you" level slider** and
   the levelling rules in `docs/MACRO_CONVENTIONS.md` §5.7.

## What they get wrong against `docs/GSE_FORMAT.md`

None observed. This ticket's rules forbid pasting a macro into either tool
or scraping their rendered app, so we have no fixture-level evidence of
either tool producing or accepting a malformed `!GSE3!` payload, mishandling
integer keys, or dropping unknown fields — the kinds of defects
`docs/GSE_FORMAT.md` would catch. The one adjacent question we found —
whether WLM's rotation timeline implies combat-state awareness it cannot
have — is a product-honesty question, not a wire-format one; it is flagged
above under Honesty copy and left as an open, unconfirmed report rather
than a finding. A future ticket that captures real exports from both
platforms (in the spirit of **M0-04 — Real GSE export captures**) could
turn this into an evidenced finding.

## Sources

- `https://tools.wowlazymacros.com/gse-builder` — fetched 2026-09-13;
  returned only the app shell (title + header), no rendered feature list.
- `https://tools.wowlazymacros.com/` — fetched 2026-09-13; homepage tool
  index with one-line blurbs per tool.
- `https://wowlazymacros.com/t/introducing-tools-wowlazymacros-com-your-sequence-building-companion/59908` —
  fetched 2026-09-13; announcement thread, posts from 2025-12-08 through
  2026-01-08.
- `https://gse.tools/` — fetched 2026-09-13; homepage.
- `https://gse.tools/faq` — fetched 2026-09-13; returned a `"Loading
  help…"` placeholder, no rendered FAQ content.
- `https://github.com/TimothyLuke/GSE-Advanced-Macro-Compiler/wiki/Editing-Sequences` —
  fetched 2026-09-13; in-game GSE 3.3 editor documentation.
- `docs/GSE_FORMAT.md` §1.1, §1.5, §1.7, §2.1, §2.3, §2.4 — internal,
  source-tagged against `TimothyLuke/GSE-Advanced-Macro-Compiler`; used
  for the gse.tools-only fields and the protected-content envelope, which
  are not visible on gse.tools' own marketing pages.

---

## Ecosystem sources and leverage (added 2026-09-16)

Researched 2026-09-16 via a rendering web-fetch of the GitHub repositories
below; all claims here are **reported** (they passed through an AI
text-extraction step), and license reads should be re-verified against the
verbatim `LICENSE` file before any code is reused. No code was copied.

### `TimothyLuke/GSE-Advanced-Macro-Compiler` — the addon (format source of truth)

The GSE WoW addon itself. **License: All Rights Reserved / proprietary**
(reported: the `LICENSE` carries the MIT warranty-disclaimer paragraph but
omits the MIT permission grant and states "All Rights Reserved" — treat as
reference-only; **study the format, never copy the Lua or vendor its
files**). What is leverageable as reference for our own clean-room
implementation:

- `GSE/API/Serialisation.lua` — the export envelopes `!GSE3!` (standard)
  and `!GSE3!+` (protected), and the modern pipeline **CBOR → compress →
  base64 via Blizzard's built-in `C_EncodingUtil`** (no longer
  LibSerialize/LibDeflate/AceSerializer). This is a re-verification prompt
  for our codec (see below).
- `GSE/API/Codec.lua` — the `!GSE3!+` DRM layer: **ChaCha20 with a key-ID
  byte and server-held keys**. Confirms the hard line — we never produce or
  strip it.
- `GSE/API/Statics.lua` — the canonical block/step vocabulary we may mirror
  conceptually: actions `Loop`, `If`, `Repeat`, `Action`, `Pause`, `Embed`;
  modes `Priority`, `Sequential`, `ReversePriority`, `Random`; and
  `ChecksumMinVersion = 3307` (a version gate).

**Codec re-verification debt (reported → needs a real capture):** current
GSE3 compresses via `C_EncodingUtil`; our codec uses pako raw-DEFLATE. This
is not evidence of a defect — the byte-level round-trip test still passes on
our fixtures — but it warrants a `/patch-day`-style re-verification against a
fresh real export before we rely on it across a GSE release. Tracked under
`docs/BACKLOG.md` (M8/patch-day follow-up).

### `Sparxx947/gse-makrowerkstatt` — SimC-APL scoring (MIT)

A Python toolkit (German README) that reconstructs a GSE sequence's step
advancement as a **SimulationCraft APL** and sims hundreds of patterns to
score a rotation against a theoretical optimum. **License: MIT** (reported)
— its method may be studied and reimplemented with attribution. This is the
basis for our quality-scoring pillar (ADR-0017, M11). Its DPS-penalty rules
(precombat summon, auto-attack requirements, cooldown timing) are a reusable
lint checklist. Caveat: it depends on a locally compiled SimC — not a
browser dependency; runs off-client.

### `JesperLive/gse-companion-disclosure` — a cautionary tale, not a component

A security disclosure (by the author of a competing addon, GRIP-EMS)
alleging that the **GSE Companion desktop app** (an Electron companion from
gse.tools) scanned WoW `SavedVariables` on a schedule for a competitor's
file, could flag accounts server-side, and carried a server-gated routine to
**delete the competitor's saved sequences**; a related CurseForge DMCA claim
was reportedly closed in August 2026. These are one party's allegations plus
a closed DMCA — **reported, unverified**.

Relevance to us: **no direct risk** (we are browser-side and do not run that
app), but it is the defining reference for our own companion (ADR-0015,
M13). The lesson we bake in as hard rules: a companion touches only the
user's own files, operates transparently, sends no telemetry, never
exfiltrates file contents, and never modifies another addon's data without
an explicit user action. Our clean trust stance is a feature, in direct
contrast to this incident.

### `tools.wowlazymacros.com` — incumbent (reaffirmed)

Consistent with the matrix above: a no-login hub whose GSE Builder does
paste → visual edit → export, alongside a plain Macro Builder, a Key
Tester + AutoHotkey generator, and Gear Check. Table-stakes for us is the
paste→edit→export round-trip (handle `!GSE3!`, refuse `!GSE3!+`). We win on a
true block/step tree editor modelling the `Statics` vocabulary, quality
scoring (above), and the trust stance (above). Note the AHK generator edges
toward WoW-ToS gray areas — a positioning we deliberately do not adopt.

### Sources (2026-09-16)

- `https://github.com/TimothyLuke/GSE-Advanced-Macro-Compiler` — repo
  structure, `LICENSE`, `GSE/API/*.lua` (reported).
- `https://github.com/Sparxx947/gse-makrowerkstatt` — README, layout,
  `LICENSE` (reported).
- `https://github.com/JesperLive/gse-companion-disclosure` — disclosure
  writeup (reported; author is a competing-addon developer).
- `https://tools.wowlazymacros.com/` — tool index (reported).
