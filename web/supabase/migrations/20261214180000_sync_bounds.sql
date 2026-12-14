-- M26-28: per-player storage bounds and a per-device rate limit for sync.
--
-- sync_ingest (as 20261214170000_ingest_character_cap.sql defines it) and
-- sync_reports (as 20261214130000_reports.sql defines it), each with the
-- same four additions; every other line, guard, the empty search_path and
-- the grants are unchanged:
--
-- 1. A `for no key update` lock on the player's row, taken right after the device
--    token is checked. It closes the race in the 50-character cap (two
--    concurrent calls could each pass the count and leave the player over)
--    and makes the bounds below exact. Calls of one player run one at a time.
-- 2. A per-device rate limit: a call is refused (errcode 54000) when the
--    device already has 120 accepted calls in its current 10-minute window.
--    The count lives on the device's row (rate_window_start, rate_calls),
--    which a trigger on sync_log inserts keeps; the player can delete their
--    sync_log rows (sync_log_delete_own) but cannot write devices, so
--    neither deleting the log nor other devices' pruning resets a rate. It
--    is a fixed window: the window starts at the first call after the last
--    one ended. A first
--    sync's backlog, packets of up to 200 items back to back, is the burst
--    it must pass: 120 packets are 24,000 items.
-- 3. sync_ingest refuses (54000, nothing of the packet written) a packet
--    after which the player would hold more than 5,000 matches or 100,000
--    match_opponents rows. A match already stored is an upsert and adds none.
-- 4. Both functions keep a player's latest 1,000 sync_log rows, and prune
--    only rows older than 10 minutes.
--
-- Counts are checked per player, not per device: a player's devices share
-- the bounds, and each device has its own rate.

alter table public.devices
  add column rate_window_start timestamptz,
  add column rate_calls integer not null default 0;

create function public._count_device_call()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.device_id is not null then
    update public.devices d set
      rate_window_start = case
        when d.rate_window_start > now() - interval '10 minutes' then d.rate_window_start
        else now() end,
      rate_calls = case
        when d.rate_window_start > now() - interval '10 minutes' then d.rate_calls + 1
        else 1 end
    where d.id = new.device_id;
  end if;
  return null;
end;
$$;

create trigger sync_log_count_device_call
  after insert on public.sync_log
  for each row execute function public._count_device_call();

