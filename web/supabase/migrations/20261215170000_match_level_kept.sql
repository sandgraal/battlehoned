-- A match sent again with no level or bracket never erases the stored one
-- (M26-42).
--
-- Since M26-42 the companion sends a match whose level at the time is not
-- known with a null level. A match already stored with its level is sent that
-- way once a newer combat log starts (from a second computer, or after a new
-- login forgets what was sent), and sync_ingest's upsert would write the null
-- over it. A trigger, so sync_ingest itself stays as it is: the stored level
-- and bracket are kept, in the columns and in the private summary.

create function public._keep_match_level()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.level is null and old.level is not null then
    new.level := old.level;
    new.summary := new.summary || jsonb_build_object(
      'level', old.summary -> 'level',
      'level_as_of_last_save', coalesce(old.summary -> 'level_as_of_last_save', 'false'::jsonb)
    );
  end if;
  if new.bracket is null and old.bracket is not null then
    new.bracket := old.bracket;
    new.summary := new.summary || jsonb_build_object('bracket', old.summary -> 'bracket');
  end if;
  return new;
end;
$$;

revoke all on function public._keep_match_level() from public, anon, authenticated;

create trigger matches_keep_level
before update on public.matches
for each row execute function public._keep_match_level();
