-- The live push on /me (M26-08; ADR-0050 decision 2 and its amendment of
-- 2026-12-13): Supabase Realtime streams changes to public.matches, so a new
-- recap reaches an open page as soon as it syncs and its final replaces the
-- provisional one in place.
--
-- Realtime's postgres_changes checks each change against the table's
-- row-level security for the subscriber's own session, so a player receives
-- only their own rows (matches_select_own); an anonymous subscriber, who has
-- no select on the table, receives none. Nothing else is published: the
-- opponent table stays out.
--
-- supabase_realtime is Supabase's own publication. Where it does not exist (a
-- plain Postgres, as the migration test runs), there is nothing to add to.

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'matches'
     )
  then
    alter publication supabase_realtime add table public.matches;
  end if;
end
$$;
