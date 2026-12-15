-- Plan kinds that change the install (M27-18; ADR-0050 and its amendment of
-- 2026-12-14).
--
-- Each new kind is the input of one existing local command, which the
-- companion or `wowlab sync apply` runs on the player's machine only after
-- the player says yes there, with the game closed, through wowlab's write
-- gate: a snapshot first, and `wowlab undo`. The site never writes to the
-- player's machine, and a plan never names a path outside the game folder,
-- a source archive, or an option that skips a check. The body is held to
-- `wowlab_core.syncplan`'s shapes here (_valid_plan, replaced whole), and
-- checked again on the machine.
--
-- - addons_pin:        {"addon", "pinned"}
-- - addons_update:     {"addons": [0 to 200 addon folders], "all"}, one of the two
-- - addons_install:    {"addon", "tag", "asset"}, an installed folder's release
-- - sv_remove_orphans: {"character", "addon"}, each null for every one
-- - cvar_set:          {"name": "checkAddonVersion", "value": "0" | "1"}
-- - snap_restore:      {"snapshot": a full id, "paths": [1 to 256 paths inside the game folder] | null}
-- - undo:              {"expect": a journal record id | null}
-- - addon_lab:         {"action": "install" | "remove"}
-- - sv_merge:          {"character", "file", "source_character", "source_snapshot",
--                       "base", "keys": [0 to 32 keys of 1 to 512 characters],
--                       "replace", "take"}
--
-- The three addon kinds name only an addon folder the player's own synced
-- `addons list` report lists (_plans_known_addon, below).

-- ---------------------------------------------------------------------------
-- Shape checks
-- ---------------------------------------------------------------------------

