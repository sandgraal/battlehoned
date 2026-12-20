# GSE3 wire format and data model

The reference `@gse/core` is built against. Every claim is tagged
**source** (file and line in `TimothyLuke/GSE-Advanced-Macro-Compiler` at
commit `81c48f17`, 2026-09-10, or a real fixture) or **verify** (needs a
real capture before it is asserted in a test). A local clone of the addon
is the fastest way to settle a question; `docs/DATA_SOURCES.md` says where.

Headline facts that overturn common assumptions:

1. GSE ≥ 3.2.28 does **not** use AceSerializer or LibDeflate. The pipeline is
   Blizzard's `C_EncodingUtil`: **CBOR → raw DEFLATE → standard Base64**,
   prefixed `!GSE3!`. The legacy stack (AceSerializer + LibCompress + a
   6-bit WeakAuras-style base64, no prefix) was deleted in 3.3.00 and
   current GSE cannot import it. **source** `GSE/API/Serialisation.lua:4-60`,
   commits `dc4fffd8`, `98ee2c10`, `ee7bc6e0`.
2. The top-level field is `Versions`, not `MacroVersions` or `Macros`. A
   record with `Macros` and no `Versions` is refused on import. **source**
   `GSE_Utils/Utils.lua:417`.
3. `~~VarName~~` substitution is gone. The only `~~` token left is `~~GCD~~`
   in a Pause. Variables are referenced as `=GSE.V.Name()`. **source**
   `GSE/API/Statics.lua:89`, `Storage.lua:2352-2356`.
4. There is no JSON export. **source** exhaustive grep; the only JSON-shaped
   code is `canonicalise_v2` in `Checksum.lua:92` for signature checks.
5. `KeyPress` / `KeyRelease` are GSE2 carry-over: still scrubbed and
   sanitised, never read by the GSE3 compiler. **source**
   `Storage.lua:2657 PCallCreateGSE3Button` (no reads), `StringFunctions.lua:247,355`.

## 1. Wire format

### 1.1 Encode

```lua
-- GSE/API/Serialisation.lua:4
function GSE.EncodeMessage(tab)
    return "!GSE3!" .. C_EncodingUtil.EncodeBase64(
        C_EncodingUtil.CompressString(C_EncodingUtil.SerializeCBOR(tab)))
end
```

| Step | Blizzard API | Semantics | JS equivalent |
|---|---|---|---|
| Serialise | `SerializeCBOR` | RFC 8949 subset: no tags, no indefinite lengths, depth ≤ 100, strings as byte strings (major 2; decoder accepts major 3 too), gapless integer-keyed tables → arrays (major 4), otherwise maps (major 5), map keys unsorted | `cbor-x` (`useRecords:false`, JS `Map` for integer-keyed tables) or a hand-rolled encoder |
| Compress | `CompressString(src)` | default method `Deflate` = **raw DEFLATE, RFC 1951**, no zlib/gzip header | `pako.deflateRaw` / `CompressionStream('deflate-raw')` |
| Encode | `EncodeBase64(src)` | RFC 4648 standard alphabet, `=` padding | `btoa` / `Buffer.toString('base64')` |
| Prefix | — | literal `!GSE3!` (6 chars) | string concat |

**source** `Serialisation.lua:4-9`; API semantics from `warcraft.wiki.gg/wiki/API_C_EncodingUtil.*`.

### 1.2 Decode

```lua
-- GSE/API/Serialisation.lua:52
if string.sub(data, 1, 7) == "!GSE3!+" then  -- packed / protected, see §1.5
elseif string.sub(data, 1, 6) == "!GSE3!" then
    local message = string.sub(data, 6, #data)   -- NB: index 6, an off-by-one
    return DeserializeCBOR(DecompressString(DecodeBase64(message)))
else return false end
```

GSE's own decoder slices from index 6 and so feeds a leading `!` into
`DecodeBase64`, which evidently skips non-alphabet bytes. **Our encoder
emits `"!GSE3!" + base64` with nothing in between; our decoder strips all
six prefix characters.** **source** `Serialisation.lua:52-60`.

### 1.3 Envelope per object kind

`GSE.ImportSerialisedSequence` dispatches on the decoded value. **source** `GSE_Utils/Utils.lua:453-500`.

| Decoded shape | Kind |
|---|---|
| CBOR array `[name, sequenceTable]` (or a table with `.MetaData.Name`) | Sequence |
| `{ type = "COLLECTION", payload = {...} }` | Collection |
| `{ objectType = "VARIABLE", ... }` | Variable |
| `{ objectType = "MACRO", ... }` | Macro |
| `{ Macros = ..., Versions = nil }` | pre-#1853 record → **refused** |

A single sequence is encoded as the two-element array `{name, sequence}`
(**source** `GSE_GUI/Editor.lua:8318-8340` `GSE.GUICreateNewSequence`).

### 1.4 Verified example

A `!GSE3!` string produced off-client through the same pipeline (Python:
CBOR → `zlib` raw deflate `wbits=-15` → standard b64) that round-trips.
**consent: synthetic** — structure evidence only, not proof of in-game
acceptance until M0-04 lands real captures.

