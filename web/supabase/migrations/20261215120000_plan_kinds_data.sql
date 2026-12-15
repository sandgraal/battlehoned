-- Plan kinds that write only wowlab's own data folder (M27-10; ADR-0050 and
-- its amendment of 2026-12-14).
--
-- Each new kind is the input of one existing local command, which the
-- companion or `wowlab sync apply` runs on the player's machine only after
-- the player says yes there. None of them writes into the game folder: a
-- note or a saved address, a practice session or goal, a saved talent plan
-- or look, a profile or a snapshot in wowlab's store, the price history, a
-- saved share string. The body is held to `wowlab_core.syncplan`'s shapes
-- here (_valid_plan, replaced whole), and checked again on the machine.
--
-- - note:          {"character", "text": 1 to 2000 characters, or null to remove}
-- - link:          {"character", "address"}, or {"character", "forget": {"site", "kind"}}
-- - practice_save: {"file", "segment", "gap", "since", "until", "label"}
-- - practice_goal: {"metric", "spell", "target", or null to remove}
-- - talents_save:  {"name", "tree", "nodes": [{"node", "rank", "entry"}], "replace"}
-- - looks_save:    {"name", "race_id", "body_type", "class_id", "choices", "replace"}
-- - profile_save:  {"profile", "presets": [1 to 16 preset names]}
-- - snap_create:   {"message", "screenshots"}
-- - market_sync:   {}
-- - share_save:    {"text": printable ASCII and line feeds, 8 to 131072 characters}

-- ---------------------------------------------------------------------------
-- Shape checks
-- ---------------------------------------------------------------------------

-- A plan's text, replaced (the plans migration's checked a shorter list):
-- refused when it holds a character `wowlab_core.syncplan` refuses, every
-- control, format, line separator and paragraph separator character
-- (Unicode categories Cc, Cf, Zl, Zp, as of Unicode 15.0), a line feed
-- allowed when lines is true. The list is written out because a Postgres
-- regular expression has no Unicode categories;
-- tests/web/test_plan_kinds_data.py holds it equal to Python's. Every kind's
-- text goes through it, character names and the first three kinds' included.
create or replace function public._plan_text(v jsonb, min_chars integer, max_chars integer, lines boolean)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  s text;
begin
  if v is null or jsonb_typeof(v) <> 'string' then
    return false;
  end if;
  s := v #>> '{}';
  if char_length(s) < min_chars or char_length(s) > max_chars then
    return false;
  end if;
  if lines then
    s := pg_catalog.replace(s, E'\n', ' ');
  end if;
  return s !~ '[\u0001-\u001f\u007f-\u009f\u00ad\u0600-\u0605\u061c\u06dd\u070f\u0890-\u0891\u08e2\u180e\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u206f\ufeff\ufff9-\ufffb\U000110bd\U000110cd\U00013430-\U0001343f\U0001bca0-\U0001bca3\U0001d173-\U0001d17a\U000e0001\U000e0020-\U000e007f]';
end;
$$;

