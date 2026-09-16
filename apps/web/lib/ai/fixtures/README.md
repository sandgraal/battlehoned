# AI route replay fixtures

Recorded-shape Anthropic Messages API responses that `lib/ai/*.test.ts`
replay through the injected transport (`test-support.ts`). No test under
`apps/web` reaches the network (AGENTS.md: record, replay).

| File                          | Kind      | Recorded   | What it proves                                                                                                                                                                                                                                        |
| ----------------------------- | --------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `explain-ret-90.json`         | synthetic | 2026-09-15 | Explain: three turns with `lookup_spell`, `validate_sequence`, `compile_version`, honest closing prose                                                                                                                                                |
| `refine-ret-90.json`          | synthetic | 2026-09-15 | Refine: one `propose_revision` (swap of the first two Priority lines of version 1), validated, not applied                                                                                                                                            |
| `hostile-refine.json`         | synthetic | 2026-09-15 | Refine: injection-shaped and malformed tool arguments, unknown tool, combat-state claims in prose                                                                                                                                                     |
| `critique-flawed-ret-90.json` | synthetic | 2026-09-16 | Critique (M5-03): a first `report_critique` with two entries the validator did not raise (one fabricated rule, one outside the catalogue) refused as data, a clean resubmission grounded on all five real findings, honest closing prose              |
| `hostile-critique.json`       | synthetic | 2026-09-16 | Critique (M5-03): malformed and injection-shaped `report_critique` arguments, a fabricated rule, a wrong location, a rule outside the catalogue, `run_shell`, `propose_revision` on the critique route, combat-state claims in explanations and prose |

Provenance: every file carries a `provenance` block. All are `synthetic` —
hand-written by the M5-02 and M5-03 implementers in the
`anthropic-version: 2023-06-01` response shape, because M5-01 shipped no
Anthropic recording harness and a live call is not allowed from tests. What
grounds them is the request side: `request.sequence` is the real M4-02
`generateBundle` output for Retribution (spec 70) at level 90 against
`templates/70.json` @ 12.1.0, and `handler.test.ts` asserts it still equals
the live generator output. The two critique fixtures carry that bundle with
five deliberate flaws appended to version 1 (`test-support.ts`
`flawedRetSequence`); the test rebuilds it from the live generator and reads
the expected findings from the live `@gse/core` validator, so the rule ids
the fixture explains are the validator's, not the fixture author's. If the
template or the validator changes, that assertion fails and the fixtures are
regenerated, not patched.

Never edit a committed fixture's turns; add a new file.