```
!GSE3!jVHLTgJBEAyc/QBNPBhOeuG5HDTRuLKoJGCIGDgYD707PbsDszPjPBK4gfFDRDTx37z6AS4gxpPh0qnuVHWlup+GAabS1xEIXCQdtBCAhQ/qO5tILQYY+kqdN8eQKo5xgBQctznaUxi1gt2z4VWv2UdtmBR7O5/kBlL8s5BcI1dk2SdLxJkYjfcTa5U5KZUIM5HUpBjHpdigE8wi4QEqFARFxNAsWB80g5CjmbIePrpsnEHagUhLM01+fM08t4j9yC7h84LcTRTSdUtshjFd0td1VIrA2INa2atXXldM7IIzSBucRSOTf8/9rx+u9fWKV8tv5eR5XrW+IpK2lIreZvHA5nnPorp0YqVNuppJzezkbUUMWzTZ5H48zc5b7N8XLpw2tvBweJSbbeVbqZa9an62VZqK5x2rlggd4/b34HPakGkI9gvbECLfPJ4NEEa+02BevgE=
```

Decodes to `["DemoArcane", {MetaData={…}, Versions={[1]={Actions={…}, InbuiltVariables={Combat=false}, Label="Default"}}, WeakAuras={}}]`.

### 1.5 Packed / protected envelope `!GSE3!+` — never produced by us

`"!GSE3!+"` (7 bytes) · keyId (1 byte) · Base64(nonce[12] ‖ ChaCha20(body)).
GSE decrypts these but never creates them; sealing lives on gse.tools. The
body carries `MetaData.noExport = true`, and GSE refuses to export, chat-link
or transmit it. **We do not decode, re-emit, or store these.** A fixture
with this prefix is refused by `/fixture`. **source** `GSE/API/Codec.lua:78`.

### 1.6 Legacy pipeline (≤ 3.2.27) — decode only

`AceSerializer-3.0:Serialize` → `LibCompress:Compress` (1-byte method prefix
`\001` store, `\002` LZW, `\003` Huffman) → `GSE.encodeB64` (little-endian
6-bit packer, alphabet `a-zA-Z0-9()`, index 0 = `a`, no padding, **no
prefix**). Worth decoding so old forum macros can be imported; never emit.
**source** `git show dc4fffd8^:GSE/API/Serialisation.lua`.

### 1.7 Checksums — omitted on purpose

`MetaData.Checksum` is `"v1:<8 hex>"` (FNV-1a over a canonical form of
`Versions`, salted with `WOW_PROJECT_ID` and `GetExpansionLevel()` — not
computable off-client) or `"v2:<base64url Ed25519 sig>"` (signed by
gse.tools). Missing → `"no_checksum"` → imports cleanly. A wrong one shows
a tamper warning. **We omit it.** **source** `GSE/API/Checksum.lua`,
`Statics.ChecksumMinVersion = 3307`.

### 1.8 Import gate

`MetaData.GSEVersion` must be a **number** `> 3200` and `≤` the player's GSE
version, else "not compatible with this version of the game". Encoding
`major*1000 + minor*100 + patch` (`3.3.07` → `3307`). **We emit the lowest
number that accepts our output; currently `3300`, always, including when
re-encoding a model that carried a higher value** (decided 2026-09-13,
M1-03T; **verify** the exact floor against a real import once M0-04 lands). **source** `Init.lua:61`,
`Utils.lua` import path.

## 2. Sequence data model

```lua
{
  MetaData  = { … },                    -- required
  Versions  = { [1] = {…}, [3] = {…} }, -- required; integer keys, may be sparse
  WeakAuras = {},                       -- defaulted to {}, never populated by the addon
}
```

**source** `Editor.lua:8318`. Other top-level keys observed in delta fixtures
(`spec/seqdelta_cbor_fixtures.lua`): `LastUpdated`, `Default`,
`VersionLabels`, `GSEDeltaFork`, `PlatformID` — preserve verbatim.

### 2.1 MetaData

| Field | Type | Notes | Tag |
|---|---|---|---|
| `Name` | string | authoritative on import when present | source `Utils.lua:552` |
| `Author` | string | default `GSE.GetCharacterName()` | source |
| `SpecID` | number | spec id, or class id 1–13, or `0` = Global; see §5 | source `Statics.lua:95` |
| `Default` | number | version used when no context matches | source |
| `GSEVersion` | number | see §1.8 | source |
| `Help` | string | rendered help, WoW escape codes | source |
| `Notes` | string | markdown, written by gse.tools only; if present `Help` is read-only in game | source `Editor_Metadata.lua:660` |
| `Helplink` | string | default `https://discord.gg/gseunited` | source |
| `Disabled` | boolean | skip compile at startup | source |
| `DisableEditor` | boolean | lock the in-game editor; we default `false` | source |
| `Checksum` | string | §1.7; omitted | source |
| `Dependencies` | table | `{Variables={}, Sequences={}, Macros={}}`, sorted arrays; auto-computed on export; **populate it** or GSE loads every variable at login | source `Utils.lua:982` |
| `LastUpdated` | string | `%Y%m%d%H%M%S` UTC | source |
| `OriginKey` | string | `name.."|"..author`, minted once, never recomputed | source `Storage.lua:82` |
| `PlatformID` | string | gse.tools id; cleared on duplication | source |
| `noExport` | boolean | protected content; never re-export | source |
| `TOC`, `EnforceCompatability`, `ManualIntervention` | — | preserve verbatim | source |
| `Talents` | string/table | **legacy**; no longer written since commit `f7b3c452` (2026-03-13); display-only | source |
| Context keys | number | `Raid`, `Arena`, `PVP`, `Mythic`, `MythicPlus`, `Heroic`, `Dungeon`, `Timewalking`, `Party`, `Scenario` — each holds a version number | source `Storage.lua:1218` |

