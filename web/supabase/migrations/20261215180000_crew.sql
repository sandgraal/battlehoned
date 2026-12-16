-- The crew book on the site: the `crew` sync scope and its plan kinds
-- (M27-27; ADR-0036, ADR-0050 and its amendment of 2026-12-14).
--
-- With the player's opt-in `crew` scope, separate from `reports`, the crew
-- book, ratings and notes included, goes to the site, private to the player:
--
-- - public.crew_reports holds it, one row per (character, kind, subject),
--   under row-level security that lets only its player read or delete a row.
--   No view, no policy and no function exposes a row to anyone else, and the
--   public recap views read no column of it. A deleted account takes its
--   rows with it (on delete cascade).
-- - public.sync_crew(device_token, packet) takes a packet whose scopes are
--   exactly ["crew"] and whose items are all crew items
--   (wowlab_core.syncpacket.CrewItem; kinds wowlab_core.crewsync.CREW_KINDS).
--   Reports and every other scope go through their own functions. Every item
--   is checked first, and every bound before the first write (50 characters,
--   32 MiB of crew bodies and 10,000 crew rows a player: a bound of its own,
--   not the reports' one). Page 1 of a crew list names every item of the
--   book, and the character's other crew rows are deleted, so forgetting a
--   player or emptying the book reaches the site.
-- - Five plan kinds, each the input of one local command, applied only after
--   the player says yes on their machine, with the game closed, through
--   wowlab's write gate (crew_sync writes only wowlab's own crew database):
--     crew_rate:   {"player": key, "rating": "good" | "bad" | null}
--     crew_note:   {"player": key, "text": 1 to 2000 characters, no |, or null}
--     crew_forget: {"player": key | null, "all": bool}, one of the two
--     crew_send:   {}
--     crew_sync:   {}

-- ---------------------------------------------------------------------------
-- The table
-- ---------------------------------------------------------------------------

