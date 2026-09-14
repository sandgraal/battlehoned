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