Context resolution order (first match wins): Scenario → Arena → PVP(in
arena) → PVP(flagged) → Raid → Mythic → MythicPlus → Heroic → Dungeon →
Timewalking → Party → Default. **source** `Storage.lua:1218 contextVersionPriority`.

### 2.2 Version

```lua
[1] = {
  Actions          = { … },                -- array of blocks
  InbuiltVariables = { Combat = false },   -- true: reset to step 1 on combat exit; nil: follow global
  Label            = "Default",
  StepFunction     = "Priority",           -- optional, version-level
  KeyPress = {…}, KeyRelease = {…},        -- LEGACY, inert; preserve, never compile
}
```

There is **no `LoopLimit` field**; it is a computed local in `processAction`.
**source** `Storage.lua:1489, 2452`.

### 2.3 Blocks

Six `Type`s: `Action`, `Repeat`, `Pause`, `Loop`, `If`, `Embed`.
Four step functions: `Sequential`, `Priority`, `ReversePriority`, `Random`.
**`Type` (block kind) and `type` (secure-button kind) are distinct,
case-significant keys.** **source** `Statics.lua:268, 439`.

```lua
-- Action. type ∈ macro | spell | item | pet | toy; payload key: macro (or macrotext) | spell | item | action | toy
{ Type="Action", type="macro", macro="/cast 34026" }
-- other keys: unit (non-macro types), target, Icon, IconUserSelected, Disabled, Interval (promotes to Repeat)
-- a `macro` value that does not start with "/", "#" or "=" names an in-game /macro, not macrotext (Utils.lua:1027)

-- Repeat: re-injected into children, not parents. Interval defaults 2; legacy key `Repeat` migrates to `Interval`.
-- Correction 2026-09-13 (M1-05T): current GSE injects every `Interval + 1` compiled steps (Storage.lua:2456@942d137, since #1611, 2024-09-10), so Interval 3 lands at compiled positions 1, 5, 9. GSE 3.1.x had no +1.
{ Type="Repeat", type="macro", macro="/cast 34026", Interval=3 }

-- Pause: expands to N {type="click"} no-op steps
{ Type="Pause", MS=3000 }        -- ⚠ upstream bug Storage.lua:2505: any non-GCD MS behaves as 1000 ms
{ Type="Pause", Clicks=3 }       -- honoured exactly → we emit Clicks
{ Type="Pause", MS="GCD" }       -- also "~~GCD~~"; GCD = 1.5 / (1 + haste/100)

-- Loop: integer keys are children, string keys are config. Nestable. Repeat < 1 coerced to 1.
{ [1]={…}, [2]={…}, Type="Loop", Repeat="3", StepFunction="Sequential" }

-- If: [1] true branch (array of blocks), [2] optional false branch. Variable is loadstring'ed with a leading `return`; a leading `=` is stripped. Compile-time only.
{ [1]={ {…} }, [2]={ {…} }, Type="If", Variable="=GSE.V.MyVariable()" }

-- Embed: inlines another sequence's compiled active version; registers Dependencies.Sequences
{ Type="Embed", Sequence="OtherSequence" }
```

`GSE.CompileTemplate` wraps every version in an implicit
`{Type="Loop", Repeat="1"}`. **source** `Storage.lua:2647`. Block paths are
dotted (`"2.3"`, If branches append `.1`/`.2`); `blockPath` is runtime-only
and stripped.

### 2.4 Step expansion (what the compiler simulator mirrors)

| StepFunction | Compiled steps for n children |
|---|---|
| `Sequential` | 1, 2, …, n (× `Repeat`) |
| `Priority` | {1}, {1,2}, {1,2,3}, … {1..n} — `n(n+1)/2` steps; each step is a stack of `/cast` lines, WoW fires the first castable GCD ability |
| `ReversePriority` | {1}, {2,1}, {3,2,1}, … |
| `Random` | shuffle without replacement; with `Repeat` > 1 current GSE empties the list in the first repetition, so later repetitions emit nothing (`W_RANDOM_REPEAT`) |

Pause → `ceil(MS / msClickRate)` steps (`GSEOptions.msClickRate` default
**250**); upstream a Pause of one click emits nothing (`W_PAUSE_NOOP`), GCD
clicks are floored, and a version-level `StepFunction` is ignored
(`W_VERSION_STEPFUNCTION_IGNORED`). The simulator mirrors current GSE
(`Storage.lua@942d137`) except Pause `MS`, where the documented intent is
primary and the upstream 1000 ms result is reported alongside (`W_PAUSE_MS`). Limits: **255 characters per block** (WoW macrotext), **255
compiled steps** (Lua "function or expression too complex" beyond).
**source** `Storage.lua:2450-2520`, `CharacterFunctions.lua:201`,
GitHub discussion #1466 (maintainer's worked example: 4-step priority = 10
steps; plus a 4-click pause at step 2 = 38 steps).

