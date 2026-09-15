# AI route replay fixtures

Recorded-shape Anthropic Messages API responses that `lib/ai/*.test.ts`
replay through the injected transport (`test-support.ts`). No test under
`apps/web` reaches the network (AGENTS.md: record, replay).

| File                  | Kind      | Recorded   | What it proves                                                                                           |
| --------------------- | --------- | ---------- | -------------------------------------------------------------------------------------------------------- |
| `explain-ret-90.json` | synthetic | 2026-09-15 | Explain: three turns with `lookup_spell`, `validate_sequence`, `compile_version`, honest closing prose   |
| `refine-ret-90.json`  | synthetic | 2026-09-15 | Refine: one `propose_revision` (swap of the first two Priority lines of version 1), validated, not applied |
| `hostile-refine.json` | synthetic | 2026-09-15 | Refine: injection-shaped and malformed tool arguments, unknown tool, combat-state claims in prose          |

Provenance: every file carries a `provenance` block. All three are
`synthetic` — hand-written by the M5-02 implementer in the
`anthropic-version: 2023-06-01` response shape, because M5-01 shipped no
Anthropic recording harness and a live call is not allowed from tests. What
grounds them is the request side: `request.sequence` is the real M4-02
`generateBundle` output for Retribution (spec 70) at level 90 against
`templates/70.json` @ 12.1.0, and `handler.test.ts` asserts it still equals
the live generator output. If the template changes, that assertion fails and
the fixtures are regenerated, not patched.

Never edit a committed fixture's turns; add a new file.
