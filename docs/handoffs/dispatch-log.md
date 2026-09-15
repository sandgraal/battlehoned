# Dispatch log

One row per completed agent dispatch, appended by the conductor from the
`Agent` result's usage block (`subagent_tokens`, `tool_uses`, `duration_ms`)
and the agent's report. This is the evidence behind the routing table in the
`/conduct` skill: whether `fable` at `xhigh` beats `opus` at `xhigh` per
completed ticket, whether a reviewer earns its cost, whether an effort level
should move. Rows are committed in the end-of-session `docs(backlog)` PR.

Columns: date (UTC), ticket, agent, model/effort, tokens (k), tool uses,
minutes, outcome (`CLEAN`, `FINDINGS(n)`, `MERGED`, `BLOCKED`, `round n`),
note (why escalated, what went wrong, or `-`).

| date | ticket | agent | model/effort | tokens k | tools | min | outcome | note |
|---|---|---|---|---|---|---|---|---|
| 2026-09-10 | research | Explore (GSE format) | opus/default | 298 | 105 | 15 | done | cloned the GSE repo; source-cited docs/GSE_FORMAT.md |
| 2026-09-10 | research | Explore (macro conventions) | opus/default | 168 | 85 | 12 | done | docs/MACRO_CONVENTIONS.md seed |
| 2026-09-10 | research | Explore (data sources) | opus/default | - | - | - | BLOCKED | weekly Opus limit; became M3-00 |
| 2026-09-13 | M0-02 | implementer (general-purpose) | opus/default | 333 | 68 | 59 | MERGED #5 | 2 fix rounds; custom agent types unregistered in the creating session |
| 2026-09-13 | M0-02 | code-reviewer (general-purpose) | opus/default | 281 | 123 | 20 | FINDINGS(8) → FINDINGS(4) polish | probes found no defect; turbo cache replay + closed-vocabulary rejection were the real findings |
| 2026-09-13 | M0-02 | domain-reviewer (general-purpose) | sonnet/default | 176 | 29 | 3 | FINDINGS(1) | `"click"` in SECURE_BUTTON_TYPES |
| 2026-09-13 | M0-02 | pr-shepherd (general-purpose) | sonnet/default | 105 | 17 | 2 | MERGED | - |
| 2026-09-13 | M0-05 | implementer (general-purpose) | sonnet/default | 208 | 63 | 10 | MERGED #2 | WebFetch summariser fabricated a quote; retagged all gse.tools cells |
| 2026-09-13 | M0-05 | code+domain reviewer (general-purpose) | sonnet/default | 173 | 89 | 17 | FINDINGS(4) → CLEAN | caught the fabricated quote by re-fetching |
| 2026-09-13 | M0-05 | pr-shepherd (general-purpose) | sonnet/default | 106 | 19 | 2 | MERGED | used `gh api -X DELETE` across a newline; guard bypass fixed in #3 |
| 2026-09-13 | M3-00 | implementer (general-purpose) | sonnet/default | 301 | 172 | 25 | MERGED #4 | downloaded 7 DB2 tables; recipe validated on spec 70 |
| 2026-09-13 | M3-00 | code+domain reviewer (general-purpose) | sonnet/default | 192 | 74 | 11 | FINDINGS(2) → CLEAN | cross-checked spec 72 as asked |
| 2026-09-13 | M3-00 | pr-shepherd (general-purpose) | sonnet/default | 105 | 13 | 2 | MERGED | - |
| 2026-09-13 | harness | probe (general-purpose) ×2 | haiku/default | 140 | 15 | 1 | done | proved hooks fire for foreground and background subagents |
| 2026-09-13 | M0-06 | implementer (general-purpose) | opus/default | 131+ | 51+ | 6+ | round 1 interrupted | session Opus limit mid fix-round; owner finished and merged #10 |
| 2026-09-13 | M0-06 | code+security reviewer (general-purpose) | opus/default | 171 | 74 | 11 | FINDINGS(4) | `enablement: true` needs a non-GITHUB_TOKEN; `.nojekyll` not shipped (M0-07) |