## 3. Collections

```lua
GSE.EncodeMessage({ type = "COLLECTION", payload = {
  Sequences = { [name] = sequenceTable | "!GSE3!+…" },
  Variables = { [name] = variableTable | "!GSE3!+…" },
  Macros    = { [name] = macroTable    | "!GSE3!+…" },
  ElementCount = n,
}})
```

Members are keyed by name and hold the **raw object tables** (not the
`[name, table]` wrapper, not nested `!GSE3!` strings); protected members
pass through as `!GSE3!+` strings — which we refuse to carry. On import the
key becomes `MetaData.Name` / `name`. Export auto-includes transitive
variable dependencies. No WeakAuras category. The "Human Readable" checkbox
wraps the same string in markdown; the import box wants the bare string.
The export UI colour-codes length against 2000 / 4000 characters (Discord).
**source** `GSE_GUI/Export.lua:29-160, 456`, `Utils.lua:490`.

## 4. Variables and Macros

### 4.1 Variable object (no MetaData wrapper)

```lua
{ funct="function()\n    return true\nend", comments="", Author="Name@Realm",
  name="VarName", objectType="VARIABLE",       -- name/objectType set on export
  LastUpdated="…", Dependencies={Variables={…}}, eventEnabled=true, eventNames={…}, PlatformID="…" }
```

**verify** (2026-09-15, M1-08): inside a Collection, GSE's export window
sets only `name` on a Variable member (`GSE_GUI/Export.lua:418`
`decoded.name = key`), and the stored copy it decodes carries no
`objectType` (`Utils.lua:543` nils it before `updatevariable`), so a real
capture's Variable members most likely have `name` and no `objectType`. On
import each member table is passed to `GSE.ImportSerialisedSequence` and
dispatched on `objectType` (`Utils.lua:533-541`); a table without one falls
to the sequence branch. **The encoder sets `name = key` on a Variable
member and never injects `objectType`**: on a decode → encode round-trip a
member re-emits exactly what it carried (a member that arrived without
`objectType` leaves without it; one that carried it keeps it), so a real
capture round-trips structurally equal. **`buildCollection` stamps
`objectType = "VARIABLE"` on every Variable member it assembles**, selected
or auto-included — a new export we construct, where the stamp aids GSE's
import routing (the same way GSE itself stamps `objectType = "MACRO"` on
Macro members at `Export.lua:577`). Confirm against an in-game collection
capture once M0-04 lands: whether the member carries `objectType`, and
whether a member without it imports as a variable.

`funct` must be a Lua **expression** evaluating to a function; GSE runs
`loadstring("return " .. funct)()` and stores it on `GSE.V[name]`. Boolean
results register in `GSE.BooleanVariables` for If-block pickers.
**Reference syntax inside a sequence:** `=GSE.V.Name()` as the first
character on its own line (macro text), or as the sole content of a
Spell/Unit/Item box; any action field starting with `=` is evaluated at
compile time and replaced by `tostring(result)`. Varargs allowed. Evaluated
**out of combat only** on the events in `Events.lua` (`PLAYER_REGEN_ENABLED`,
`PLAYER_TARGET_CHANGED`, `PLAYER_LEVEL_UP`, `SPELLS_CHANGED`, talent/spec
events, zone changes …). **source** `Storage.lua:973, 2352-2356`,
`Statics.lua:89, 575`, `Events.lua`, wiki *Useful Variables*.

Dependency scanner patterns (replicate so `Dependencies` is right):
`GSE%.V%[["'](.-)["']%]`, `GSE%.V%.([%w_]+)%s*%(`,
`GetMacro%a*%s*%(%s*["']([^"']+)["']`; Embed blocks add
`Dependencies.Sequences`. **source** `Utils.lua:982-1027`.

### 4.2 Macro object

```lua
{ name="MyMacro", icon=134400, text="/cast Fireball", value=7, managedMacro="/cast 133",
  Managed=true, Author="Name@Realm", comments="…", LastUpdated="…", category="p", objectType="MACRO" }
```

`category="p"` = per-character (`GSEMacros["Char-Realm"][name]`), absent =
account-wide. A Managed macro is recompiled through `GSE.CompileMacroText`
(names ↔ ids, `=GSE.V.X()` substitution). Imported macros are written into
the player's macro slots out of combat. **source** `Storage.lua:3086`,
`Export.lua:560`, `MacroSync.lua:63`.

**verify** (2026-09-16, M0-04): a real GSE 3.3.33 collection export
(`Midnight` client, WoW build `12.1.0.69814`) writes the field as
**`manageMacro`** (no `d`), and carries no `Managed` boolean — the observed
member is `{objectType, name, category, value, text, icon, manageMacro}`. The
`managedMacro`/`Managed` spelling above is from the addon source; the export
window emits `manageMacro`. `@gse/core`'s `looseObject` macro schema preserves
either key verbatim (unknown-field rule), so a lossless round-trip is
unaffected; reconcile the exact source line when a client build is inspected.

## 5. Spec and class identity

