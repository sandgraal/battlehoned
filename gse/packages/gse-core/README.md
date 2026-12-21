# `@gse/core`

The load-bearing package: schema, codec, compiler, validator, analysis.
Pure TypeScript — no React, no DOM, no Node-only API outside `codec/`
adapters, no network. Everything that reaches a copy button in the app goes
through `encode()` and `validate()` here.

Format authority is the GSE addon source, cited by file and line in
`docs/GSE_FORMAT.md`. When this package and that document disagree with the
source, the source wins and the document gets a dated correction.

## Status

M0-02 ships the schemas and the public API surface. An entry point whose
ticket has not landed throws `NotImplementedError` naming it:

| Export             | Ticket           |
| ------------------ | ---------------- |
| `decode`           | M1-03 (shipped)  |
| `encode`           | M1-03 (shipped)  |
| `compile`          | M1-05 (shipped)  |
| `simulate`         | M1-05            |
| `validate`         | M1-06 (shipped)  |
| `scanDependencies` | M1-07 (shipped)  |
| `contentHash`      | M1-07 (shipped)  |
| `buildCollection`  | M1-08 (shipped)  |

`scripts/inspect.ts <file>` (M1-08) prints the summary `/fixture` records —
kind, GSE version, spec, block types, step functions — by decoding the file
with this package: `pnpm --filter @gse/core exec tsx scripts/inspect.ts <file>`.
It refuses `!GSE3!+` (protected content) and unknown `!GSE…!` prefixes with a
non-zero exit.

The `!GSE3!` codec is `src/codec/`: `cbor.ts` (M1-02), `base64.ts`,
`deflate.ts` (pako, driven through its low-level `zlibInflate` so the 4 MiB
inflate cap is enforced while inflating), `wire.ts` (CBOR `Map`s ↔ plain
objects, the `docs/GSE_FORMAT.md` §8 array normalisation, integer keys at the
documented positions) and `gse3.ts` (the envelope, prefix grammar, size caps,
kind dispatch and the export-managed fields). A no-prefix string goes to
`src/codec/legacy/` (M1-04); a `legacy-gse3` result is normalised and parsed
with `SequenceSchema` like any other sequence, a `legacy-gse2` result is
refused with its conversion hint.

## Layout

```
src/schema/      Zod schemas for every GSE3 object (this milestone)
src/codec/       CBOR · raw DEFLATE · base64 · !GSE3! envelope · legacy (M1-03, M1-04)
src/compiler/    processAction mirror, step math                     (M1-05)
src/validator/   the E_… / W_… rule catalogue                        (M1-06)
src/analysis/    click simulator, export length                      (M1-05)
src/translate/   SpellResolver interface, implemented by @gse/wow-data
fixtures/        real GSE export strings, one per file, with provenance
tests/           unit and round-trip tests
tests/review/    reviewer probes (see tests/review/README.md)
```

## Design note: integer-keyed maps

`Versions`, Loop children and If branches are CBOR **unsigned-integer** map
keys (`docs/GSE_FORMAT.md` §2, §2.3). A string key there produces a table GSE
accepts and then renders as an empty sequence, so integer-ness is a hard
invariant (`AGENTS.md`).

`docs/IMPLEMENTATION_PLAN.md` §6 asked for `Map<number, …>`. **This package
deviates on purpose and uses a record keyed by the canonical decimal spelling
of the integer** (`"1"`, `"10"`; `IntegerKeySchema` refuses `"01"`, `"1.5"`,
`"+1"`). Accepted by the conductor on 2026-09-13; §6 records the decision.
The reasons:

- A Loop block is a single CBOR map that mixes integer children with string
  config (`Type`, `Repeat`, `StepFunction`). A `Map` would have to split that
  into two objects, and splitting it makes "preserve every unknown key
  verbatim" harder to guarantee, not easier.
- The model has to survive `structuredClone` and `JSON.stringify`: it is
  stored in IndexedDB (M2), in Postgres (M6), and handed to and from a model
  as JSON (M5). A `Map` survives the first and neither of the other two.
- Zod's loose objects give unknown-key preservation for free on records.

The conversion is explicit and lives at the codec boundary:

