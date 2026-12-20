## Ticket

<!-- e.g. M1-03 — !GSE3! codec. Title format: type(scope): summary (M1-03) -->

## Acceptance — with proof

<!-- One line per criterion from docs/BACKLOG.md: criterion → command → result -->

- [ ] `make ci` green (paste tail)
- [ ] Ticket acceptance command(s) run (paste output)
- [ ] gse-core change? `make test-core` green and graders activated by the `it.fails` → `it` flip only
- [ ] Wire-format behaviour? Real fixture with a provenance row (or `synthetic`, labelled)
- [ ] Migration? RLS live test output attached; `revisions` stays append-only
- [ ] No live API calls in tests; no combat-state claims in code or copy

## Judgment calls

<!-- Anything the spec did not literally decide, flagged as claims for the reviewer to test -->

## Reviews

<!-- code-reviewer: CLEAN | findings fixed in <sha>; domain-reviewer / security-reviewer if dispatched -->

---
session: <conductor session id>
🤖 Generated with [Claude Code](https://claude.com/claude-code)