`MetaData.SpecID` is `0` (Global), a class id `1`–`13`, or a spec id. Class
ids: 1 Warrior, 2 Paladin, 3 Hunter, 4 Rogue, 5 Priest, 6 Death Knight,
7 Shaman, 8 Mage, 9 Warlock, 10 Monk, 11 Druid, 12 Demon Hunter, 13 Evoker.
The authoritative spec → class map is `GSE.SpecIDClassList`
(**source** `Statics.lua:95-150`); `packages/wow-data/src/specs.ts` mirrors
it and a test asserts the 40 entries:

62 63 64 → 8 · 65 66 70 → 2 · 71 72 73 → 1 · 102 103 104 105 → 11 ·
250 251 252 → 6 · 253 254 255 → 3 · 256 257 258 → 5 · 259 260 261 → 4 ·
262 263 264 → 7 · 265 266 267 → 9 · 268 269 270 → 10 · 577 581 1480 → 12 ·
1467 1468 1473 → 13.

A wrong class bucket files the sequence under the wrong tree node in game
(`GSE.FindSequence` still finds it: current class → class 0 → all).
Classic pre-MoP: no specs, `SpecID` is the class id. Out of scope for M0–M5.

## 6. Other export shapes (for reference, not targets)

- **Verbose Lua dump** (`GSE.ExportSequence(seq, name, true)`): loadable
  `["key"] = value` notation — the notation the wiki's Block Specification
  uses and what the in-game Raw Edit compiles with `loadstring`.
- **Human-readable markdown** for forum posts (`Utils.lua:1765`).
- **Addon packs** (`GSE.RegisterAddon(name, version, names, encodedStrings)`,
  `Plugins.lua:25`): a `.toc` plus a Lua file of `!GSE3!` strings. The
  sanctioned way past Discord's paste limit; M7-03. Documented in full with
  citations in §10.
- **P2P / chat links**: AceComm prefix `GSE`, `|Hgarrmission:GSE:seq@…|h`.

## 7. Fixture index rules

Fixtures live in `packages/gse-core/fixtures/`, one string per file, named
`<kind>_<specid-or-global>_<gse>_<wow>[_<edge>].gse3|.legacy`, indexed in
`fixtures/README.md` with consent (`owner` / `explicit` / `public-post` /
`synthetic`). Added only by `/fixture`. Never edited after commit. Anything
with `noExport` or a `!GSE3!+` prefix is refused.

## 8. Open items (verify)

### M0-04 real captures (2026-09-16, GSE 3.3.33 build `g942d137`, WoW build `12.1.0.69814`)

Three real `!GSE3!` exports from a GSE 3.3.33 client (a third-party Elfyau
collection, an owner GSE-Companion export, and an owner all-selected bundle)
were decoded with the §1.4 Python reference pipeline. What they settle:

- **A 3.3.33 client emits `MetaData.Checksum` on export.** Observed
  `v1:197a1f40` on a `FixtureAllBlocks` sequence and `v1:01d2cf88` on
  `GSE-Companion`, both at `GSEVersion` 3333 (≥ `ChecksumMinVersion` 3307,
  §1.7). Confirms the decode-preserve / encode-omit rule (ADR-0004): the
  committed real-derived fixtures carry these values as an unknown field and
  `encode()` drops them (`tests/fixtures-m0-04.test.ts`). **source** owner
  capture 2026-09-16.
- **`Versions` is emitted as a gapless CBOR array (major 4), not a map.** Both
  the single-`Version` `GSE-Companion` and the multi-block `FixtureAllBlocks`
  carry `Versions` as an array; Loop/If children are unsigned-integer keys
  (major 0). This confirms the 2026-09-13 (M1-02T) decision below against a
  real single-Version export. **source** owner capture 2026-09-16.
- **The block grammar survives a real import → export round-trip on 3.3.33.**
  (This is the owner's raw client capture — the evidence; the committed
  `allblocks` fixture is an off-client re-wrap of its bytes, not the raw string.)
  `FixtureAllBlocks` round-tripped through the client preserving Action, Repeat,
  Pause(`MS`), Pause(`Clicks`), Loop with all four StepFunctions
  (`Sequential`, `Priority`, `ReversePriority`, `Random`), If (with a
  `=GSE.V.…()` `Variable`), Embed, and an inert `KeyPress`/`KeyRelease` pair.
  **source** owner capture 2026-09-16 (`FixtureAllBlocks`).
- **A real 3.3.33 client stamps `GSEVersion` 3333** on its exports (Elfyau's
  wowlazymacros-builder string carries 3300). Our encoder stamps 3300, so a
  3.3.33 client warns "created with an older version" on our output — a codec
  follow-up should stamp the current GSE version (§1.8). **source** owner
  capture 2026-09-16.
- **Keys and string values are byte strings (major 2).** Every map key and
  string value in all three captures is major 2, as the encode row of §1.1
  predicts; the decoder still accepts major 3 for interoperability. **source**
  owner capture 2026-09-16.
- **Decoder gap (Gap A): a 3.3.33 collection envelope emits empty member
  groups as empty CBOR arrays.** In both owner collections, populated
  `Sequences` is a map (major 5) but empty `Variables` and `Macros` are empty
  arrays (major 4) — GSE serialises an empty Lua table as an array (§1.1).
  `normaliseCollection` skips non-map groups, so `CollectionSchema` rejects a
  real collection with `"expected record, received array"`; `decode()` must
  normalise an empty array at a collection-group position to `{}`, as it
  already does for `Versions`/Loop/If. Until that lands, real collection
  strings are held out of the corpus (their sequence/macro sub-objects are
  committed re-wrapped instead). See `docs/DATA_SOURCES.md`. **source** owner
  capture 2026-09-16; needs a codec ticket.