-- A JSON integer between lo and hi (no fraction, no exponent).
create function public._plan_int(v jsonb, lo bigint, hi bigint)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
begin
  if v is null or jsonb_typeof(v) <> 'number' or (v #>> '{}') !~ '^-?[0-9]{1,15}$' then
    return false;
  end if;
  return (v #>> '{}')::bigint between lo and hi;
end;
$$;

-- A JSON number between lo and hi.
create function public._plan_number(v jsonb, lo numeric, hi numeric)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
begin
  if v is null or jsonb_typeof(v) <> 'number' then
    return false;
  end if;
  return (v #>> '{}')::numeric between lo and hi;
end;
$$;

-- JSON null, or what the check says.
create function public._plan_null(v jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select v is not null and jsonb_typeof(v) = 'null';
$$;

-- A JSON boolean.
create function public._plan_bool(v jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select v is not null and jsonb_typeof(v) = 'boolean';
$$;

-- A JSON string matching a pattern.
create function public._plan_match(v jsonb, pattern text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select v is not null and jsonb_typeof(v) = 'string' and (v #>> '{}') ~ pattern;
$$;

-- A saved thing's name: a talent plan, a look, a profile.
create function public._plan_save_name(v jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select public._plan_match(v, '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$');
$$;

-- An id as the game tables give it (nine digits at most).
create function public._plan_id(v jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select public._plan_int(v, 0, 999999999);
$$;

-- The body of one of this migration's kinds.
create function public._valid_plan_data(kind text, body jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  n jsonb;
  k text;
  s text;
begin
  if kind = 'note' then
    if not public._plan_keys(body, array['character', 'text'])
       or not public._plan_character(body -> 'character') then
      return false;
    end if;
    if public._plan_null(body -> 'text') then
      return true;
    end if;
    -- Not only blanks: the blanks the character check lets through.
    return public._plan_text(body -> 'text', 1, 2000, true)
      and (body ->> 'text') ~ '[^ \n\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]';
  elsif kind = 'link' then
    if public._plan_keys(body, array['character', 'address']) then
      return public._plan_character(body -> 'character')
        and public._plan_text(body -> 'address', 1, 2000, false);
    end if;
    return public._plan_keys(body, array['character', 'forget'])
      and public._plan_character(body -> 'character')
      and public._plan_keys(body -> 'forget', array['site', 'kind'])
      and public._plan_match(body -> 'forget' -> 'site', '^[a-z0-9][a-z0-9_-]{0,31}$')
      and public._plan_match(body -> 'forget' -> 'kind', '^[a-z0-9][a-z0-9_-]{0,31}$');
  elsif kind = 'practice_save' then
    return public._plan_keys(body, array['file', 'segment', 'gap', 'since', 'until', 'label'])
      and (public._plan_null(body -> 'file')
           or (public._plan_text(body -> 'file', 1, 255, false)
               and (body ->> 'file') !~ '[/\\]'
               and (body ->> 'file') not in ('.', '..')))
      and public._plan_int(body -> 'segment', 1, 100000)
      and (public._plan_null(body -> 'gap') or public._plan_number(body -> 'gap', 1, 600))
      and (public._plan_null(body -> 'since') or public._plan_int(body -> 'since', 0, 1099511627776))
      and (public._plan_null(body -> 'until') or public._plan_int(body -> 'until', 0, 1099511627776))
      and (public._plan_null(body -> 'label') or public._plan_text(body -> 'label', 1, 80, false));
  elsif kind = 'practice_goal' then
    return public._plan_keys(body, array['metric', 'spell', 'target'])
      and jsonb_typeof(body -> 'metric') = 'string'
      and (body ->> 'metric') in (
        'gcd-busy', 'idle', 'pauses', 'longest-pause', 'dps', 'casts', 'uptime', 'cooldown-use'
      )
      and (public._plan_null(body -> 'spell') or public._plan_text(body -> 'spell', 1, 128, false))
      and (public._plan_null(body -> 'target')
           or public._plan_match(body -> 'target', '^[0-9]{1,9}(\.[0-9]{1,6})?[%s]?$'));
  elsif kind = 'talents_save' then
    if not public._plan_keys(body, array['name', 'tree', 'nodes', 'replace'])
       or not public._plan_save_name(body -> 'name')
       or not public._plan_id(body -> 'tree')
       or not public._plan_bool(body -> 'replace')
       or jsonb_typeof(body -> 'nodes') <> 'array'
       or jsonb_array_length(body -> 'nodes') > 1000 then
      return false;
    end if;
    for n in select value from jsonb_array_elements(body -> 'nodes') loop
      if not public._plan_keys(n, array['node', 'rank', 'entry'])
         or not public._plan_id(n -> 'node')
         or not public._plan_int(n -> 'rank', 0, 999)
         or not (public._plan_null(n -> 'entry') or public._plan_id(n -> 'entry')) then
        return false;
      end if;
    end loop;
    -- No node twice.
    return (select count(distinct (e ->> 'node')::bigint) from jsonb_array_elements(body -> 'nodes') e)
      = jsonb_array_length(body -> 'nodes');
  elsif kind = 'looks_save' then
    if not public._plan_keys(body, array['name', 'race_id', 'body_type', 'class_id', 'choices', 'replace'])
       or not public._plan_save_name(body -> 'name')
       or not public._plan_id(body -> 'race_id')
       or not public._plan_int(body -> 'body_type', 0, 1)
       or not (public._plan_null(body -> 'class_id') or public._plan_id(body -> 'class_id'))
       or not public._plan_bool(body -> 'replace')
       or jsonb_typeof(body -> 'choices') <> 'object'
       or (select count(*) from jsonb_object_keys(body -> 'choices')) > 500 then
      return false;
    end if;
    for k, n in select key, value from jsonb_each(body -> 'choices') loop
      if k !~ '^[0-9]{1,9}$' or not public._plan_id(n) then
        return false;
      end if;
    end loop;
    return true;
  elsif kind = 'profile_save' then
    if not public._plan_keys(body, array['profile', 'presets'])
       or not public._plan_save_name(body -> 'profile')
       or jsonb_typeof(body -> 'presets') <> 'array'
       or jsonb_array_length(body -> 'presets') not between 1 and 16 then
      return false;
    end if;
    for n in select value from jsonb_array_elements(body -> 'presets') loop
      if not public._plan_match(n, '^[a-z][a-z0-9_-]{0,31}$') then
        return false;
      end if;
    end loop;
    -- No preset twice.
    return (select count(distinct value) from jsonb_array_elements(body -> 'presets'))
      = jsonb_array_length(body -> 'presets');
  elsif kind = 'snap_create' then
    if not public._plan_keys(body, array['message', 'screenshots'])
       or not public._plan_bool(body -> 'screenshots')
       or not public._plan_text(body -> 'message', 0, 200, false) then
      return false;
    end if;
    -- The labels `wowlab profile` keeps for itself.
    s := body ->> 'message';
    return not (starts_with(s, 'profile:') or starts_with(s, 'deleted-profile:'));
  elsif kind = 'market_sync' then
    return public._plan_keys(body, array[]::text[]);
  elsif kind = 'share_save' then
    return public._plan_keys(body, array['text'])
      and jsonb_typeof(body -> 'text') = 'string'
      and char_length(body ->> 'text') between 8 and 131072
      and (body ->> 'text') ~ '^[\x20-\x7e\n]+$';
  end if;
  return false;
end;
$$;

-- A plan's body, by its kind: the first three kinds as the plans migration
-- checks them (that function's body, unchanged), and this migration's.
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
  end if;
  return public._valid_plan_data(kind, body);
end;
$$;

-- The checks run in the inserting player's own session, as the plans
-- migration's do; they read nothing.
revoke all on function public._plan_int(jsonb, bigint, bigint) from public, anon;
revoke all on function public._plan_number(jsonb, numeric, numeric) from public, anon;
revoke all on function public._plan_null(jsonb) from public, anon;
revoke all on function public._plan_bool(jsonb) from public, anon;
revoke all on function public._plan_match(jsonb, text) from public, anon;
revoke all on function public._plan_save_name(jsonb) from public, anon;
revoke all on function public._plan_id(jsonb) from public, anon;
revoke all on function public._valid_plan_data(text, jsonb) from public, anon;
grant execute on function public._plan_int(jsonb, bigint, bigint) to authenticated;
grant execute on function public._plan_number(jsonb, numeric, numeric) to authenticated;
grant execute on function public._plan_null(jsonb) to authenticated;
grant execute on function public._plan_bool(jsonb) to authenticated;
grant execute on function public._plan_match(jsonb, text) to authenticated;
grant execute on function public._plan_save_name(jsonb) to authenticated;
grant execute on function public._plan_id(jsonb) to authenticated;
grant execute on function public._valid_plan_data(text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- The kind check
-- ---------------------------------------------------------------------------

alter table public.plans drop constraint plans_kind_check;
alter table public.plans add constraint plans_kind_check check (kind in (
  'proposal', 'addons', 'profile',
  'note', 'link', 'practice_save', 'practice_goal', 'talents_save', 'looks_save',
  'profile_save', 'snap_create', 'market_sync', 'share_save'
));
