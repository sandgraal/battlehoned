---
paths:
  - "supabase/**"
---

# Supabase schema and migrations

- Every schema change is a timestamped file under `supabase/migrations/` created with `supabase migration new`. **Never edit a migration that is on `origin/main`**; a hook blocks it. Write a new one.
- Every table that holds user content (`workspaces`, `collections`, `sequences`, `variables`, `macros`, `revisions`) has RLS enabled and forced, with policies proven by a live anon-key test in `supabase/tests/`, not by reading the migration.
- `revisions` is append-only: no `UPDATE`, no `DELETE` policy for users. Editing a creation inserts a revision. Deleting a creation soft-deletes its parent row.
- Content is deduplicated by `content_hash` (sha256 of the canonical CBOR bytes); a partial unique index enforces one row per hash per parent.
- The service-role key never reaches client code. Schema changes to a hosted project go through the Supabase MCP or a reviewed `supabase db push` run by the owner; `db push` and `link` are denied to agents in `.claude/settings.json`.
- `pnpm db:types` regenerates `packages/shared/database.types.ts`; a migration PR includes the regenerated types.