```ts
import { toIntegerKeyMap, fromIntegerKeyMap, integerKeys } from "@gse/core";

toIntegerKeyMap(sequence.Versions); // Map<number, Version> — what the encoder writes
fromIntegerKeyMap(decodedMap); // Record<"1" | "3", Version> — what the decoder returns
integerKeys(loopBlock); // [1, 2, 3] — a Loop block's children, ascending, may be sparse
```

The guarantee that this is lossless is not the type system's job: it is the
byte-level round-trip test over real fixtures (M1-03), which decodes, encodes
and compares bytes. **Do not weaken that test.**

## Design note: unknown vocabularies round-trip, they do not reject

A GSE release that adds a block type, a secure-button `type` or a step
function must not cost a player their sequence on patch day. `AGENTS.md` makes
this a hard invariant ("unknown fields are preserved, not dropped") and makes
"our decoder rejects a string the game produced" a stop-and-ask. So the schema
is deliberately open where the vocabulary is:

| Concept              | Schema accepts | Closed list                     | Guard                      | Validator rule            |
| -------------------- | -------------- | ------------------------------- | -------------------------- | ------------------------- |
| Block `Type`         | any string     | `BLOCK_TYPES` (6)               | `isKnownBlockType`         | `W_UNKNOWN_BLOCK_TYPE`    |
| Secure button `type` | any string     | `SECURE_BUTTON_TYPES` (5)       | `isKnownSecureButtonType`  | `W_UNKNOWN_SECURE_TYPE`   |
| `StepFunction`       | any string     | `STEP_FUNCTIONS` (4)            | `isKnownStepFunction`      | `W_UNKNOWN_STEP_FUNCTION` |

`BlockSchema` dispatches on `Type`: one of the six documented kinds is parsed
by `KnownBlockSchema` (a discriminated union), anything else by
`UnknownBlockSchema`, a loose passthrough. The dispatch is explicit rather
than a `z.union` so a malformed known block reports its own schema's issue at
the offending field (`Clicks`, `1.Clicks`) and never a union-level complaint
about a `Type` that was valid: an `If` block missing its true branch fails
with `1`, rather than sliding through as an "unknown" block and losing its
error. A Loop block is rebuilt from its parsed children, so the model never
holds a reference into the caller's input.

## Design note: `__proto__` is dropped visibly, never carried (ADR-0011)

`parseWithFindings(schema, input)` is the seam every import goes through. It
deep-copies the input into ordinary objects first — dropping an own
`__proto__` key at any depth and reporting each as `W_PROTO_KEY_DROPPED` with
its dotted path — and parses the copy. A Collection member named `__proto__`
is refused with `ReservedNameError` (`E_RESERVED_NAME`); `constructor` and
`prototype` are names GSE lets a player use and are carried as own data
properties. A `Versions` key that is not a canonical integer, `__proto__`
included, is refused at `Versions.<key>`.

Copy or update a model only through `cloneModel` and `mergeModel`. Both build
objects with `Object.fromEntries`, never assign through a prototype chain, and
are graded against the `__proto__` and `constructor.prototype` payloads; a
hand-written recursive copy that assigns keys by bracket pollutes
`Object.prototype` through a kept `constructor` member (M1-09 lints for it).

TypeScript cannot express "a string that is not one of these six", so
narrowing a `GseBlock` on `Type` leaves `UnknownBlock` in the union. The
runtime schema does discriminate; use `isKnownBlockType` where the distinction
matters. Editor pickers and the validator use the closed lists.

`SECURE_BUTTON_TYPES` is `macro | spell | item | pet | toy`. `click` is **not**
in it: `docs/GSE_FORMAT.md` §2.4 defines `{type="click"}` as the no-op step the
compiler emits when expanding a Pause, and §2.3 lists only the five as
author-settable. An import carrying `type="click"` still round-trips like any
other unknown value.

## Rules that apply to every change here

- Emit only `!GSE3!`. Never `!GSE3!+` (a DRM envelope), never a `Checksum`,
  never a legacy string.
- `Type` (block kind) and `type` (secure-button kind) are different keys;
  neither is ever case-normalised.
- `KeyPress` and `KeyRelease` are inert GSE2 carry-over. Model them so a round
  trip is lossless; never compile them.
- Unknown keys are preserved and re-emitted. Every schema is loose.
- Real fixtures only. Off-client strings are labelled `synthetic` and are never
  the only evidence for a wire-format claim.
- `make test-core` is green before you push. Graders for this package are
  written by `test-writer`; if one looks wrong, report it, do not edit it.