-- A full snapshot id (`snapshot._ID_RE`), never a prefix or `latest`.
create function public._plan_snapshot(v jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select public._plan_match(v, '^[0-9]{8}T[0-9]{6}\.[0-9]{6}Z-[0-9a-f]{8}$');
$$;

-- A file or folder name: no separator, not `.` or `..`.
create function public._plan_name(v jsonb, max_chars integer)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select public._plan_text(v, 1, max_chars, false)
    and (v #>> '{}') !~ '[/\\]'
    and (v #>> '{}') not in ('.', '..');
$$;

-- A path relative to the game folder that stays inside it: `/`-separated,
-- no leading `/`, no `\`, no `:` (a drive or a stream), and no empty, `.` or
-- `..` part. The write gate holds the allowlist.
create function public._plan_game_path(v jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select public._plan_text(v, 1, 512, false)
    and (v #>> '{}') !~ '[\\:]'
    and (v #>> '{}') !~ '^/'
    and not exists (
      select 1 from unnest(string_to_array(v #>> '{}', '/')) part
      where part in ('', '.', '..')
    );
$$;

-- An array of distinct items, each passing the check, lo to hi long.
create function public._plan_names(v jsonb, lo integer, hi integer, folded boolean)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  n jsonb;
begin
  if v is null or jsonb_typeof(v) <> 'array' or jsonb_array_length(v) not between lo and hi then
    return false;
  end if;
  for n in select value from jsonb_array_elements(v) loop
    if not public._plan_name(n, 128) then
      return false;
    end if;
  end loop;
  -- Folded: A to Z lowered and nothing else, as syncplan._ascii_folded does
  -- (lower() and Python's str.lower differ on other letters, U+0130).
  return (
    select count(distinct case
      when folded then translate(e #>> '{}', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz')
      else e #>> '{}' end)
    from jsonb_array_elements(v) e
  ) = jsonb_array_length(v);
end;
$$;

-- The body of one of this migration's kinds.
create function public._valid_plan_install(kind text, body jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  n jsonb;
begin
  if kind = 'addons_pin' then
    return public._plan_keys(body, array['addon', 'pinned'])
      and public._plan_name(body -> 'addon', 128)
      and public._plan_bool(body -> 'pinned');
  elsif kind = 'addons_update' then
    if not public._plan_keys(body, array['addons', 'all'])
       or not public._plan_bool(body -> 'all')
       or not public._plan_names(body -> 'addons', 0, 200, true) then
      return false;
    end if;
    -- Folders named, or all: one of the two.
    return (jsonb_array_length(body -> 'addons') > 0) <> (body -> 'all')::boolean;
  elsif kind = 'addons_install' then
    return public._plan_keys(body, array['addon', 'tag', 'asset'])
      and public._plan_name(body -> 'addon', 128)
      and (public._plan_null(body -> 'tag') or public._plan_text(body -> 'tag', 1, 128, false))
      and (public._plan_null(body -> 'asset') or public._plan_name(body -> 'asset', 255));
  elsif kind = 'sv_remove_orphans' then
    return public._plan_keys(body, array['character', 'addon'])
      and (public._plan_null(body -> 'character') or public._plan_character(body -> 'character'))
      and (public._plan_null(body -> 'addon')
           or (public._plan_name(body -> 'addon', 128) and (body ->> 'addon') !~ ':'));
  elsif kind = 'cvar_set' then
    return public._plan_keys(body, array['name', 'value'])
      and public._plan_match(body -> 'name', '^checkAddonVersion$')
      and public._plan_match(body -> 'value', '^[01]$');
  elsif kind = 'snap_restore' then
    if not public._plan_keys(body, array['snapshot', 'paths'])
       or not public._plan_snapshot(body -> 'snapshot') then
      return false;
    end if;
    if public._plan_null(body -> 'paths') then
      return true;
    end if;
    if jsonb_typeof(body -> 'paths') <> 'array'
       or jsonb_array_length(body -> 'paths') not between 1 and 256 then
      return false;
    end if;
    for n in select value from jsonb_array_elements(body -> 'paths') loop
      if not public._plan_game_path(n) then
        return false;
      end if;
    end loop;
    -- No path twice.
    return (select count(distinct value) from jsonb_array_elements(body -> 'paths'))
      = jsonb_array_length(body -> 'paths');
  elsif kind = 'undo' then
    return public._plan_keys(body, array['expect'])
      and (public._plan_null(body -> 'expect')
           or public._plan_match(body -> 'expect', '^[0-9]{8,12}-[0-9a-f]{8}$'));
  elsif kind = 'addon_lab' then
    return public._plan_keys(body, array['action'])
      and jsonb_typeof(body -> 'action') = 'string'
      and (body ->> 'action') in ('install', 'remove');
  elsif kind = 'sv_merge' then
    if not public._plan_keys(
         body,
         array['character', 'file', 'source_character', 'source_snapshot', 'base', 'keys',
               'replace', 'take'])
       or not public._plan_character(body -> 'character')
       -- A file name ending .lua: never a path, a drive or a stream.
       or not public._plan_text(body -> 'file', 5, 132, false)
       or (body ->> 'file') ~ '[/\\:]'
       or lower(body ->> 'file') !~ '\.lua$'
       or not (public._plan_null(body -> 'source_character')
               or public._plan_character(body -> 'source_character'))
       or not (public._plan_null(body -> 'source_snapshot')
               or public._plan_snapshot(body -> 'source_snapshot'))
       or not (public._plan_null(body -> 'base') or public._plan_snapshot(body -> 'base'))
       or not public._plan_bool(body -> 'replace')
       or not (public._plan_null(body -> 'take')
               or (jsonb_typeof(body -> 'take') = 'string'
                   and (body ->> 'take') in ('ours', 'theirs')))
       or jsonb_typeof(body -> 'keys') <> 'array'
       or jsonb_array_length(body -> 'keys') > 32 then
      return false;
    end if;
    for n in select value from jsonb_array_elements(body -> 'keys') loop
      if not public._plan_text(n, 1, 512, false) then
        return false;
      end if;
    end loop;
    -- One source at most; a base only with a source snapshot; replace only
    -- with keys and no base; a source or keys.
    return not (not public._plan_null(body -> 'source_character')
                and not public._plan_null(body -> 'source_snapshot'))
      and (public._plan_null(body -> 'base') or not public._plan_null(body -> 'source_snapshot'))
      and (not (body -> 'replace')::boolean
           or (jsonb_array_length(body -> 'keys') > 0 and public._plan_null(body -> 'base')))
      and (not public._plan_null(body -> 'source_character')
           or not public._plan_null(body -> 'source_snapshot')
           or jsonb_array_length(body -> 'keys') > 0);
  end if;
  return false;
end;
$$;

-- A plan's body, by its kind: the first three kinds as the plans migration
-- checks them (that function's body, unchanged), the data kinds as the
-- plan_kinds_data migration's _valid_plan_data checks them, and this
-- migration's.
create or replace function public._valid_plan(kind text, body jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  c jsonb;
begin
  if body is null or jsonb_typeof(body) <> 'object' then
    return false;
  end if;
  if kind = 'proposal' then
    if not public._plan_keys(body, array['character', 'changes'])
       or not public._plan_character(body -> 'character')
       or jsonb_typeof(body -> 'changes') <> 'array'
       or jsonb_array_length(body -> 'changes') not between 1 and 500 then
      return false;
    end if;
    for c in select value from jsonb_array_elements(body -> 'changes') loop
      if not public._valid_plan_change(c) then
        return false;
      end if;
    end loop;
    return true;
  elsif kind = 'addons' then
    return public._plan_keys(body, array['character', 'addon', 'state'])
      and public._plan_character(body -> 'character')
      and public._plan_text(body -> 'addon', 1, 128, false)
      and (body ->> 'addon') !~ '[/\\]'
      and (body ->> 'addon') not in ('.', '..')
      and jsonb_typeof(body -> 'state') = 'string'
      and (body ->> 'state') in ('enabled', 'disabled');
  elsif kind = 'profile' then
    return public._plan_keys(body, array['profile'])
      and jsonb_typeof(body -> 'profile') = 'string'
      and (body ->> 'profile') ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$';
  elsif kind in (
    'addons_pin', 'addons_update', 'addons_install', 'sv_remove_orphans', 'cvar_set',
    'snap_restore', 'undo', 'addon_lab', 'sv_merge'
  ) then
    return public._valid_plan_install(kind, body);
  end if;
  return public._valid_plan_data(kind, body);
end;
$$;

-- The checks run in the inserting player's own session, as the plans
-- migration's do; they read nothing.
revoke all on function public._plan_snapshot(jsonb) from public, anon;
revoke all on function public._plan_name(jsonb, integer) from public, anon;
revoke all on function public._plan_game_path(jsonb) from public, anon;
revoke all on function public._plan_names(jsonb, integer, integer, boolean) from public, anon;
revoke all on function public._valid_plan_install(text, jsonb) from public, anon;
grant execute on function public._plan_snapshot(jsonb) to authenticated;
grant execute on function public._plan_name(jsonb, integer) to authenticated;
grant execute on function public._plan_game_path(jsonb) to authenticated;
grant execute on function public._plan_names(jsonb, integer, integer, boolean) to authenticated;
grant execute on function public._valid_plan_install(text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Only an addon the player has
-- ---------------------------------------------------------------------------

-- An addon plan names only folders the player's own synced `addons list`
-- report lists (compared without case, as wowlab compares them); a player
-- with no such report queues no addon plan. Runs in the player's own session
-- (security invoker), so it reads only their own reports. wowlab checks the
-- game folder itself again before it asks.
create function public._plans_known_addon()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  names text[];
  missing text;
begin
  if not public._valid_plan(new.kind, new.body) then
    return new;  -- refused by the body check, after this trigger
  end if;
  if new.kind in ('addons_pin', 'addons_install') then
    names := array[new.body ->> 'addon'];
  elsif new.kind = 'addons_update' then
    names := array(select jsonb_array_elements_text(new.body -> 'addons'));
  else
    return new;
  end if;
  select n into missing from unnest(names) n
  where not exists (
    select 1
    from public.reports r
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(r.body -> 'addons') = 'array' then r.body -> 'addons'
           else '[]'::jsonb end
    ) a
    where r.player_id = new.player_id
      and r.kind = 'addons list'
      and jsonb_typeof(a -> 'name') = 'string'
      and lower(a ->> 'name') = lower(n)
  )
  limit 1;
  if found then
    -- The plan's text is never quoted back.
    raise exception 'unknown addon: no synced addons list names it'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function public._plans_known_addon() from public, anon, authenticated;

create trigger plans_known_addon
  before insert on public.plans
  for each row execute function public._plans_known_addon();

-- ---------------------------------------------------------------------------
-- The kind check
-- ---------------------------------------------------------------------------

alter table public.plans drop constraint plans_kind_check;
alter table public.plans add constraint plans_kind_check check (kind in (
  'proposal', 'addons', 'profile',
  'note', 'link', 'practice_save', 'practice_goal', 'talents_save', 'looks_save',
  'profile_save', 'snap_create', 'market_sync', 'share_save',
  'addons_pin', 'addons_update', 'addons_install', 'sv_remove_orphans', 'cvar_set',
  'snap_restore', 'undo', 'addon_lab', 'sv_merge'
));
