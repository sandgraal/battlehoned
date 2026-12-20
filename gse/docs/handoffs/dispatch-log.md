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
| 2026-09-15 | M1-08 | test-writer | fable-5-1 | 58 out / 4081 in | 64 | 13 | PUSHED | - |
| 2026-09-15 | M2-01 | implementer | opus-4-8 | 45 out / 5144 in | 68 | 11 | PUSHED | - |
| 2026-09-15 | M3-02 | implementer | opus-4-8 | 30 out / 3235 in | 50 | 9 | PUSHED | - |
| 2026-09-15 | M3-02 | code-reviewer | opus-4-8 | 10 out / 784 in | 27 | 3 | CLEAN | - |
| 2026-09-15 | M3-02 | domain-reviewer | opus-4-8 | 13 out / 1091 in | 24 | 3 | CLEAN | - |
| 2026-09-15 | M2-01 | code-reviewer | opus-4-8 | 16 out / 1586 in | 36 | 4 | CLEAN | - |
| 2026-09-15 | M1-08 | implementer | fable-5-1 | 66 out / 7355 in | 101 | 23 | PUSHED | - |
| 2026-09-15 | M3-02 | pr-shepherd | sonnet-5 | 2 out / 356 in | 10 | 1 | MERGED | - |
| 2026-09-15 | M3-05 | implementer | opus-4-8 | 23 out / 1872 in | 28 | 7 | PUSHED | - |
| 2026-09-15 | M4-02 | implementer | opus-4-8 | 89 out / 17656 in | 102 | 31 | PUSHED | - |
| 2026-09-15 | M2-01 | pr-shepherd | sonnet-5 | 2 out / 369 in | 10 | 1 | MERGED | - |
| 2026-09-15 | M2-02 | implementer | opus-4-8 | 40 out / 5396 in | 77 | 11 | PUSHED | - |
| 2026-09-15 | M3-05 | code-reviewer | opus-4-8 | 7 out / 512 in | 19 | 2 | CLEAN | - |
| 2026-09-15 | M3-05 | domain-reviewer | opus-4-8 | 6 out / 518 in | 16 | 1 | CLEAN | - |
| 2026-09-15 | M1-08 | code-reviewer | fable-5-1 | 25 out / 2629 in | 33 | 11 | CLEAN | - |
| 2026-09-15 | M3-05 | pr-shepherd | sonnet-5 | 3 out / 256 in | 7 | 1 | MERGED | - |
| 2026-09-15 | M2-02 | code-reviewer | opus-4-8 | 6 out / 490 in | 15 | 2 | CLEAN | - |
| 2026-09-15 | M2-02 | domain-reviewer | opus-4-8 | 5 out / 315 in | 18 | 1 | CLEAN | - |
| 2026-09-15 | M2-02 | pr-shepherd | sonnet-5 | 3 out / 185 in | 5 | 1 | MERGED | - |
| 2026-09-15 | M2-03 | implementer | opus-4-8 | 96 out / 19237 in | 133 | 24 | PUSHED | - |
| 2026-09-15 | M2-05 | implementer | opus-4-8 | 74 out / 9989 in | 89 | 19 | PUSHED | - |
| 2026-09-15 | M1-08 | pr-shepherd | sonnet-5 | 5 out / 375 in | 10 | 1 | MERGED | - |
| 2026-09-15 | M4-02 | code-reviewer | opus-4-8 | 18 out / 1746 in | 34 | 5 | CLEAN | - |
| 2026-09-15 | M4-02 | domain-reviewer | opus-4-8 | 20 out / 1004 in | 18 | 8 | CLEAN | - |
| 2026-09-15 | M4-02 | pr-shepherd | sonnet-5 | 2 out / 434 in | 12 | 1 | MERGED | - |
| 2026-09-15 | M3-04 | implementer | opus-4-8 | 10 out / 966 in | 19 | 3 | - | - |
| 2026-09-15 | M5-02 | implementer | fable-5-1 | 13 out / 483 in | 34 | 3 | - | - |
| 2026-09-15 | M2-05 | code-reviewer | opus-4-8 | 4 out / 263 in | 13 | 1 | - | - |
| 2026-09-15 | M2-05 | domain-reviewer | opus-4-8 | 4 out / 358 in | 13 | 1 | - | - |
| 2026-09-15 | M2-03 | code-reviewer | opus-4-8 | 1 out / 71 in | 6 | 0 | - | - |
| 2026-09-15 | M2-03 | domain-reviewer | opus-4-8 | 0 out / 50 in | 4 | 0 | - | - |
| 2026-09-15 | M2-05 | code-reviewer | opus-4-8 | 11 out / 978 in | 25 | 3 | CLEAN | - |
| 2026-09-15 | M2-05 | domain-reviewer | opus-4-8 | 8 out / 569 in | 16 | 2 | CLEAN | - |
| 2026-09-15 | M2-03 | code-reviewer | opus-4-8 | 20 out / 3190 in | 56 | 6 | CLEAN | - |
| 2026-09-15 | M2-03 | domain-reviewer | opus-4-8 | 14 out / 1942 in | 32 | 11 | CLEAN | - |
| 2026-09-15 | M3-04 | implementer | opus-4-8 | 138 out / 27543 in | 127 | 37 | PUSHED | - |
| 2026-09-15 | M5-02 | implementer | fable-5-1 | 118 out / 9457 in | 119 | 32 | PUSHED | - |
| 2026-09-15 | M2-05 | pr-shepherd | sonnet-5 | 3 out / 259 in | 7 | 1 | MERGED | - |
| 2026-09-15 | M2-03 | pr-shepherd | sonnet-5 | 6 out / 723 in | 18 | 2 | MERGED | - |
| 2026-09-15 | M4-01 | implementer | opus-4-8 | 83 out / 18272 in | 144 | 39 | PUSHED | - |
| 2026-09-15 | M2-04 | implementer | opus-4-8 | 56 out / 10055 in | 97 | 18 | PUSHED | - |
| 2026-09-15 | M5-02 | security-reviewer | opus-4-8 | 15 out / 1557 in | 36 | 4 | CLEAN | - |
| 2026-09-15 | M5-02 | code-reviewer | opus-4-8 | 11 out / 1239 in | 29 | 3 | CLEAN | - |
| 2026-09-15 | M5-02 | domain-reviewer | opus-4-8 | 27 out / 2049 in | 32 | 11 | CLEAN | - |
| 2026-09-15 | M4-01 | code-reviewer | opus-4-8 | 9 out / 857 in | 22 | 3 | CLEAN | - |
| 2026-09-15 | M4-01 | domain-reviewer | opus-4-8 | 7 out / 481 in | 13 | 10 | CLEAN | - |
| 2026-09-15 | M2-04 | code-reviewer | opus-4-8 | 10 out / 1538 in | 30 | 3 | CLEAN | - |
| 2026-09-15 | M2-04 | domain-reviewer | opus-4-8 | 9 out / 457 in | 17 | 3 | FINDINGS(0) | - |
| 2026-09-15 | M5-02 | pr-shepherd | sonnet-5 | 4 out / 475 in | 12 | 1 | MERGED | - |
| 2026-09-15 | M3-04 | code-reviewer | opus-4-8 | 10 out / 995 in | 29 | 3 | CLEAN | - |
| 2026-09-15 | M3-04 | domain-reviewer | opus-4-8 | 15 out / 1284 in | 28 | 4 | CLEAN | - |
| 2026-09-15 | M2-04 | pr-shepherd | sonnet-5 | 6 out / 649 in | 17 | 2 | MERGED | - |
| 2026-09-15 | M3-04 | pr-shepherd | sonnet-5 | 4 out / 305 in | 8 | 1 | MERGED | - |
| 2026-09-15 | M4-01 | pr-shepherd | sonnet-5 | 7 out / 622 in | 16 | 1 | MERGED | - |
| 2026-09-15 | M4-03 | implementer | opus-4-8 | 25 out / 3536 in | 49 | 8 | PUSHED | - |
| 2026-09-15 | M5-03 | implementer | fable-5-1 | 62 out / 2213 in | 73 | 11 | - | - |
| 2026-09-15 | M4-03 | code-reviewer | opus-4-8 | 0 out / 14 in | 2 | 0 | - | - |
| 2026-09-15 | M4-03 | domain-reviewer | - | 0 out / 0 in | 0 | 0 | - | - |
| 2026-09-16 | M4-03 | code-reviewer | opus-4-8 | 4 out / 293 in | 17 | 1 | CLEAN | - |
| 2026-09-16 | M4-03 | domain-reviewer | opus-4-8 | 4 out / 419 in | 12 | 1 | CLEAN | - |
| 2026-09-16 | M5-03 | implementer | fable-5-1 | 65 out / 4935 in | 89 | 16 | PUSHED | - |
| 2026-09-16 | M4-03 | pr-shepherd | sonnet-5 | 3 out / 432 in | 13 | 1 | MERGED | - |
| 2026-09-16 | M4-04 | implementer | opus-4-8 | 42 out / 5723 in | 84 | 13 | PUSHED | - |
| 2026-09-16 | M4-04 | code-reviewer | opus-4-8 | 22 out / 2162 in | 56 | 5 | CLEAN | - |
| 2026-09-16 | M4-04 | domain-reviewer | opus-4-8 | 7 out / 552 in | 19 | 2 | CLEAN | - |
| 2026-09-16 | M5-03 | security-reviewer | opus-4-8 | 16 out / 2170 in | 35 | 4 | CLEAN | - |
| 2026-09-16 | M5-03 | code-reviewer | opus-4-8 | 8 out / 902 in | 23 | 2 | CLEAN | - |
| 2026-09-16 | M5-03 | domain-reviewer | opus-4-8 | 18 out / 1290 in | 31 | 5 | CLEAN | - |
| 2026-09-16 | M4-04 | pr-shepherd | sonnet-5 | 3 out / 193 in | 6 | 1 | MERGED | - |
| 2026-09-16 | M5-03 | pr-shepherd | sonnet-5 | 2 out / 307 in | 9 | 1 | MERGED | - |
| 2026-09-16 | M5-05 | implementer | fable-5-1 | 114 out / 8214 in | 87 | 24 | PUSHED | - |
| 2026-09-16 | M5-05 | security-reviewer | opus-4-8 | 17 out / 2158 in | 30 | 4 | CLEAN | - |
| 2026-09-16 | M5-05 | code-reviewer | opus-4-8 | 10 out / 1109 in | 24 | 3 | CLEAN | - |
| 2026-09-16 | M5-05 | domain-reviewer | opus-4-8 | 11 out / 919 in | 18 | 3 | CLEAN | - |
| 2026-09-16 | M5-05 | pr-shepherd | sonnet-5 | 9 out / 437 in | 12 | 1 | MERGED | - |
| 2026-09-20 | M9-01 | implementer | opus-4-8 | 38 out / 4581 in | 58 | 12 | PUSHED | spell-name search + Wowhead icon reuse |
| 2026-09-20 | M9-02 | implementer | opus-4-8 | 48 out / 5587 in | 65 | 13 | PUSHED | restore as dedupe-revert pointer promotion |
| 2026-09-20 | M9-03 | implementer | opus-4-8 | 24 out / 3155 in | 55 | 8 | PUSHED | file + addon-pack export wiring |
| 2026-09-20 | M9-04 | implementer | opus-4-8 | 14 out / 1429 in | 33 | 5 | PUSHED | nav shell + honest landing copy |
| 2026-09-20 | M9-05 | implementer | opus-4-8 | 66 out / 10596 in | 100 | 18 | PUSHED | prefs/roster Dexie; render-phase restore |
| 2026-09-20 | M10-01 | implementer | opus-4-8 | 232 out / 61574 in | 224 | 63 | PUSHED | 40/40 coverage: 28 templates + 12 notes; extractor SkillLine fix |
| 2026-09-20 | M12-01 | implementer | opus-4-8 | 53 out / 10033 in | 85 | 16 | PUSHED | plain macro builder; validate() encode-seam, no gse-core change |
| 2026-09-20 | M9-04 | code-reviewer | opus-4-8 | 4 out / 322 in | 11 | 3 | CLEAN | - |
| 2026-09-20 | M9-04 | domain-reviewer | opus-4-8 | 9 out / 855 in | 20 | 2 | CLEAN | - |
| 2026-09-20 | M9-03 | code-reviewer | opus-4-8 | 8 out / 860 in | 21 | 3 | CLEAN | - |
| 2026-09-20 | M9-03 | domain-reviewer | opus-4-8 | 6 out / 486 in | 16 | 2 | CLEAN | - |
| 2026-09-20 | M9-04 | pr-shepherd | sonnet-5 | 1 out / 197 in | 6 | 1 | MERGED | - |
| 2026-09-20 | M9-03 | pr-shepherd | sonnet-5 | 3 out / 270 in | 7 | 1 | MERGED | - |
| 2026-09-20 | M9-01 | code-reviewer | opus-4-8 | 8 out / 773 in | 20 | 3 | CLEAN | - |
| 2026-09-20 | M9-01 | domain-reviewer | opus-4-8 | 6 out / 408 in | 11 | 2 | CLEAN | - |
| 2026-09-20 | M9-02 | code-reviewer | opus-4-8 | 11 out / 859 in | 23 | 3 | CLEAN | ruled pointer-promotion satisfies immutability invariant |
| 2026-09-20 | M9-02 | domain-reviewer | opus-4-8 | 7 out / 476 in | 12 | 2 | CLEAN | - |
| 2026-09-20 | M9-01 | pr-shepherd | sonnet-5 | 3 out / 415 in | 11 | 1 | MERGED | - |
| 2026-09-21 | M12-01 | code-reviewer | opus-4-8 | 11 out / 2043 in | 33 | 3 | CLEAN | confirmed codec bypass via encode seam |
| 2026-09-21 | M12-01 | domain-reviewer | opus-4-8 | 6 out / 438 in | 12 | 2 | CLEAN | honesty pass on conditional/modifier copy |
| 2026-09-21 | M9-02 | pr-shepherd | sonnet-5 | 4 out / 383 in | 10 | 1 | MERGED | - |
| 2026-09-21 | M9-05 | code-reviewer | opus-4-8 | 14 out / 1294 in | 26 | 4 | CLEAN | flagged NUL-byte delimiter (non-blocking) |
| 2026-09-21 | M9-05 | domain-reviewer | opus-4-8 | 8 out / 598 in | 14 | 2 | CLEAN | - |
| 2026-09-21 | M12-01 | pr-shepherd | sonnet-5 | 5 out / 734 in | 18 | 3 | MERGED | - |
| 2026-09-21 | M9-05 | pr-shepherd | sonnet-5 | 7 out / 1513 in | 30 | 10 | MERGED | 1 rebase (import conflict w/ M9-02) |
| 2026-09-21 | M10-01 | code-reviewer | opus-4-8 | 17 out / 2051 in | 37 | 4 | CLEAN | independent round-trip probe over 15 specs |
| 2026-09-21 | M10-01 | domain-reviewer | opus-4-8 | 22 out / 2303 in | 33 | 6 | CLEAN | ability names verified vs DB2 fixtures |
| 2026-09-21 | M10-01 | pr-shepherd | sonnet-5 | 6 out / 1295 in | 30 | 5 | MERGED | 1 rebase (clean) |
