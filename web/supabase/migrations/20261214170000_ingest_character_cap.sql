-- M26-25: sync_ingest caps the characters a player holds.
--
-- sync_ingest as 20261214120000_final_updates.sql defines it, with one
-- change: it creates a character only while the player has fewer than 50,
-- and otherwise refuses the packet with errcode 54000, checked before the
-- upsert, so nothing of that packet is written. A packet naming a character
-- the player already has still goes through at the cap. The limit is the
-- same as sync_reports' (M26-11, 20261214130000_reports.sql, whose
-- max_characters constant is 50); keep the two equal. The final-update
-- `where` clause, every guard, the empty search_path and the grants are
-- unchanged.
--
-- (Since M26-28, 20261215100500_sync_bounds.sql: the race is closed by a lock on
-- the player's row, and matches, opponents, sync_log and a per-device rate are
-- bounded. The paragraphs below describe this migration as applied. Comment only.)
--
-- The check and its race are sync_reports' own: two concurrent calls can
-- each pass the count and leave the player one or two characters over 50.
-- A `for update` lock on the player's row before the count would close the
-- race in both functions.
--
-- Not bounded yet: the matches, match_opponents and sync_log rows a player
-- holds. The 1 MiB packet bound limits one call, not the total, and this cap
-- limits characters only. A per-device rate limit is left out because
-- `wowlab sync` sends a first sync's backlog as packets of at most 200 items
-- back to back. A per-player row or byte bound is a follow-up (M26-28).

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
begin
  if device_token is null or char_length(device_token) > 128 then
    raise exception 'invalid device token' using errcode = '28000';
  end if;
  select * into dev from public.devices d
  where d.token_hash = public._secret_hash(device_token) and d.revoked_at is null;
  if not found then
    raise exception 'invalid device token' using errcode = '28000';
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

  update public.devices d set last_seen_at = now() where d.id = dev.id;
  insert into public.sync_log (player_id, device_id, schema_version, scopes, matches, characters, packet_bytes)
  values (dev.player_id, dev.id, 1, scopes, written_matches, written_characters, bytes);

  return jsonb_build_object(
    'matches', written_matches, 'characters', written_characters, 'recaps', recaps
  );
end;
$$;

revoke all on function public.sync_ingest(text, jsonb) from public;
grant execute on function public.sync_ingest(text, jsonb) to anon, authenticated;
