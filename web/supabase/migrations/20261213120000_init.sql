-- The battleground companion's first schema (M26-05; ADR-0050).
--
-- Tables: players, characters, matches, match_opponents, devices, invites,
-- sync_log. Every table has row-level security; a signed-in player selects
-- and deletes only their own rows, every other write goes through the
-- security-definer functions below, and every row cascades from players,
-- which cascades from auth.users (ADR-0050 decision 8).
--
-- Opponent names (match_opponents, and the killers and opponents inside
-- matches.summary) are private to the uploader (ADR-0050 decision 7). The
-- public recap is the view public_recaps, read only through
-- public_recap(id), so a recap is readable by anyone holding its random id
-- and the recaps cannot be listed. It names a character only once the
-- character is claimed (characters.claimed).
--
-- Writes from the companion and `wowlab sync` go through sync_ingest(), and a
-- device token comes from redeem_invite(); both are security definer with an
-- empty search_path and no dynamic SQL. Only token and code hashes are kept.
--
-- The packet's shape is wowlab_core.syncpacket (schema_version 1); this file
-- checks the same bounds again, because the site must not trust its client.
--
-- Public text is held to tokens where it can be: class names are the client's
-- uppercase class tokens and a bracket is a level range. map_name is the one
-- residual free text a public recap shows that the uploader controls (the
-- client's map name, which may be localized): it is capped at 64 characters
-- of letters, spaces, ' and -, with non-ASCII letters allowed for other
-- locales and no other ASCII, control or bidi character. The page must still
-- render it as text, never as markup.

-- ---------------------------------------------------------------------------
-- Shape checks: the public jsonb columns hold only typed, bounded fields, so
-- nothing a client adds (a name, a killer) can reach a public recap.
-- ---------------------------------------------------------------------------

-- A non-negative JSON integer below 2^31.
create function public._is_count(v jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select v is not null and jsonb_typeof(v) = 'number'
    and v::text ~ '^[0-9]{1,10}$' and v::text::bigint <= 2147483647;
$$;

-- matches.classes: at most 80 objects of exactly
-- {class_name: an uppercase class token, opponents, wins, losses: counts}.
create function public._valid_classes(v jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(v) = 'array' and jsonb_array_length(v) <= 80
    and not exists (
      select 1 from jsonb_array_elements(v) e
      where jsonb_typeof(e) <> 'object'
        or (select array_agg(k order by k) from jsonb_object_keys(e) k)
          <> array['class_name', 'losses', 'opponents', 'wins']
        or jsonb_typeof(e -> 'class_name') <> 'string'
        or (e ->> 'class_name') !~ '^[A-Z]{2,16}$'
        or not public._is_count(e -> 'opponents')
        or not public._is_count(e -> 'wins')
        or not public._is_count(e -> 'losses')
    );
$$;

-- matches.team_score: null, or exactly {player_team, enemy_team: counts}.
create function public._valid_team_score(v jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select v is null or (
    jsonb_typeof(v) = 'object'
    and (select array_agg(k order by k) from jsonb_object_keys(v) k)
      = array['enemy_team', 'player_team']
    and public._is_count(v -> 'player_team')
    and public._is_count(v -> 'enemy_team')
  );
$$;

-- characters.snapshot: exactly the CharacterSnapshot of wowlab_core.syncpacket,
-- as sync_ingest rebuilds it. gear is null or at most 19 items, one per slot
-- of the closed slot list; talents null or an export or points string; binds
-- null or three counts. Keep in step with the Pydantic model.
create function public._valid_gear_item(e jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(e) = 'object'
    and (select array_agg(k order by k) from jsonb_object_keys(e) k)
      = array['enchant_id', 'gem_ids', 'item_id', 'slot']
    and jsonb_typeof(e -> 'slot') = 'string'
    and (e ->> 'slot') = any (array['head', 'neck', 'shoulder', 'shirt', 'chest', 'waist', 'legs', 'feet', 'wrist', 'hands', 'finger1', 'finger2', 'trinket1', 'trinket2', 'back', 'main_hand', 'off_hand', 'ranged', 'tabard'])
    and public._is_count(e -> 'item_id') and (e ->> 'item_id')::bigint >= 1
    and (jsonb_typeof(e -> 'enchant_id') = 'null' or public._is_count(e -> 'enchant_id'))
    and jsonb_typeof(e -> 'gem_ids') = 'array'
    and jsonb_array_length(e -> 'gem_ids') <= 4
    and not exists (
      select 1 from jsonb_array_elements(e -> 'gem_ids') g
      where not public._is_count(g) or (g #>> '{}')::bigint < 1
    );
$$;

create function public._valid_snapshot(v jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select v is null or (
    jsonb_typeof(v) = 'object'
    and (select array_agg(k order by k) from jsonb_object_keys(v) k)
      = array['binds', 'character', 'class_name', 'gear', 'level', 'taken_at', 'talents', 'type']
    and v ->> 'type' = 'character'
    and jsonb_typeof(v -> 'character') = 'object'
    and (select array_agg(k order by k) from jsonb_object_keys(v -> 'character') k)
      = array['name', 'realm', 'region']
    and jsonb_typeof(v -> 'taken_at') = 'string'
    and public._is_count(v -> 'level') and (v ->> 'level')::integer between 1 and 100
    and jsonb_typeof(v -> 'class_name') = 'string' and (v ->> 'class_name') ~ '^[A-Z]{2,16}$'
    and (jsonb_typeof(v -> 'talents') = 'null'
      or (jsonb_typeof(v -> 'talents') = 'string'
        -- Postgres caps a regex bound at 255, so the length is checked apart.
        and (v ->> 'talents') ~ '^[A-Za-z0-9+/=._:-]+$'
        and char_length(v ->> 'talents') <= 512))
    and (jsonb_typeof(v -> 'gear') = 'null' or (
      jsonb_typeof(v -> 'gear') = 'array'
      and jsonb_array_length(v -> 'gear') <= 19
      and not exists (
        select 1 from jsonb_array_elements(v -> 'gear') e where not public._valid_gear_item(e)
      )
      and (select count(distinct e ->> 'slot') from jsonb_array_elements(v -> 'gear') e)
        = jsonb_array_length(v -> 'gear')
    ))
    and (jsonb_typeof(v -> 'binds') = 'null' or (
      jsonb_typeof(v -> 'binds') = 'object'
      and (select array_agg(k order by k) from jsonb_object_keys(v -> 'binds') k)
        = array['account_macros', 'binds', 'character_macros']
      and public._is_count(v -> 'binds' -> 'binds')
      and public._is_count(v -> 'binds' -> 'account_macros')
      and public._is_count(v -> 'binds' -> 'character_macros')
      and (v -> 'binds' ->> 'binds')::bigint <= 1000000
      and (v -> 'binds' ->> 'account_macros')::bigint <= 1000000
      and (v -> 'binds' ->> 'character_macros')::bigint <= 1000000
    ))
  );
$$;

-- A packet time: ISO-8601 with a date, a time and an offset, and finite.
-- Refuses 'infinity', 'now', 'today' and zone-less text, which a bare cast takes.
create function public._packet_time(v text)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
declare
  at timestamptz;
begin
  if v is null
     or v !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$' then
    raise exception 'time is not ISO-8601 with an offset' using errcode = '22007';
  end if;
  at := v::timestamptz;
  if not isfinite(at) then
    raise exception 'time is not finite' using errcode = '22007';
  end if;
  return at;
end;
$$;

revoke all on function public._is_count(jsonb) from public, anon, authenticated;
revoke all on function public._valid_classes(jsonb) from public, anon, authenticated;
revoke all on function public._valid_team_score(jsonb) from public, anon, authenticated;
revoke all on function public._packet_time(text) from public, anon, authenticated;
revoke all on function public._valid_gear_item(jsonb) from public, anon, authenticated;
revoke all on function public._valid_snapshot(jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.players (
  id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.characters (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players (id) on delete cascade,
  region text not null check (region in ('us', 'eu', 'kr', 'tw', 'cn')),
  realm text not null check (char_length(realm) between 1 and 64),
  name text not null check (char_length(name) between 1 and 64),
  level integer check (level between 1 and 100),
  class_name text check (class_name ~ '^[A-Z]{2,16}$'),
  -- Whether the player has proved the character is theirs. Until then a
  -- public recap names it only as "an unclaimed character". Claiming comes
  -- with Battle.net sign-in (M26-09) or the companion's proof from the
  -- install; nothing sets it yet.
  claimed boolean not null default false,
  -- Rebuilt by sync_ingest from typed fields only and held to that shape here.
  snapshot jsonb check (
    octet_length(snapshot::text) <= 65536 and public._valid_snapshot(snapshot)
  ),
  snapshot_at timestamptz check (snapshot_at is null or isfinite(snapshot_at)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (player_id, region, realm, name),
  unique (id, player_id)
);

create table public.matches (
  -- The recap's share id: random, so a link cannot be guessed from the match.
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players (id) on delete cascade,
  character_id uuid not null,
  -- The packet's stable match id (a SHA-256 of character, map and start).
  match_id text not null check (match_id ~ '^[0-9a-f]{64}$'),
  -- Residual free text the uploader controls; see the header.
  map_name text not null check (map_name ~ '^[^\x01-\x1f\x21-\x26\x28-\x2c\x2e-\x40\x5b-\x60\x7b-\x7f\u0080-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]{1,64}$'),
  kind text not null check (kind in ('battleground', 'arena')),
  bracket text check (bracket ~ '^[0-9]{1,2}(-[0-9]{1,2})?$'),
  level integer check (level between 1 and 100),
  started_at timestamptz not null check (isfinite(started_at)),
  duration_seconds integer not null check (duration_seconds between 0 and 86400),
  result text not null check (result in ('win', 'loss', 'draw', 'unknown')),
  status text not null check (status in ('provisional', 'final')),
  damage bigint not null check (damage >= 0),
  healing bigint not null check (healing >= 0),
  killing_blows integer not null check (killing_blows >= 0),
  deaths integer not null check (deaths >= 0),
  -- Public: class-level counts and the team score, rebuilt by sync_ingest
  -- from typed fields only and held to that shape here.
  classes jsonb not null default '[]'::jsonb check (public._valid_classes(classes)),
  team_score jsonb check (public._valid_team_score(team_score)),
  -- The whole packet item, private fields included; never in a public view.
  summary jsonb not null
    check (jsonb_typeof(summary) = 'object' and octet_length(summary::text) <= 262144),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (player_id, match_id),
  unique (id, player_id),
  foreign key (character_id, player_id)
    references public.characters (id, player_id) on delete cascade
);

create table public.match_opponents (
  id bigint generated always as identity primary key,
  match_id uuid not null,
  player_id uuid not null references public.players (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 64),
  class_name text check (class_name ~ '^[A-Z]{2,16}$'),
  fights integer not null check (fights >= 0),
  wins integer not null check (wins >= 0),
  losses integer not null check (losses >= 0),
  foreign key (match_id, player_id)
    references public.matches (id, player_id) on delete cascade
);

create table public.devices (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players (id) on delete cascade,
  -- SHA-256 hex of the device token; the token itself is never stored.
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  revoked_at timestamptz
);

create table public.invites (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players (id) on delete cascade,
  -- SHA-256 hex of the invite code; the code itself is never stored.
  code_hash text not null unique check (code_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '1 day',
  used_at timestamptz,
  device_id uuid references public.devices (id) on delete set null
);

create table public.sync_log (
  id bigint generated always as identity primary key,
  player_id uuid not null references public.players (id) on delete cascade,
  device_id uuid references public.devices (id) on delete set null,
  received_at timestamptz not null default now(),
  schema_version integer not null,
  scopes text[] not null,
  matches integer not null default 0,
  characters integer not null default 0,
  packet_bytes integer not null
);

-- ---------------------------------------------------------------------------
-- Indexes: the history page (/me), the recap page, the opponent book, the
-- cascades, and the token and code lookups (unique above).
-- ---------------------------------------------------------------------------

create index characters_player_idx on public.characters (player_id);
create index matches_player_started_idx on public.matches (player_id, started_at desc);
create index matches_character_started_idx on public.matches (character_id, started_at desc);
create index match_opponents_match_idx on public.match_opponents (match_id);
create index match_opponents_player_name_idx on public.match_opponents (player_id, name);
create index devices_player_idx on public.devices (player_id);
create index invites_player_idx on public.invites (player_id);
create index invites_device_idx on public.invites (device_id);
create index sync_log_player_received_idx on public.sync_log (player_id, received_at desc);
create index sync_log_device_idx on public.sync_log (device_id);

-- ---------------------------------------------------------------------------
-- Privileges and row-level security
-- ---------------------------------------------------------------------------

revoke all on table
  public.players, public.characters, public.matches, public.match_opponents,
  public.devices, public.invites, public.sync_log
from public, anon, authenticated;
-- Supabase grants new sequences to anon and authenticated by default.
revoke all on all sequences in schema public from public, anon, authenticated;

-- A player reads and deletes their own rows. Every write goes through the
-- security-definer functions below (create_invite, redeem_invite,
-- sync_ingest), which hold the shape checks; a player inserts only their
-- own players row.
grant select, delete on table
  public.players, public.characters, public.matches, public.match_opponents,
  public.devices, public.invites, public.sync_log
to authenticated;
grant insert on table public.players to authenticated;

alter table public.players enable row level security;
alter table public.characters enable row level security;
alter table public.matches enable row level security;
alter table public.match_opponents enable row level security;
alter table public.devices enable row level security;
alter table public.invites enable row level security;
alter table public.sync_log enable row level security;

create policy players_select_own on public.players
  for select to authenticated using (id = (select auth.uid()));
create policy players_insert_own on public.players
  for insert to authenticated with check (id = (select auth.uid()));
create policy players_delete_own on public.players
  for delete to authenticated using (id = (select auth.uid()));

create policy characters_select_own on public.characters
  for select to authenticated using (player_id = (select auth.uid()));
create policy characters_delete_own on public.characters
  for delete to authenticated using (player_id = (select auth.uid()));

create policy matches_select_own on public.matches
  for select to authenticated using (player_id = (select auth.uid()));
create policy matches_delete_own on public.matches
  for delete to authenticated using (player_id = (select auth.uid()));

create policy match_opponents_select_own on public.match_opponents
  for select to authenticated using (player_id = (select auth.uid()));
create policy match_opponents_delete_own on public.match_opponents
  for delete to authenticated using (player_id = (select auth.uid()));

create policy devices_select_own on public.devices
  for select to authenticated using (player_id = (select auth.uid()));
create policy devices_delete_own on public.devices
  for delete to authenticated using (player_id = (select auth.uid()));

create policy invites_select_own on public.invites
  for select to authenticated using (player_id = (select auth.uid()));
create policy invites_delete_own on public.invites
  for delete to authenticated using (player_id = (select auth.uid()));

create policy sync_log_select_own on public.sync_log
  for select to authenticated using (player_id = (select auth.uid()));
create policy sync_log_delete_own on public.sync_log
  for delete to authenticated using (player_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- The public recap: the player's own figures, class-level counts and, for a
-- claimed character only, its name and realm. No opponent name, no killer,
-- no summary.
-- ---------------------------------------------------------------------------

create view public.public_recaps
with (security_invoker = true, security_barrier = true) as
select
  m.id,
  c.claimed as character_claimed,
  case when c.claimed then c.name else 'an unclaimed character' end as character_name,
  case when c.claimed then c.realm end as character_realm,
  case when c.claimed then c.region end as character_region,
  c.class_name as character_class,
  c.level as character_level,
  m.map_name,
  m.kind,
  m.bracket,
  m.level,
  m.started_at,
  m.duration_seconds,
  m.result,
  m.status,
  m.damage,
  m.healing,
  m.killing_blows,
  m.deaths,
  m.classes,
  m.team_score
from public.matches m
join public.characters c on c.id = m.character_id and c.player_id = m.player_id;

-- Not listable: the view is read only through public_recap(id).
revoke all on table public.public_recaps from public, anon, authenticated;

create function public.public_recap(recap_id uuid)
returns setof public.public_recaps
language sql
stable
security definer
set search_path = ''
as $$
  select r.* from public.public_recaps r where r.id = recap_id;
$$;

revoke all on function public.public_recap(uuid) from public;
grant execute on function public.public_recap(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Tokens
-- ---------------------------------------------------------------------------

-- A random secret of 244 bits from two version-4 UUIDs (pg_strong_random).
create function public._new_secret(prefix text)
returns text
language sql
volatile
set search_path = ''
as $$
  select prefix
    || replace(pg_catalog.gen_random_uuid()::text, '-', '')
    || replace(pg_catalog.gen_random_uuid()::text, '-', '');
$$;

create function public._secret_hash(secret text)
returns text
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(secret, 'UTF8')), 'hex');
$$;

revoke all on function public._new_secret(text) from public, anon, authenticated;
revoke all on function public._secret_hash(text) from public, anon, authenticated;

-- The signed-in player asks the site for a one-time code to log a device in
-- (`wowlab sync login`). The code is returned once; only its hash is kept.
create function public.create_invite()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  code text;
begin
  if me is null then
    raise exception 'sign in first' using errcode = '28000';
  end if;
  insert into public.players (id) values (me) on conflict (id) do nothing;
  if (
    select count(*) from public.invites i
    where i.player_id = me and i.used_at is null and i.expires_at > now()
  ) >= 5 then
    raise exception 'too many open invites' using errcode = '54000';
  end if;
  code := public._new_secret('wli_');
  insert into public.invites (player_id, code_hash)
  values (me, public._secret_hash(code));
  return code;
end;
$$;

revoke all on function public.create_invite() from public, anon;
grant execute on function public.create_invite() to authenticated;

-- The device trades a one-time code for its token. The token is returned
-- once; only its hash is kept. Callable without a session.
create function public.redeem_invite(code text)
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

-- ---------------------------------------------------------------------------
-- Sync
-- ---------------------------------------------------------------------------

-- Write one packet (wowlab_core.syncpacket.SyncPacket) for the device's
-- player. A final match replaces its provisional one in place, keeping its
-- share id; a provisional one never replaces a final one. Any bad field
-- fails a check or a cast and nothing of the packet is written.
create function public.sync_ingest(device_token text, packet jsonb)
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