- **Third-party builder note: a wowlazymacros collection stores a member
  sequence's variants under `Macros`, not `Versions`.** Current GSE refuses a
  `!GSE3!` record with `Macros` and no `Versions` on import (§ preamble item 2,
  `Utils.lua:417`), so this Elfyau export is not importable by a current client
  as-is; it is not committed. **source** Elfyau capture 2026-09-16.

### Still open

- Exact `GSEVersion` floor a current client accepts for our output (§1.8);
  M0-04 confirms a 3.3.33 client *stamps* 3333 but not the minimum it *accepts*.
- Whether `DeserializeCBOR` accepts CBOR text strings (major 3) as map keys
  in every position, or only for values — captures show the client *emits*
  byte strings (major 2); emit byte strings for both until a real import of a
  major-3 key proves acceptance.
- Behaviour when `Versions` is a CBOR array (gapless from 1) instead of a
  map — **decided 2026-09-13 (M1-02T); confirmed by a real capture 2026-09-16
  (M0-04):** our encoder always emits a map with integer keys; `decode()`
  accepts a CBOR array in any integer-keyed position (`Versions`, Loop and If
  children) and normalises it to the record model before schema validation. The
  schema stays strict.
- CBOR nesting depth: 100 nested containers accepted, 101 rejected, read from
  the API docs' "would exceed 100 levels". Confirm the client counts the same way.
- Float encoding: shortest (preferred) serialisation, including half-precision
  subnormals. Confirm the client emits subnormal half-floats.
- Invalid UTF-8 in text strings: `DeserializeCBOR` does not validate it and a
  JS string cannot hold it losslessly; not graded until a capture shows one.
- GSE's own `spec/seqdelta_cbor_fixtures.lua` payloads come from its Node
  encoder (`api/src/lib/cbor.js`), not the client, so their strings are major 3.
  Structural evidence only; the repository is All Rights Reserved, so tests use
  hand-authored payloads, never copies.

## 9. Size limits (decided 2026-09-13, M1-02T / M1-03T)

| Stage | Limit | Error |
|---|---|---|
| Pasted input string, before base64 | 1 MiB (1,048,576 chars) | typed input-size error naming the limit |
| Inflated payload, enforced during inflate | 4 MiB (4,194,304 bytes) | typed inflate-size error naming the limit |
| CBOR decode/encode default `maxBytes` | 4 MiB | `CborSizeError { limit }` |
| CBOR nesting depth | 100 | `CborDepthError { limit }` |
| CBOR decoded items (`maxItems`, map keys included) | 262,144 | `CborItemLimitError { limit }` |
| Encoded output | 1 MiB (1,048,576 chars) | `SizeLimitError { limit: "encoded" }` |

Pasted-string normalisation (decided 2026-09-13, M1-03T): the size cap is
checked on the raw pasted string; then leading and trailing whitespace is
trimmed and internal ASCII whitespace (space, tab, CR, LF) is removed from
the Base64 body, because players paste wrapped strings. Any other character
outside the standard alphabet, or missing `=` padding, is a
`MalformedExportError`. GSE's own decoder skips non-alphabet bytes; we are
stricter on purpose so a corrupted paste fails loudly.

### Decode rules (decided 2026-09-13, from the M1-02T and M1-03T security reviews)

**Input and prefix.** Trim is ASCII whitespace only (space, tab, CR, LF, FF,
VT): a leading BOM, U+00A0 or U+200B is not stripped and makes the input
malformed. Whitespace inside the body is removed *before* the protected-content
check, so `!GSE3! +…` is protected content. A prefix matches
`^!GSE[0-9A-Za-z]{1,3}!`; anything else starting with `!` is malformed and is
never routed to the legacy decoder. `UnknownPrefixError.prefix` is at most
8 characters and error messages are under 200 characters, so attacker text is
never echoed at length.

**Base64.** Standard alphabet, `=` padding required, padding bits must be zero
(RFC 4648 §3.5), nothing after the padding; any violation is
`MalformedExportError`.

**DEFLATE.** Exactly one raw DEFLATE stream (no zlib or gzip header) with no
bytes after its final block and no second stream. The 4 MiB inflated cap is
enforced while inflating, never after full allocation. Any DEFLATE failure is
`MalformedExportError`.

**CBOR.** Exactly one top-level item, no trailing bytes. At most 262,144
decoded items per input (`maxItems`, counting map keys; `CborItemLimitError`).
Integers outside the JavaScript safe-integer range are rejected. Map keys are
integers or strings only; duplicate keys (the same Lua key, including the same
integer in different widths or equal byte and text strings) are rejected.
Indefinite lengths, tags, `undefined`, simple values and reserved additional
information 28–30 are rejected. Size and item options must be positive
integers (`TypeError`). `Infinity` is not a valid option value. A declared
length or count is checked against the bytes remaining and against
`maxItems`; either check may run first, so a huge declared count may fail as
`CborDecodeError`, `CborSizeError` or `CborItemLimitError` (decided 2026-09-14,
M1-02T security re-review).

