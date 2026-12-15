-- M26-28: per-player storage bounds and a per-device rate limit for sync.
--
-- sync_ingest (as 20261214170000_ingest_character_cap.sql defines it),
-- sync_reports (as 20261214130000_reports.sql defines it) and redeem_invite
-- (as 20261213120000_init.sql defines it). The guards, the empty search_path
-- and the grants are unchanged.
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
--    Only accepted calls count: a refusal raises, and the raise would roll a
--    count back with everything else. So 3 keeps a refusal cheap.
-- 3. Both functions check every item, and every bound, before the first write:
--    5,000 matches, 100,000 match_opponents rows and 50 characters for
--    sync_ingest, 32 MiB of reports and 50 characters for sync_reports. The
--    bounds are counted from what is stored and what the packet would add or
--    replace, so a re-send of stored data adds nothing. The item checks
--    repeat the tables' check constraints, which stay as the backstop.
-- 4. Both functions keep a player's latest 1,000 sync_log rows, and prune
--    only rows older than 10 minutes.
-- 5. redeem_invite gives a player at most 10 devices that are not revoked.
--
-- 6. A second rate limit per player: 240 accepted calls in a 10-minute window,
--    over all the player's devices, in sync_rates. It hangs off auth.users, not
--    players or devices, and no player can read or write it, so deleting a
--    device (or the player's data) and redeeming a new invite starts nothing
--    afresh.
--
-- The bounds are per player too: a player's devices share them.

alter table public.devices
  add column rate_window_start timestamptz,
  add column rate_calls integer not null default 0;

create table public.sync_rates (
  player_id uuid primary key references auth.users (id) on delete cascade,
  window_start timestamptz not null,
  calls integer not null
);
alter table public.sync_rates enable row level security;
revoke all on table public.sync_rates from public, anon, authenticated;

-- One accepted call of the player's, in the same fixed window as a device's.
-- Called by the sync functions only, under the player's lock.
create function public._count_player_call(player uuid)
returns void
language sql
volatile
set search_path = ''
as $$
  insert into public.sync_rates as r (player_id, window_start, calls)
  values (player, now(), 1)
  on conflict (player_id) do update set
    window_start = case
      when r.window_start > now() - interval '10 minutes' then r.window_start
      else now() end,
    calls = case when r.window_start > now() - interval '10 minutes' then r.calls + 1 else 1 end;
$$;

revoke all on function public._count_player_call(uuid) from public, anon, authenticated;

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

-- Item checks, run before the first write. Each repeats the check constraints
-- of the table the item goes to; a cast or _packet_time raises on its own.
-- The name and realm rule is characters_public_text's (M26-09,
-- 20261214190000_battlenet_claims.sql), which the hosted database has.
create function public._valid_character_ref(v jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    (v ->> 'region') in ('us', 'eu', 'kr', 'tw', 'cn')
    and (v ->> 'name') ~ '^[^\x01-\x1f\x7f-\x9f\u2028\u2029\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]{1,64}$'
    and (v ->> 'realm') ~ '^[^\x01-\x1f\x7f-\x9f\u2028\u2029\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]{1,64}$',
    false
  );
$$;

create function public._valid_match_item(item jsonb)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (item ->> 'match_id') ~ '^[0-9a-f]{64}$'
    and (item ->> 'map_name') ~ '^[^\x01-\x1f\x21-\x26\x28-\x2c\x2e-\x40\x5b-\x60\x7b-\x7f\u0080-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]{1,64}$'
    and (item ->> 'kind') in ('battleground', 'arena')
    and coalesce((item ->> 'bracket') ~ '^[0-9]{1,2}(-[0-9]{1,2})?$', true)
    and coalesce((item ->> 'level')::integer between 1 and 100, true)
    and (item ->> 'duration_seconds')::integer between 0 and 86400
    and (item ->> 'result') in ('win', 'loss', 'draw', 'unknown')
    and (item ->> 'status') in ('provisional', 'final')
    and (item -> 'player' ->> 'damage')::bigint >= 0
    and (item -> 'player' ->> 'healing')::bigint >= 0
    and (item -> 'player' ->> 'killing_blows')::integer >= 0
    and (item -> 'player' ->> 'deaths')::integer >= 0
    and octet_length(item::text) <= 262144,
    false
  )
  and (
    jsonb_typeof(item -> 'team_score') is distinct from 'object'
    or coalesce(
      (item -> 'team_score' ->> 'player_team')::integer >= 0
      and (item -> 'team_score' ->> 'enemy_team')::integer >= 0,
      false
    )
  )
  and not exists (
    select 1 from jsonb_array_elements(coalesce(item -> 'classes', '[]'::jsonb)) e
    where not coalesce(
      (e ->> 'class_name') ~ '^[A-Z]{2,16}$'
      and (e ->> 'opponents')::integer >= 0
      and (e ->> 'wins')::integer >= 0
      and (e ->> 'losses')::integer >= 0,
      false
    )
  )
  and not exists (
    select 1 from jsonb_array_elements(coalesce(item -> 'opponents', '[]'::jsonb)) o
    where not coalesce(
      char_length(o ->> 'name') between 1 and 64
      and coalesce((o ->> 'class_name') ~ '^[A-Z]{2,16}$', true)
      and (o ->> 'fights')::integer >= 0
      and (o ->> 'wins')::integer >= 0
      and (o ->> 'losses')::integer >= 0,
      false
    )
  );
