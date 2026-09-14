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