create table public.crew_reports (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players (id) on delete cascade,
  character_id uuid not null,
  -- wowlab_core.crewsync.CREW_KINDS.
  kind text not null check (kind in (
    'crew list', 'crew show', 'crew matches', 'crew prices', 'spy list'
  )),
  -- A crew list page number or a crew show player's key; empty for the rest.
  subject text not null check (char_length(subject) <= 256
    and ((kind in ('crew list', 'crew show')) = (subject <> ''))),
  schema_version text not null check (schema_version ~ '^[0-9a-f]{16}$'),
  body jsonb not null
    check (jsonb_typeof(body) = 'object' and octet_length(body::text) <= 524288),
  synced_at timestamptz not null check (isfinite(synced_at)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (player_id, character_id, kind, subject),
  foreign key (character_id, player_id)
    references public.characters (id, player_id) on delete cascade
);

create index crew_reports_character_idx on public.crew_reports (character_id);

alter table public.sync_log add column crew integer not null default 0;

revoke all on table public.crew_reports from public, anon, authenticated;
grant select, delete on table public.crew_reports to authenticated;

alter table public.crew_reports enable row level security;

create policy crew_reports_select_own on public.crew_reports
  for select to authenticated using (player_id = (select auth.uid()));
create policy crew_reports_delete_own on public.crew_reports
  for delete to authenticated using (player_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- The packet
-- ---------------------------------------------------------------------------

create function public._valid_crew_item(item jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    (item ->> 'kind') in ('crew list', 'crew show', 'crew matches', 'crew prices', 'spy list')
    and jsonb_typeof(item -> 'subject') = 'string'
    and char_length(item ->> 'subject') <= 256
    and ((item ->> 'kind') in ('crew list', 'crew show')) = ((item ->> 'subject') <> '')
    and (item ->> 'schema_version') ~ '^[0-9a-f]{16}$'
    and octet_length((item -> 'body')::text) <= 524288
    -- A crew show item is the player its body holds; a crew list item the
    -- page it holds, and page 1 names every item of the book (`keep`), so
    -- the site can delete what is no longer in it.
    and ((item ->> 'kind') <> 'crew show'
         or (item #>> '{body,player,key}') = (item ->> 'subject'))
    and ((item ->> 'kind') <> 'crew list' or (
      (item #>> '{body,page}') = (item ->> 'subject')
      and jsonb_typeof(item #> '{body,keep}') = 'array'
      and ((item ->> 'subject') = '1') = (jsonb_array_length(item #> '{body,keep}') > 0)
      and jsonb_array_length(item #> '{body,keep}') <= 343
      and (
        select bool_and(
          jsonb_typeof(k) = 'object'
          and (k ->> 'kind') in ('crew list', 'crew show', 'crew matches', 'crew prices', 'spy list')
          and jsonb_typeof(k -> 'subject') = 'string'
          and char_length(k ->> 'subject') <= 256
        )
        from jsonb_array_elements(item #> '{body,keep}') k
      ) is not false
    )),
    false
  );
$$;

revoke all on function public._valid_crew_item(jsonb) from public, anon, authenticated;

create function public.sync_crew(device_token text, packet jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  dev public.devices%rowtype;
  item jsonb;
  ch jsonb;
  char_id uuid;
  row_id uuid;
  written integer := 0;
  bytes integer;
  items jsonb[];
  idx integer;
  key text;
  planned jsonb := '{}'::jsonb;  -- (character, kind, subject) -> what the packet would leave
  entry jsonb;
  added bigint;
  max_characters constant integer := 50;
  max_calls constant integer := 120;
  max_player_calls constant integer := 240;
  max_crew_bytes constant bigint := 33554432;
  max_crew_rows constant integer := 10000;
begin
  if device_token is null or char_length(device_token) > 128 then
    raise exception 'invalid device token' using errcode = '28000';
  end if;
  select * into dev from public.devices d
  where d.token_hash = public._secret_hash(device_token) and d.revoked_at is null;
  if not found then
    raise exception 'invalid device token' using errcode = '28000';
  end if;

  -- One call per player at a time, as sync_reports does.
  perform 1 from public.players p where p.id = dev.player_id for no key update;
  select * into dev from public.devices d where d.id = dev.id and d.revoked_at is null;
  if not found then
    raise exception 'invalid device token' using errcode = '28000';
  end if;
  if dev.rate_window_start > now() - interval '10 minutes' and dev.rate_calls >= max_calls then
    raise exception 'this device syncs too often; try again in a few minutes'
      using errcode = '54000';
  end if;
  if exists (
    select 1 from public.sync_rates r
    where r.player_id = dev.player_id
      and r.window_start > now() - interval '10 minutes' and r.calls >= max_player_calls
  ) then
    raise exception 'this account syncs too often; try again in a few minutes'
      using errcode = '54000';
  end if;

  if packet is null or jsonb_typeof(packet) <> 'object' then
    raise exception 'packet is not an object' using errcode = '22023';
  end if;
  bytes := octet_length(packet::text);
  if bytes > 1048576 then
    raise exception 'packet is too large' using errcode = '54000';
  end if;
  if jsonb_typeof(packet -> 'schema_version') is distinct from 'number'
     or (packet ->> 'schema_version') <> '1' then
    raise exception 'unsupported schema_version' using errcode = '22023';
  end if;
  -- Nothing of the crew book is taken without the crew scope, and it never
  -- travels with another scope.
  if packet -> 'scopes' is distinct from '["crew"]'::jsonb then
    raise exception 'a crew packet has the crew scope alone' using errcode = '42501';
  end if;
  if jsonb_typeof(packet -> 'items') is distinct from 'array'
     or jsonb_array_length(packet -> 'items') > 200 then
    raise exception 'packet needs at most 200 items' using errcode = '22023';
  end if;

  items := array(select e.value from jsonb_array_elements(packet -> 'items') e);
  for idx in 1 .. cardinality(items) loop
    item := items[idx];
    if jsonb_typeof(item) <> 'object' or jsonb_typeof(item -> 'character') <> 'object' then
      raise exception 'item is not an object with a character' using errcode = '22023';
    end if;
    if item ->> 'type' is distinct from 'crew' then
      raise exception 'item is not a crew item' using errcode = '42501';
    end if;
    if jsonb_typeof(item -> 'synced_at') is distinct from 'string'
       or jsonb_typeof(item -> 'body') is distinct from 'object'
       or not public._valid_crew_item(item) then
      raise exception 'crew item is malformed' using errcode = '22023';
    end if;
    if not public._valid_character_ref(item -> 'character') then
      raise exception 'character is malformed' using errcode = '22023';
    end if;
    perform public._packet_time(item ->> 'synced_at');
  end loop;

  -- Page 1 of a crew list names every item of the book: the character's
  -- other crew rows are deleted (a forgotten player, a shorter book, a book
  -- emptied by forget --all), unless a newer page 1 is already stored, and never a row newer than the
  -- packet (another computer's book). Done
  -- before the bounds, so a packet that shrinks the book frees its room.
  foreach item in array items loop
    if item ->> 'kind' = 'crew list' and item ->> 'subject' = '1' then
      ch := item -> 'character';
      select c.id into char_id from public.characters c
      where c.player_id = dev.player_id
        and c.region = ch ->> 'region' and c.realm = ch ->> 'realm' and c.name = ch ->> 'name';
      if found and not exists (
        select 1 from public.crew_reports r
        where r.player_id = dev.player_id and r.character_id = char_id
          and r.kind = 'crew list' and r.subject = '1'
          and r.synced_at > public._packet_time(item ->> 'synced_at')
      ) then
        delete from public.crew_reports r
        where r.player_id = dev.player_id and r.character_id = char_id
          and not (r.kind = 'crew list' and r.subject = '1')
          and r.synced_at <= public._packet_time(item ->> 'synced_at')
          and not exists (
            select 1 from jsonb_array_elements(item #> '{body,keep}') k
            where k ->> 'kind' = r.kind and k ->> 'subject' = r.subject
          );
      end if;
    end if;
  end loop;

  -- Runs can overlap: an item older than the stored page 1 of its character
  -- is left out when that page does not name it (a player forgotten since),
  -- and a later list page older than it is left out whatever it names (it
  -- may hold a forgotten player). One run's items carry one time, so its own
  -- are never older than its page 1.
  items := array(
    select e.value from unnest(items) with ordinality e(value, n)
    where (e.value ->> 'kind' = 'crew list' and e.value ->> 'subject' = '1')
      or not exists (
        select 1 from public.crew_reports r
        join public.characters c on c.id = r.character_id
        where r.player_id = dev.player_id and r.kind = 'crew list' and r.subject = '1'
          and c.region = e.value -> 'character' ->> 'region'
          and c.realm = e.value -> 'character' ->> 'realm'
          and c.name = e.value -> 'character' ->> 'name'
          and r.synced_at > public._packet_time(e.value ->> 'synced_at')
          and (
            e.value ->> 'kind' = 'crew list'
            or not exists (
              select 1 from jsonb_array_elements(r.body -> 'keep') k
              where k ->> 'kind' = e.value ->> 'kind' and k ->> 'subject' = e.value ->> 'subject'
            )
          )
      )
    order by e.n
  );

  -- What the packet would add or replace, planned before the first write
  -- (as sync_reports does), so a refused call writes nothing.
  foreach item in array items loop
    ch := item -> 'character';
    key := jsonb_build_array(
      ch ->> 'region', ch ->> 'realm', ch ->> 'name', item ->> 'kind', item ->> 'subject'
    )::text;
    entry := planned -> key;
    if entry is null then
      select jsonb_build_object('at', r.synced_at, 'old', octet_length(r.body::text)) into entry
      from public.crew_reports r
      join public.characters c on c.id = r.character_id
      where r.player_id = dev.player_id and r.kind = item ->> 'kind'
        and r.subject = item ->> 'subject'
        and c.region = ch ->> 'region' and c.realm = ch ->> 'realm' and c.name = ch ->> 'name';
      entry := coalesce(entry, jsonb_build_object('old', 0, 'fresh', true));
    end if;
    if entry ->> 'at' is null
       or (entry ->> 'at')::timestamptz <= public._packet_time(item ->> 'synced_at') then
      entry := entry || jsonb_build_object(
        'at', public._packet_time(item ->> 'synced_at'),
        'new', octet_length((item -> 'body')::text)
      );
    end if;
    planned := planned || jsonb_build_object(key, entry);
  end loop;

  select count(*) into added from (
    select distinct
      e -> 'character' ->> 'region' as region,
      e -> 'character' ->> 'realm' as realm,
      e -> 'character' ->> 'name' as name
    from unnest(items) e
  ) k
  where not exists (
    select 1 from public.characters c
    where c.player_id = dev.player_id
      and c.region = k.region and c.realm = k.realm and c.name = k.name
  );
  if added > 0 and (
    select count(*) from public.characters c where c.player_id = dev.player_id
  ) + added > max_characters then
    raise exception 'a player keeps at most % characters', max_characters
      using errcode = '54000';
  end if;
  select coalesce(sum((p.value ->> 'new')::bigint - (p.value ->> 'old')::bigint), 0) into added
  from jsonb_each(planned) p where p.value ? 'new';
  if added > 0 and (
    select coalesce(sum(octet_length(r.body::text)), 0) from public.crew_reports r
    where r.player_id = dev.player_id
  ) + added > max_crew_bytes then
    raise exception 'a player''s crew book holds at most 32 MiB' using errcode = '54000';
  end if;
  select count(*) into added from jsonb_each(planned) p
  where p.value ? 'new' and p.value ? 'fresh';
  if added > 0 and (
    select count(*) from public.crew_reports r where r.player_id = dev.player_id
  ) + added > max_crew_rows then
    raise exception 'a player''s crew book holds at most % rows', max_crew_rows
      using errcode = '54000';
  end if;

  foreach item in array items loop
    ch := item -> 'character';

    insert into public.characters as c (player_id, region, realm, name)
    values (dev.player_id, ch ->> 'region', ch ->> 'realm', ch ->> 'name')
    on conflict (player_id, region, realm, name) do update set updated_at = now()
    returning c.id into char_id;

    row_id := null;
    insert into public.crew_reports as r
      (player_id, character_id, kind, subject, schema_version, body, synced_at)
    values (
      dev.player_id, char_id, item ->> 'kind', item ->> 'subject', item ->> 'schema_version',
      item -> 'body', public._packet_time(item ->> 'synced_at')
    )
    on conflict (player_id, character_id, kind, subject) do update set
      schema_version = excluded.schema_version,
      body = excluded.body,
      synced_at = excluded.synced_at,
      updated_at = now()
    where r.synced_at <= excluded.synced_at
    returning r.id into row_id;
    if row_id is not null then
      written := written + 1;
    end if;
  end loop;

  update public.devices d set last_seen_at = now() where d.id = dev.id;
  perform public._count_player_call(dev.player_id);
  insert into public.sync_log (player_id, device_id, schema_version, scopes, crew, packet_bytes)
  values (dev.player_id, dev.id, 1, array['crew'], written, bytes);

  delete from public.sync_log l
  where l.player_id = dev.player_id
    and l.received_at < now() - interval '10 minutes'
    and l.id not in (
      select k.id from public.sync_log k where k.player_id = dev.player_id
      order by k.id desc limit 1000
    );

  return jsonb_build_object('crew', written);
end;
$$;

revoke all on function public.sync_crew(text, jsonb) from public;
grant execute on function public.sync_crew(text, jsonb) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Plan kinds
-- ---------------------------------------------------------------------------

-- A player's key: one to 256 characters and at most 256 bytes (crewdb's
-- KEY_MAX_BYTES), as wowlab_core.syncplan holds it.
create function public._plan_key(v jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select public._plan_text(v, 1, 256, false) and octet_length(v #>> '{}') <= 256;
$$;

revoke all on function public._plan_key(jsonb) from public, anon;
grant execute on function public._plan_key(jsonb) to authenticated;

-- The body of one of this migration's kinds.
create function public._valid_plan_crew(kind text, body jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
begin
  if kind = 'crew_rate' then
    return public._plan_keys(body, array['player', 'rating'])
      and public._plan_key(body -> 'player')
      and (public._plan_null(body -> 'rating')
           or (jsonb_typeof(body -> 'rating') = 'string'
               and (body ->> 'rating') in ('good', 'bad')));
  elsif kind = 'crew_note' then
    return public._plan_keys(body, array['player', 'text'])
      and public._plan_key(body -> 'player')
      and (public._plan_null(body -> 'text')
           or (public._plan_text(body -> 'text', 1, 2000, false)
               and octet_length(body ->> 'text') <= 2000
               and (body ->> 'text') !~ '[|]'));
  elsif kind = 'crew_forget' then
    if not public._plan_keys(body, array['player', 'all'])
       or not public._plan_bool(body -> 'all')
       or not (public._plan_null(body -> 'player')
               or public._plan_key(body -> 'player')) then
      return false;
    end if;
    -- One player, or all: one of the two.
    return public._plan_null(body -> 'player') = (body -> 'all')::boolean;
  elsif kind in ('crew_send', 'crew_sync') then
    return public._plan_keys(body, array[]::text[]);
  end if;
  return false;
end;
$$;

revoke all on function public._valid_plan_crew(text, jsonb) from public, anon;
grant execute on function public._valid_plan_crew(text, jsonb) to authenticated;

-- A plan's body, by its kind: the earlier kinds as the install migration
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
  elsif kind in (
    'addons_pin', 'addons_update', 'addons_install', 'sv_remove_orphans', 'cvar_set',
    'snap_restore', 'undo', 'addon_lab', 'sv_merge'
  ) then
    return public._valid_plan_install(kind, body);
  elsif kind in ('crew_rate', 'crew_note', 'crew_forget', 'crew_send', 'crew_sync') then
    return public._valid_plan_crew(kind, body);
  end if;
  return public._valid_plan_data(kind, body);
end;
$$;

alter table public.plans drop constraint plans_kind_check;
alter table public.plans add constraint plans_kind_check check (kind in (
  'proposal', 'addons', 'profile',
  'note', 'link', 'practice_save', 'practice_goal', 'talents_save', 'looks_save',
  'profile_save', 'snap_create', 'market_sync', 'share_save',
  'addons_pin', 'addons_update', 'addons_install', 'sv_remove_orphans', 'cvar_set',
  'snap_restore', 'undo', 'addon_lab', 'sv_merge',
  'crew_rate', 'crew_note', 'crew_forget', 'crew_send', 'crew_sync'
));
