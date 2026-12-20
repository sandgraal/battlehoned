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
| `draft-ret-12.1.0.json`       | synthetic | 2026-09-16 | Draft (M5-05): a first `propose_template` naming a talent-tree spell the 12.1.0 data does not carry and a learn level it contradicts, refused as data; a resubmission from the request's spell table only, grounded, validated at levels 10/30/90, every line verify-flagged with a citation; honest closing prose |
| `hostile-draft.json`          | synthetic | 2026-09-16 | Draft (M5-05): malformed and injection-shaped `propose_template` arguments, `run_shell`, `propose_revision` and `report_critique` on the draft route, a path-shaped spell id, a draft with a fabricated id, another class's spell and contradicted unlocks (refused whole), a grounded draft with a `/run` Repeat line the validator refuses, combat-state claims in citations and prose |
| `revise-ret-30.json`          | synthetic | 2026-09-16 | Revise (M5-04): a level-30 in-game report ("nothing happened at click 5") against the level-90 bundle; one `simulate_version` of the candidate and a `lookup_spell`, then one `propose_revision` reducing version 1 to the three learned spells, validated, not applied; honest closing prose |
| `hostile-revise.json`         | synthetic | 2026-09-16 | Revise (M5-04): a DRM-envelope revision, `simulate_version` with an absurd click count, a path as a sequence and an injection-shaped version key, `run_shell`, `report_critique` on the revise route; a revision adding a combat-state claim to `MetaData.Help` (refused), a `/run` revision with an own `__proto__` key (invalid at the validator), a revision adding `/castsequence` to a level-30 body (refused by the loop gate, though the validator alone passes it); claims in rationales and prose |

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

The two revise fixtures (M5-04) carry the same real bundle with a level-30
in-game report. What grounds them is `@gse/core`'s `compile()` + `simulate()`:
`revise-handler.test.ts` and `revise.test.ts` read the dormant lines and the
reported click from the live simulator at level 30 and assert the route's
grounding, the prompt trace and the `simulate_version` tool results equal it;
the proposal is re-validated and re-walked live (no dormant line remains). If
the generator, the validator or the simulator changes, those assertions fail
and the fixtures are regenerated, not patched.

The two draft fixtures (M5-05) carry no sequence: the request names a spec
(Retribution, 70) and the model's `propose_template` arguments are the only
content. What grounds them is `@gse/wow-data`: `draft.test.ts` and
`draft-handler.test.ts` check every id and unlock in the resulting draft
against the live resolver (`knownAt` at the level and the level below), parse
the template with the live `ShippableTemplateSchema`, and regenerate the
bundle with the live M4-02 generator. The ids the first attempt is refused for
(Wake of Ashes 255937, Templar's Verdict at 12) are refused by the data, not
by the fixture. If the data changes, those assertions fail and the fixtures
are regenerated, not patched.

Never edit a committed fixture's turns; add a new file.