$$;

create function public._valid_report_item(item jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    (item ->> 'kind') in (
      'char show',
      'char gear',
      'char spells',
      'char simc',
      'char pvp',
      'char history',
      'char twink',
      'char binds',
      'char macros',
      'talents char',
      'binds list',
      'binds coach',
      'macros list',
      'macros check',
      'addons list',
      'addons check',
      'addons scan',
      'addons crashes',
      'addons errors',
      'addons usage',
      'addons updates',
      'sv list',
      'sv list --orphans',
      'sv list --unreadable',
      'log practice-trends',
      'market history',
      'state plan',
      'snap list',
      'doctor',
      'char kept',
      'char sim-export',
      'char advise',
      'live recap',
      'mcp log',
      'snap verify',
      'profile list',
      'filemap gaps',
      'install show',
      'log practice',
      'talents list',
      'looks list'
    )
    and (item ->> 'schema_version') ~ '^[0-9a-f]{16}$'
    and octet_length((item -> 'body')::text) <= 524288,
    false
  );
$$;

-- characters.snapshot, rebuilt from typed fields only; its check holds the shape.
create function public._build_snapshot(item jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'type', 'character',
    'character', jsonb_build_object(
      'name', item -> 'character' ->> 'name', 'realm', item -> 'character' ->> 'realm',
      'region', item -> 'character' ->> 'region'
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
$$;

revoke all on function public._valid_character_ref(jsonb) from public, anon, authenticated;
revoke all on function public._valid_match_item(jsonb) from public, anon, authenticated;
revoke all on function public._valid_report_item(jsonb) from public, anon, authenticated;
revoke all on function public._build_snapshot(jsonb) from public, anon, authenticated;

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
  items jsonb[];
  idx integer;
  mid text;
  planned jsonb := '{}'::jsonb;  -- match_id -> what the packet would leave
  entry jsonb;
  current_item jsonb;
  added bigint;
  max_characters constant integer := 50;
  max_calls constant integer := 120;
  max_player_calls constant integer := 240;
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
  if jsonb_typeof(packet -> 'scopes') is distinct from 'array'
     or jsonb_array_length(packet -> 'scopes') > 3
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

  -- Every item, then every bound, before the first write (M26-28): a refusal
  -- rolls back and is never counted against the rate, so it must cost little.
  items := array(select e.value from jsonb_array_elements(packet -> 'items') e);
  for idx in 1 .. cardinality(items) loop
    item := items[idx];
    if jsonb_typeof(item) <> 'object' or jsonb_typeof(item -> 'character') <> 'object' then
      raise exception 'item is not an object with a character' using errcode = '22023';
    end if;
    if not public._valid_character_ref(item -> 'character') then
      raise exception 'character is malformed' using errcode = '22023';
    end if;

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
      if not public._valid_match_item(item) then
        raise exception 'match is malformed' using errcode = '22023';
      end if;
      perform public._packet_time(item ->> 'started_at');

      -- What the upsert below would do to this match_id.
      mid := item ->> 'match_id';
      entry := planned -> mid;
      if entry is null then
        select jsonb_build_object(
          'stored', true, 'status', m.status,
          'old', (select count(*) from public.match_opponents o where o.match_id = m.id)
        ) into entry
        from public.matches m where m.player_id = dev.player_id and m.match_id = mid;
        entry := coalesce(entry, jsonb_build_object('stored', false, 'old', 0));
      end if;
      current_item := null;
      if entry ->> 'status' = 'final' and item ->> 'status' = 'final' then
        if entry ? 'at' then
          current_item := items[(entry ->> 'at')::integer];
        else
          select m.summary into current_item
          from public.matches m where m.player_id = dev.player_id and m.match_id = mid;
        end if;
      end if;
      if entry ->> 'status' is null
         or entry ->> 'status' = 'provisional'
         or (item ->> 'status' = 'final' and current_item is distinct from item) then
        entry := entry || jsonb_build_object(
          'at', idx, 'status', item ->> 'status',
          'new', coalesce(jsonb_array_length(item -> 'opponents'), 0)
        );
      end if;
      planned := planned || jsonb_build_object(mid, entry);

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
      snap := public._build_snapshot(item);
      if not public._valid_snapshot(snap) then
        raise exception 'character snapshot is malformed' using errcode = '22023';
      end if;
      perform public._packet_time(item ->> 'taken_at');

    else
      raise exception 'unknown item type' using errcode = '22023';
    end if;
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
  select count(*) into added
  from jsonb_each(planned) p where not (p.value ->> 'stored')::boolean;
  if added > 0 and (
    select count(*) from public.matches m where m.player_id = dev.player_id
  ) + added > max_matches then
    raise exception 'a player keeps at most % matches', max_matches using errcode = '54000';
  end if;
  select coalesce(sum((p.value ->> 'new')::integer - (p.value ->> 'old')::integer), 0) into added
  from jsonb_each(planned) p where p.value ? 'at';
  if added > 0 and (
    select count(*) from public.match_opponents o where o.player_id = dev.player_id
  ) + added > max_opponents then
    raise exception 'a player keeps at most % match opponents', max_opponents
      using errcode = '54000';
  end if;

  foreach item in array items loop
    ch := item -> 'character';

    insert into public.characters as c (player_id, region, realm, name)
    values (dev.player_id, ch ->> 'region', ch ->> 'realm', ch ->> 'name')
    on conflict (player_id, region, realm, name) do update set updated_at = now()
    returning c.id into char_id;

    if item ->> 'type' = 'match' then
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

    else
      snap := public._build_snapshot(item);
      update public.characters c set
        level = (item ->> 'level')::integer,
        class_name = item ->> 'class_name',
        snapshot = snap,
        snapshot_at = public._packet_time(item ->> 'taken_at'),
        updated_at = now()
      where c.id = char_id
        and (c.snapshot_at is null or c.snapshot_at <= public._packet_time(item ->> 'taken_at'));
      written_characters := written_characters + 1;
    end if;
  end loop;

  update public.devices d set last_seen_at = now() where d.id = dev.id;
  perform public._count_player_call(dev.player_id);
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
  items jsonb[];
  idx integer;
  key text;
  planned jsonb := '{}'::jsonb;  -- (character, kind) -> what the packet would leave
  entry jsonb;
  added bigint;
  max_characters constant integer := 50;
  max_calls constant integer := 120;
  max_player_calls constant integer := 240;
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
  if packet -> 'scopes' is distinct from '["reports"]'::jsonb then
    raise exception 'a reports packet has the reports scope alone' using errcode = '42501';
  end if;
  if jsonb_typeof(packet -> 'items') is distinct from 'array'
     or jsonb_array_length(packet -> 'items') > 200 then
    raise exception 'packet needs at most 200 items' using errcode = '22023';
  end if;

  -- Every item, then every bound, before the first write, as in sync_ingest.
  items := array(select e.value from jsonb_array_elements(packet -> 'items') e);
  for idx in 1 .. cardinality(items) loop
    item := items[idx];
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
    if not public._valid_character_ref(ch) then
      raise exception 'character is malformed' using errcode = '22023';
    end if;
    if not public._valid_report_item(item) then
      raise exception 'report is malformed' using errcode = '22023';
    end if;
    perform public._packet_time(item ->> 'synced_at');

    -- What the upsert below would do to this character's report of this kind.
    key := jsonb_build_array(ch ->> 'region', ch ->> 'realm', ch ->> 'name', item ->> 'kind')::text;
    entry := planned -> key;
    if entry is null then
      select jsonb_build_object('at', r.synced_at, 'old', octet_length(r.body::text)) into entry
      from public.reports r
      join public.characters c on c.id = r.character_id
      where r.player_id = dev.player_id and r.kind = item ->> 'kind'
        and c.region = ch ->> 'region' and c.realm = ch ->> 'realm' and c.name = ch ->> 'name';
      entry := coalesce(entry, jsonb_build_object('old', 0));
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
    select coalesce(sum(octet_length(r.body::text)), 0) from public.reports r
    where r.player_id = dev.player_id
  ) + added > max_report_bytes then
    raise exception 'a player''s reports hold at most 32 MiB' using errcode = '54000';
  end if;

  foreach item in array items loop
    ch := item -> 'character';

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

  update public.devices d set last_seen_at = now() where d.id = dev.id;
  perform public._count_player_call(dev.player_id);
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

create or replace function public.redeem_invite(code text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  invite public.invites%rowtype;
  token text;
  device uuid;
  max_devices constant integer := 10;
begin
  if code is null or char_length(code) > 128 then
    raise exception 'invalid invite' using errcode = '28000';
  end if;
  select * into invite from public.invites i
  where i.code_hash = public._secret_hash(code)
  for update;
  if not found or invite.used_at is not null or invite.expires_at <= now() then
    raise exception 'invalid invite' using errcode = '28000';
  end if;
  -- The player's lock, so two invites redeemed at once cannot both pass.
  perform 1 from public.players p where p.id = invite.player_id for no key update;
  if (
    select count(*) from public.devices d
    where d.player_id = invite.player_id and d.revoked_at is null
  ) >= max_devices then
    raise exception 'a player keeps at most % devices; remove one first', max_devices
      using errcode = '54000';
  end if;
  token := public._new_secret('wld_');
  insert into public.devices (player_id, token_hash)
  values (invite.player_id, public._secret_hash(token))
  returning id into device;
  update public.invites set used_at = now(), device_id = device where id = invite.id;
  return token;
end;
$$;

revoke all on function public.redeem_invite(text) from public;
grant execute on function public.redeem_invite(text) to anon, authenticated;