**Protected content and nesting.** A `!GSE3!+` string anywhere in a decoded
Collection payload is `ProtectedContentError`; nested export strings are kept
as strings, never decoded recursively. Whether a plain `!GSE3!` export whose
`MetaData.noExport` is Lua-truthy is refused on import is an **owner decision,
pending** (protected content, AGENTS.md stop-and-ask).

**Legacy decode rules (decided 2026-09-14, M1-04T security review).** The
legacy path obeys the same bounds as `!GSE3!`. Raw input over 1,048,576
characters is refused before 6-bit decoding. Input beginning with `!` is
refused by `decodeLegacy` itself. The 6-bit alphabet is strict after the
whitespace normalisation above: a character outside it, a length of 1 mod 4,
or non-zero leftover bits is refused. Store, LZW and Huffman decompression
enforce a default 4 MiB output cap while decoding, never after allocation; a
Huffman header that declares more is refused before any output, and
`maxOutputBytes` must be a positive integer (`TypeError`). LZW accepts only a
code already in the dictionary or equal to the next index; any other code, a
truncated code, or a zero-length Huffman code is a typed `LegacyDecodeError`.
AceSerializer nesting is capped at depth 100 and at 262,144 items, counted as
in CBOR (every key, value and table is one item). `^N` accepts only finite
decimal numbers, with integers inside the safe-integer range; `^F<m>^f<e>` is
supported and must be finite. `^S` escapes follow AceSerializer-3.0@88e0a173
exactly, and an escape outside its table or producing a code outside
0 to 127 is refused. Duplicate table keys, after numeric normalisation (`0` and
`-0`, `1` and `1.0`), and tables used as keys are refused. Error messages stay
under 200 characters. `^N` in exponent form is refused when its value is an integer outside the
safe-integer range (`^N1e+20`); a finite non-integer is accepted. A lone
trailing `~` in `^S` is an escape outside the table and is refused
(decided 2026-09-14, M1-04T round 2). Not yet decided, and left to M1-04
with a citation to GSE's own upgrade code: whether a GSE 3.2.27 record's
`Macros` becomes `Versions` on conversion, where the record name goes, and
whether conversion reports findings beyond ADR-0011's. Also decided 2026-09-14 (M1-04T round-2 reviews):
- A `^F` value that is an integer outside the safe-integer range is refused,
  like `^N`, because such a value could never be re-exported.
- `decodeLegacy` refuses a payload that is not exactly one table.
- The first LZW code must be a literal byte below 256.
- In a table converted to a modelled object, a numeric key and a string key
  naming the same field, or a boolean key, are refused.
- Conversion never drops a table entry silently. An `Actions` array or an
  If-branch (`[1]`/`[2]`) with a key gap or a string key is refused as a
  `LegacyDecodeError`. A `Versions` record may be **sparse** (§2 —
  `{1,3}` → `{"1","3"}` is legal, not a gap); a non-integer or `__proto__`
  `Versions` key is still refused. (Corrected 2026-09-15, M1-04 review: the
  earlier wording refused a `Versions` key gap, contradicting §2's
  sparse-legal `Versions`.)
- `conversionHint` stays under 200 characters. The Ace layer returns `Map`s, so `__proto__`,
`constructor` and `prototype` are ordinary entries there; ADR-0011 applies when
a legacy value becomes the GSE model (`W_PROTO_KEY_DROPPED` at the §9 path, and
`E_RESERVED_NAME` for a record named `__proto__`, including GSE2 records at
`decodeLegacy`).

**Collection envelope (decided 2026-09-14, M1-03T security review).** A
`__proto__` key on the Collection `{type, payload}` envelope, which is outside
the decoded value, is dropped and reported as `W_PROTO_KEY_DROPPED` at path
`$envelope.__proto__`.

**Result shape.** `decode()` returns `{ kind, value, findings }`; ADR-0011
warnings (`W_PROTO_KEY_DROPPED`) and other decode-time findings travel in
`findings`, never silently. **Finding paths (decided 2026-09-14, M1-01T/M1-03T):**
a model finding (from `parseWithFindings` or `decode()`) carries `path`: the
JSON property path into the decoded value, object keys verbatim, array indices
0-based, dot-separated, root `""` (e.g. `Versions.1.KeyPress.0.__proto__`,
where `1` is the `Versions` key). `blockPath` is reserved for GSE block paths
(1-based, as the validator and compiler use them) and is not used for model
findings.

**Prefix case.** `!gse3!` (any case other than the grammar) is
`MalformedExportError`, not `UnknownPrefixError`: only strings matching
`^!GSE[0-9A-Za-z]{1,3}!` are candidate prefixes. A `Versions` key that is not a
canonical integer, including `__proto__`, is `MalformedExportError`.

**Encoder.** `encode()` refuses (`ProtectedContentError`) any `!GSE3!+` string
anywhere in the model and any Collection member whose `MetaData.noExport` is
Lua-truthy; drops `Checksum` at every level; refuses output longer than
1,048,576 characters (`SizeLimitError { limit: "encoded" }`) so every emitted
export decodes. `-0` encodes as `f9 80 00`; lone surrogates, sparse arrays,
`undefined`, `bigint`, plain objects in Map positions and non-integer or
non-string Map keys are `CborError`. The encoder never writes what the decoder refuses: integers
outside the safe-integer range (including `2**53`) are `CborError`, and the
encoder enforces the same 262,144-item cap (`CborItemLimitError`).