<!-- session gse-architect-47 (5fc6e4ad), 2026-09-14 to 2026-09-15. Tokens are "out / in" in thousands. Merged this session: M1-01/02/03/04/05/06/07/09, M3-01, M3-03F, M5-01 (11). Two fix rounds (M3-01 CI lint from the M1-09 rule; M1-05 Random-Loop DoS) and one defective-grader correction (M1-03 H1). Three usage-limit interruptions; agents resumed with context. -->
| 2026-09-14 | M1-01 | implementer | fable-5-1 | 47 out / 3586 in | 63 | 14 | PUSHED | schema+lossless, load-bearing critical path; graders already on main (#14) |
| 2026-09-14 | M1-09 | implementer | opus-4-8 | 33 out / 2141 in | 37 | 11 | PUSHED | eslint proto-pollution rules |
| 2026-09-14 | M3-01 | implementer | opus-4-8 | 90 out / 14927 in | 110 | 31 | PUSHED | wago pipeline; later lint fix round |
| 2026-09-14 | M3-03F | implementer | opus-4-8 | 30 out / 3676 in | 39 | 12 | PUSHED | - |
| 2026-09-14 | M5-01 | implementer | opus-4-8 | 57 out / 4452 in | 70 | 17 | PUSHED | AI route foundation |
| 2026-09-14 | M1-09 | code-reviewer | opus-4-8 | 9 out / 890 in | 24 | 3 | CLEAN | - |
| 2026-09-14 | M3-03F | code-reviewer | opus-4-8 | 14 out / 737 in | 22 | 4 | CLEAN | - |
| 2026-09-14 | M3-03F | domain-reviewer | opus-4-8 | 8 out / 419 in | 13 | 2 | CLEAN | - |
| 2026-09-14 | M1-01 | code-reviewer | fable-5-1 | 33 out / 2291 in | 36 | 6 | CLEAN | verified ADR-0011 hardening probes + grader integrity |
| 2026-09-14 | M1-09 | pr-shepherd | sonnet-5 | 3 out / 255 in | 7 | 1 | MERGED #51 | - |
| 2026-09-14 | M3-03F | pr-shepherd | sonnet-5 | 3 out / 257 in | 7 | 1 | MERGED #52 | - |
| 2026-09-14 | M5-01 | code-reviewer | opus-4-8 | 9 out / 919 in | 27 | 3 | CLEAN | - |
| 2026-09-14 | M5-01 | security-reviewer | opus-4-8 | 11 out / 799 in | 21 | 3 | CLEAN | secret/PII trace clean |
| 2026-09-14 | M1-01 | pr-shepherd | sonnet-5 | 4 out / 301 in | 8 | 1 | MERGED #53 | unblocked M1-02/04/05 |
| 2026-09-14 | M5-01 | pr-shepherd | sonnet-5 | 4 out / 262 in | 7 | 1 | MERGED #54 | - |
| 2026-09-14 | M1-02 | implementer | fable-5-1 | 48 out / 3299 in | 44 | 11 | PUSHED | CBOR codec |
| 2026-09-14 | M1-05 | implementer | fable-5-1 | 64 out / 6548 in | 65 | 30 | PUSHED | compiler; later DoS fix round |
| 2026-09-14 | M1-07 | test-writer | opus-4-8 | 41 out / 2917 in | 48 | 9 | PUSHED | resolver graders (no pre-merged T ticket) |
| 2026-09-14 | M3-01 | code-reviewer | opus-4-8 | 13 out / 1304 in | 26 | 3 | FINDINGS(1) | CI lint blocker: M1-09 rule fired on the generator; fixed by rebase + Object.fromEntries |
| 2026-09-14 | M3-01 | domain-reviewer | opus-4-8 | 18 out / 1811 in | 30 | 5 | CLEAN | confirmed SkillLine×SkillRaceClassInfo kit derivation correct |
| 2026-09-14 | M1-04 | implementer | fable-5-1 | 120 out / 11593 in | 82 | 25 | PUSHED | legacy decoder (L) |
| 2026-09-14 | M3-01 | pr-shepherd | sonnet-5 | 6 out / 504 in | 14 | 1 | MERGED #55 | - |
| 2026-09-14 | M1-07 | implementer | opus-4-8 | 47 out / 5438 in | 67 | 12 | PUSHED | built on the test-writer graders; conductor rulings on knownAt/dedupe/traversal |
| 2026-09-14 | M1-02 | code-reviewer | fable-5-1 | 30 out / 1424 in | 35 | 6 | CLEAN | 300k-input fuzz, no escapes |
| 2026-09-14 | M1-02 | security-reviewer | opus-4-8 | 18 out / 885 in | 20 | 4 | CLEAN | dup-key non-quadratic, caps enforced |
| 2026-09-14 | M1-05 | code-reviewer | fable-5-1 | 31 out / 2467 in | 43 | 11 | CLEAN | filed the Random-Loop DoS blocker; re-verified CLEAN after fix |
| 2026-09-14 | M1-02 | pr-shepherd | sonnet-5 | 2 out / 186 in | 5 | 1 | MERGED #56 | - |
| 2026-09-14 | M1-07 | code-reviewer | opus-4-8 | 19 out / 1957 in | 39 | 5 | CLEAN | probed full-tree dep traversal; SHA-256 vs RFC vectors |
| 2026-09-15 | M1-07 | pr-shepherd | sonnet-5 | 6 out / 827 in | 21 | 2 | MERGED #58 | unblocked M1-03/M3-02 |
| 2026-09-15 | M1-03 | implementer | fable-5-1 | 130 out / 15149 in | 137 | 34 | PUSHED | keystone !GSE3! codec; flagged defective H1 grader (BLOCKED); wired legacy route after M1-04 |
| 2026-09-15 | M1-05 | pr-shepherd | sonnet-5 | 10 out / 1651 in | 32 | 5 | MERGED #57 | rebased over M1-07 |
| 2026-09-15 | M1-04 | code-reviewer | fable-5-1 | 31 out / 1921 in | 42 | 7 | CLEAN | verified Macros→Versions + sparse-Versions rulings vs source |
| 2026-09-15 | M1-04 | security-reviewer | opus-4-8 | 30 out / 3278 in | 49 | 9 | CLEAN | LZW/Huffman zip-bomb bounded |
| 2026-09-15 | M1-06 | implementer | fable-5-1 | 89 out / 6788 in | 77 | 27 | PUSHED | validator catalogue; NUL-byte sink.ts fixed pre-merge |
| 2026-09-15 | M1-04 | pr-shepherd | sonnet-5 | 4 out / 300 in | 8 | 1 | MERGED #59 | real-fixture criterion deferred to M0-04 (it.todo) |
| 2026-09-15 | M1-06 | code-reviewer | fable-5-1 | 28 out / 1918 in | 44 | 6 | CLEAN | caught literal NUL hiding sink.ts from diffs |
| 2026-09-15 | M1-06 | domain-reviewer | opus-4-8 | 18 out / 569 in | 13 | 5 | CLEAN | all anti-patterns caught; combat-state honest |
| 2026-09-15 | M1-03 | test-writer | fable-5-1 | 11 out / 1056 in | 26 | 3 | PUSHED | corrected the defective H1 grader (f8→f0 to avoid !GSE3!+) |
| 2026-09-15 | M1-06 | pr-shepherd | sonnet-5 | 4 out / 305 in | 8 | 1 | MERGED #60 | - |
| 2026-09-15 | M1-03 | code-reviewer | opus-4-8 | 26 out / 3761 in | 56 | 7 | CLEAN | byte-level integer keys; legacy route probe-verified |
| 2026-09-15 | M1-03 | security-reviewer | opus-4-8 | 48 out / 3188 in | 40 | 9 | CLEAN | DEFLATE zip-bomb bounded; pako pinned |
| 2026-09-15 | M1-03 | pr-shepherd | sonnet-5 | 10 out / 1601 in | 36 | 5 | MERGED #61 | rebased over M1-06; completes the M1 codec chain |