create or replace function public.sync_ingest(device_token text, packet jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  dev public.devices%rowtype;
  scopes text[];
  item jsonb;
  ch jsonb;
  snap jsonb;
  char_id uuid;
  recap_id uuid;
  written_matches integer := 0;
  written_characters integer := 0;
  recaps jsonb := '[]'::jsonb;
  bytes integer;
  max_characters constant integer := 50;
  max_calls constant integer := 120;
  max_matches constant integer := 5000;
  max_opponents constant integer := 100000;
begin
  if device_token is null or char_length(device_token) > 128 then
    raise exception 'invalid device token' using errcode = '28000';
  end if;
  select * into dev from public.devices d
  where d.token_hash = public._secret_hash(device_token) and d.revoked_at is null;
  if not found then
    raise exception 'invalid device token' using errcode = '28000';
  end if;

  -- One call per player at a time (M26-28). The lock on the player's row
  -- makes the character count below, the row bounds and the rate count see
  -- every committed call, so two concurrent packets cannot both pass a cap.
  perform 1 from public.players p where p.id = dev.player_id for no key update;
  -- Read the device again behind the lock: its rate columns (and revoked_at)
  -- may have moved while this call waited.
  select * into dev from public.devices d where d.id = dev.id and d.revoked_at is null;
  if not found then
    raise exception 'invalid device token' using errcode = '28000';
  end if;

  -- A device's rate: at most max_calls accepted calls in a 10-minute window
  -- (counted on the device's row by the sync_log trigger, not from sync_log). A
  -- first sync's backlog (200 items a packet, back to back) fits the burst.
  if dev.rate_window_start > now() - interval '10 minutes' and dev.rate_calls >= max_calls then
    raise exception 'this device syncs too often; try again in a few minutes'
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
  if jsonb_typeof(packet -> 'scopes') is distinct from 'array'
     or jsonb_typeof(packet -> 'items') is distinct from 'array'
     or jsonb_array_length(packet -> 'items') > 200 then
    raise exception 'packet needs scopes and at most 200 items' using errcode = '22023';
  end if;
  select coalesce(array_agg(s), '{}') into scopes
  from jsonb_array_elements_text(packet -> 'scopes') s;
  if not scopes <@ array['matches', 'gear_talents', 'binds_macros']
     or cardinality(scopes) = 0 then
    raise exception 'unknown scope' using errcode = '22023';
  end if;

  for item in select value from jsonb_array_elements(packet -> 'items') loop
    if jsonb_typeof(item) <> 'object' or jsonb_typeof(item -> 'character') <> 'object' then
      raise exception 'item is not an object with a character' using errcode = '22023';
    end if;
    ch := item -> 'character';

    if not exists (
      select 1 from public.characters c
      where c.player_id = dev.player_id
        and c.region = ch ->> 'region' and c.realm = ch ->> 'realm' and c.name = ch ->> 'name'
    ) and (
      select count(*) from public.characters c where c.player_id = dev.player_id
    ) >= max_characters then
      raise exception 'a player keeps at most % characters', max_characters
        using errcode = '54000';
    end if;

    insert into public.characters as c (player_id, region, realm, name)
    values (dev.player_id, ch ->> 'region', ch ->> 'realm', ch ->> 'name')
    on conflict (player_id, region, realm, name) do update set updated_at = now()
    returning c.id into char_id;

    if item ->> 'type' = 'match' then
      if not 'matches' = any (scopes) then
        raise exception 'scope matches not granted' using errcode = '42501';
      end if;
      if jsonb_typeof(item -> 'player') <> 'object'
         or coalesce(jsonb_typeof(item -> 'opponents'), 'array') <> 'array'
         or coalesce(jsonb_array_length(item -> 'opponents'), 0) > 80
         or coalesce(jsonb_typeof(item -> 'killers'), 'array') <> 'array'
         or coalesce(jsonb_array_length(item -> 'killers'), 0) > 80
         or coalesce(jsonb_typeof(item -> 'classes'), 'array') <> 'array'
         or coalesce(jsonb_array_length(item -> 'classes'), 0) > 80
         or coalesce(jsonb_typeof(item -> 'team_score'), 'null') not in ('object', 'null') then
        raise exception 'match is malformed' using errcode = '22023';
      end if;

      recap_id := null;
      insert into public.matches as m (
        player_id, character_id, match_id, map_name, kind, bracket, level,
        started_at, duration_seconds, result, status,
        damage, healing, killing_blows, deaths, classes, team_score, summary
      ) values (
        dev.player_id, char_id, item ->> 'match_id', item ->> 'map_name',
        item ->> 'kind', item ->> 'bracket', (item ->> 'level')::integer,
        public._packet_time(item ->> 'started_at'), (item ->> 'duration_seconds')::integer,
        item ->> 'result', item ->> 'status',
        (item -> 'player' ->> 'damage')::bigint, (item -> 'player' ->> 'healing')::bigint,
        (item -> 'player' ->> 'killing_blows')::integer,
        (item -> 'player' ->> 'deaths')::integer,
        (
          select coalesce(jsonb_agg(jsonb_build_object(
            'class_name', e ->> 'class_name',
            'opponents', (e ->> 'opponents')::integer,
            'wins', (e ->> 'wins')::integer,
            'losses', (e ->> 'losses')::integer
          ) order by ord), '[]'::jsonb)
          from jsonb_array_elements(coalesce(item -> 'classes', '[]'::jsonb))
            with ordinality as x (e, ord)
        ),
        case when jsonb_typeof(item -> 'team_score') = 'object' then jsonb_build_object(
          'player_team', (item -> 'team_score' ->> 'player_team')::integer,
          'enemy_team', (item -> 'team_score' ->> 'enemy_team')::integer
        ) end,
        item
      )
      on conflict (player_id, match_id) do update set
        map_name = excluded.map_name, kind = excluded.kind,
        bracket = excluded.bracket, level = excluded.level,
        started_at = excluded.started_at, duration_seconds = excluded.duration_seconds,
        result = excluded.result, status = excluded.status,
        damage = excluded.damage, healing = excluded.healing,
        killing_blows = excluded.killing_blows, deaths = excluded.deaths,
        classes = excluded.classes, team_score = excluded.team_score,
        summary = excluded.summary, updated_at = now()
      where m.status = 'provisional'
         or (excluded.status = 'final' and m.summary is distinct from excluded.summary)
      returning m.id into recap_id;

      if recap_id is not null then
        delete from public.match_opponents o where o.match_id = recap_id;
        insert into public.match_opponents (match_id, player_id, name, class_name, fights, wins, losses)
        select recap_id, dev.player_id, o ->> 'name', o ->> 'class_name',
               (o ->> 'fights')::integer, (o ->> 'wins')::integer, (o ->> 'losses')::integer
        from jsonb_array_elements(coalesce(item -> 'opponents', '[]'::jsonb)) o;
        written_matches := written_matches + 1;
      else
        select m.id into recap_id from public.matches m
        where m.player_id = dev.player_id and m.match_id = item ->> 'match_id';
      end if;
      recaps := recaps || jsonb_build_array(
        jsonb_build_object('match_id', item ->> 'match_id', 'recap_id', recap_id)
      );

    elsif item ->> 'type' = 'character' then
      if (item ? 'gear' and item -> 'gear' <> 'null'::jsonb
          or item ? 'talents' and item -> 'talents' <> 'null'::jsonb)
         and not 'gear_talents' = any (scopes) then
        raise exception 'scope gear_talents not granted' using errcode = '42501';
      end if;
      if item ? 'binds' and item -> 'binds' <> 'null'::jsonb
         and not 'binds_macros' = any (scopes) then
        raise exception 'scope binds_macros not granted' using errcode = '42501';
      end if;
      if octet_length(item::text) > 65536 then
        raise exception 'character snapshot is too large' using errcode = '54000';
      end if;
      if coalesce(jsonb_typeof(item -> 'gear'), 'null') not in ('array', 'null')
         or coalesce(jsonb_typeof(item -> 'talents'), 'null') not in ('string', 'null')
         or coalesce(jsonb_typeof(item -> 'binds'), 'null') not in ('object', 'null')
         or exists (
           select 1 from jsonb_array_elements(
             case when jsonb_typeof(item -> 'gear') = 'array' then item -> 'gear' else '[]' end
           ) e
           where jsonb_typeof(e) <> 'object'
             or coalesce(jsonb_typeof(e -> 'gem_ids'), 'array') <> 'array'
         ) then
        raise exception 'character snapshot is malformed' using errcode = '22023';
      end if;
      -- Rebuilt from typed fields only; characters.snapshot's check holds the shape.
      snap := jsonb_build_object(
        'type', 'character',
        'character', jsonb_build_object(
          'name', ch ->> 'name', 'realm', ch ->> 'realm', 'region', ch ->> 'region'
        ),
        'taken_at', item ->> 'taken_at',
        'level', (item ->> 'level')::integer,
        'class_name', item ->> 'class_name',
        'gear', case when jsonb_typeof(item -> 'gear') = 'array' then (
          select coalesce(jsonb_agg(jsonb_build_object(
            'slot', e ->> 'slot',
            'item_id', (e ->> 'item_id')::integer,
            'enchant_id', (e ->> 'enchant_id')::integer,
            'gem_ids', (
              select coalesce(jsonb_agg((g #>> '{}')::integer order by gord), '[]'::jsonb)
              from jsonb_array_elements(coalesce(e -> 'gem_ids', '[]'::jsonb))
                with ordinality as gx (g, gord)
            )
          ) order by ord), '[]'::jsonb)
          from jsonb_array_elements(item -> 'gear') with ordinality as x (e, ord)
        ) end,
        'talents', item -> 'talents',
        'binds', case when jsonb_typeof(item -> 'binds') = 'object' then jsonb_build_object(
          'binds', (item -> 'binds' ->> 'binds')::integer,
          'account_macros', (item -> 'binds' ->> 'account_macros')::integer,
          'character_macros', (item -> 'binds' ->> 'character_macros')::integer
        ) end
      );
      if not public._valid_snapshot(snap) then
        raise exception 'character snapshot is malformed' using errcode = '22023';
      end if;
      update public.characters c set
        level = (item ->> 'level')::integer,
        class_name = item ->> 'class_name',
        snapshot = snap,
        snapshot_at = public._packet_time(item ->> 'taken_at'),
        updated_at = now()
      where c.id = char_id
        and (c.snapshot_at is null or c.snapshot_at <= public._packet_time(item ->> 'taken_at'));
      written_characters := written_characters + 1;

    else
      raise exception 'unknown item type' using errcode = '22023';
    end if;
  end loop;

  -- Checked once the packet is in: past a bound, the raise undoes it all.
  if (select count(*) from public.matches m where m.player_id = dev.player_id) > max_matches then
    raise exception 'a player keeps at most % matches', max_matches using errcode = '54000';
  end if;
  if (
    select count(*) from public.match_opponents o where o.player_id = dev.player_id
  ) > max_opponents then
    raise exception 'a player keeps at most % match opponents', max_opponents
      using errcode = '54000';
  end if;

  update public.devices d set last_seen_at = now() where d.id = dev.id;
  insert into public.sync_log (player_id, device_id, schema_version, scopes, matches, characters, packet_bytes)
  values (dev.player_id, dev.id, 1, scopes, written_matches, written_characters, bytes);

  -- The log keeps a player's latest 1,000 rows; older ones go (the rate
  -- count looks 10 minutes back, never that far).
  delete from public.sync_log l
  where l.player_id = dev.player_id
    and l.received_at < now() - interval '10 minutes'
    and l.id not in (
      select k.id from public.sync_log k where k.player_id = dev.player_id
      order by k.id desc limit 1000
    );

  return jsonb_build_object(
    'matches', written_matches, 'characters', written_characters, 'recaps', recaps
  );
end;
$$;

revoke all on function public.sync_ingest(text, jsonb) from public;
grant execute on function public.sync_ingest(text, jsonb) to anon, authenticated;

create or replace function public.sync_reports(device_token text, packet jsonb)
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
  report_id uuid;
  written integer := 0;
  bytes integer;
  max_characters constant integer := 50;
  max_calls constant integer := 120;
  max_report_bytes constant bigint := 33554432;
begin
  if device_token is null or char_length(device_token) > 128 then
    raise exception 'invalid device token' using errcode = '28000';
  end if;
  select * into dev from public.devices d
  where d.token_hash = public._secret_hash(device_token) and d.revoked_at is null;
  if not found then
    raise exception 'invalid device token' using errcode = '28000';
  end if;

  -- One call per player at a time (M26-28). The lock on the player's row
  -- makes the character count below, the row bounds and the rate count see
  -- every committed call, so two concurrent packets cannot both pass a cap.
  perform 1 from public.players p where p.id = dev.player_id for no key update;
  -- Read the device again behind the lock: its rate columns (and revoked_at)
  -- may have moved while this call waited.
  select * into dev from public.devices d where d.id = dev.id and d.revoked_at is null;
  if not found then
    raise exception 'invalid device token' using errcode = '28000';
  end if;

  -- A device's rate: at most max_calls accepted calls in a 10-minute window
  -- (counted on the device's row by the sync_log trigger, not from sync_log). A
  -- first sync's backlog (200 items a packet, back to back) fits the burst.
  if dev.rate_window_start > now() - interval '10 minutes' and dev.rate_calls >= max_calls then
    raise exception 'this device syncs too often; try again in a few minutes'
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
  if packet -> 'scopes' is distinct from '["reports"]'::jsonb then
    raise exception 'a reports packet has the reports scope alone' using errcode = '42501';
  end if;
  if jsonb_typeof(packet -> 'items') is distinct from 'array'
     or jsonb_array_length(packet -> 'items') > 200 then
    raise exception 'packet needs at most 200 items' using errcode = '22023';
  end if;

  for item in select value from jsonb_array_elements(packet -> 'items') loop
    if jsonb_typeof(item) <> 'object' or jsonb_typeof(item -> 'character') <> 'object' then
      raise exception 'item is not an object with a character' using errcode = '22023';
    end if;
    if item ->> 'type' is distinct from 'report' then
      raise exception 'item is not a report' using errcode = '22023';
    end if;
    if jsonb_typeof(item -> 'kind') is distinct from 'string'
       or jsonb_typeof(item -> 'schema_version') is distinct from 'string'
       or jsonb_typeof(item -> 'synced_at') is distinct from 'string'
       or jsonb_typeof(item -> 'body') is distinct from 'object' then
      raise exception 'report is malformed' using errcode = '22023';
    end if;
    ch := item -> 'character';

    if not exists (
      select 1 from public.characters c
      where c.player_id = dev.player_id
        and c.region = ch ->> 'region' and c.realm = ch ->> 'realm' and c.name = ch ->> 'name'
    ) and (
      select count(*) from public.characters c where c.player_id = dev.player_id
    ) >= max_characters then
      raise exception 'a player keeps at most % characters', max_characters
        using errcode = '54000';
    end if;

    insert into public.characters as c (player_id, region, realm, name)
    values (dev.player_id, ch ->> 'region', ch ->> 'realm', ch ->> 'name')
    on conflict (player_id, region, realm, name) do update set updated_at = now()
    returning c.id into char_id;

    report_id := null;
    insert into public.reports as r (player_id, character_id, kind, schema_version, body, synced_at)
    values (
      dev.player_id, char_id, item ->> 'kind', item ->> 'schema_version', item -> 'body',
      public._packet_time(item ->> 'synced_at')
    )
    on conflict (player_id, character_id, kind) do update set
      schema_version = excluded.schema_version,
      body = excluded.body,
      synced_at = excluded.synced_at,
      updated_at = now()
    where r.synced_at <= excluded.synced_at
    returning r.id into report_id;
    if report_id is not null then
      written := written + 1;
    end if;
  end loop;

  -- Checked once the packet is in: past the cap, the raise undoes it all.
  if (
    select coalesce(sum(octet_length(r.body::text)), 0) from public.reports r
    where r.player_id = dev.player_id
  ) > max_report_bytes then
    raise exception 'a player''s reports hold at most 32 MiB' using errcode = '54000';
  end if;

  update public.devices d set last_seen_at = now() where d.id = dev.id;
  insert into public.sync_log (player_id, device_id, schema_version, scopes, reports, packet_bytes)
  values (dev.player_id, dev.id, 1, array['reports'], written, bytes);

  -- The log keeps a player's latest 1,000 rows; older ones go (the rate
  -- count looks 10 minutes back, never that far).
  delete from public.sync_log l
  where l.player_id = dev.player_id
    and l.received_at < now() - interval '10 minutes'
    and l.id not in (
      select k.id from public.sync_log k where k.player_id = dev.player_id
      order by k.id desc limit 1000
    );

  return jsonb_build_object('reports', written);
end;
$$;

revoke all on function public.sync_reports(text, jsonb) from public;
grant execute on function public.sync_reports(text, jsonb) to anon, authenticated;