Real exports are kilobytes (Discord caps a paste at 2,000–4,000 characters);
the limits exist to stop a hostile string, not to constrain addon packs.
- The legacy 6-bit alphabet ordering for `(` and `)` (indices 62, 63) —
  confirm against a real pre-3.2.28 string.

## 10. Addon-pack / plugin distribution format (M7-03)

Citations are to the GSE clone at commit `942d1377` (2026-09-12, current
`master` HEAD; the same commit `docs/DATA_SOURCES.md` records for the licence
check). A distributable pack is an **ordinary WoW addon** — a `.toc` plus one
`.lua` — that hands GSE a list of `!GSE3!` strings on load. GSE re-imports them
through the same code path as a pasted string, so nothing new about the wire
format is involved; only the *registration entry point* is.

### 10.1 The registration API (the load-bearing mechanism)

- **`GSE.RegisterAddon(name, version, sequencenames, sequencetable)`** —
  **source** `GSE/API/Plugins.lua:25-59`. Records the pack under
  `GSE.AddInPacks[name]` / `GSEOptions.AddInPacks[name]`, and on **first load
  or a version change** calls `GSE.LoadPluginSequences(sequencetable)`.
- **`GSE.LoadPluginSequences(sequencetable)`** — **source**
  `GSE/API/Plugins.lua:64-69`: `for _, seq in pairs(sequencetable) do
  GSE.ImportSerialisedSequence(seq, false) end` then
  `GSE.PerformReloadSequences()`. So `sequencetable` is an **array of import
  strings** (or decoded tables); each element is imported individually.
- **`GSE.ImportSerialisedSequence(importstring, …)`** — **source**
  `GSE_Utils/Utils.lua:501-730`. Decodes the string and routes it by shape:
  a Variable export (`objectType == "VARIABLE"`), a Macro export
  (`objectType == "MACRO"`), a `COLLECTION` payload (imports its
  `Sequences`/`Variables`/`Macros` members, each of which may itself be a
  `!GSE3!` string), or a bare Sequence. So a single `sequencetable` of plain
  `!GSE3!` strings carries every kind `@gse/core` emits — sequence, collection,
  variable, macro (variables/macros carry `objectType`, stamped by our encoder,
  `packages/gse-core/src/codec/gse3.ts`).
- **`_G.GSE` is a deliberate public proxy** exposing exactly `RegisterAddon`,
  `GetSequenceNamesFromLibrary` and `isEmpty` "so … other addons … call
  `GSE.RegisterAddon(...)` … to register their bundled sequence packs"
  — **source** `GSE/API/Plugins.lua:188-219`. Writes to the proxy are dropped
  and its metatable is locked; it is the sanctioned third-party contract
  surface, not a leak.
- **`sequencenames`** is a plain array of display names, mirroring
  `GSE.GetSequenceNamesFromLibrary(library)` (**source**
  `GSE/API/Storage.lua:2268-2274`, `table.insert` per key).

### 10.2 The `.toc`

- **`## Dependencies: GSE`** guarantees the GSE addon — and therefore the
  `_G.GSE` proxy set in `Plugins.lua` — loads before the pack's Lua runs. The
  GSE addon folder is `GSE` (**source** `GSE/GSE.toc`).
- **`## Interface: <n>`** targets the client build; retail 12.1.0 is `120100`
  (**source** `GSE/GSE.toc:1`, which lists `120100` among its interfaces). The
  generator derives `major*10000 + minor*100 + patch` from the game version.
- The generated pack is `GSE_Architect/…` files under a sanitised folder name;
  the reference generator is `apps/web/lib/addon-pack/`.

### 10.3 What may and may not go in a pack

- **Only non-protected `!GSE3!`.** Every embedded string is produced by
  `@gse/core`'s `encode()`, which emits `!GSE3!` (never `!GSE3!+`), never a
  `Checksum`, never a legacy string, and throws `ProtectedContentError` for a
  `!GSE3!+` string or a Lua-truthy `noExport` anywhere (§9 "Encoder"). A
  protected creation is refused from the pack (AGENTS.md stop-and-ask).
- On import, a pack's checksum-less sequences read as `checksum ==
  "no_checksum"` in `GSE.GetPluginSequenceStatus` (**source**
  `GSE/API/Plugins.lua:131-186`) — expected for tool-built content and
  imported all the same; we never fabricate a `Checksum` we cannot compute
  off-client.

### 10.4 Not the "GSE Companion"

The **"GSE Companion"** named throughout the source (`GSE.CompanionMarkImported`,
`GSERepackQueue`, the incoming-queue dialog in `GSE_GUI/Import.lua`) is a
separate desktop **sync bridge to gse.tools** for sealed (`!GSE3!+`) content and
server-side records — **source** `GSE/API/Storage.lua:107-160`. It is *not* a
file format we generate, and it is squarely in AGENTS.md's stop-and-ask zone
(gse.tools accounts, sync, sealed content). The addon-pack path deliberately
uses the public `RegisterAddon` plugin API instead, which needs no account and
no server.
