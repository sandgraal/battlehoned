-- Read requests: the site asks, the player's PC answers (M27-23; ADR-0050
-- decision 6, owner approval of 2026-12-14).
--
-- A signed-in player queues a read of their own install: one of the
-- allowlisted read commands with its arguments (_valid_request). `wowlab
-- sync` fetches the pending ones with an outgoing request
-- (requests_pending), runs each on the player's machine only when the player
-- turned read requests on there (`wowlab sync requests on`; off by default),
-- and sends back the command's report, cleaned of account-level identifiers
-- and paths, or why it was refused (request_answer). Nothing listens for the
-- site, no request writes anything on the player's machine, and none makes a
-- network call but these two. `log tail` is not on the list: no raw combat
-- log line is ever a result.
--
-- A request and its result are private to their owner (row-level security),
-- like a report: no view or function shows them to anyone else. A request
-- expires 24 hours after it is queued; at most 5 wait per player, and at
-- most 30 are queued in an hour. A player inserts only a request's command
-- and arguments; who owns it, its status, its result and its times are set
-- here, and only the owner's own device answers it.
--
-- Each command's arguments (wowlab_core.syncrequest holds the same shapes):
-- - tree:           {flavor, path: a game path or null, explain: boolean}
-- - explain:        {flavor, path: a game path}
-- - sv dump:        {flavor, character, file: a name, never a path and never
--                   Spy's, path: text naming no crew variable, or null}
-- - cvar list:      {flavor, scope: global | account | character, character}
--                   (a character exactly with the character scope)
-- - binds list:     {flavor, character}
-- - macros list:    {flavor, character}
-- - lookup:         {flavor, text: 1 to 100 characters, kind: item | npc |
--                   quest | object or null, limit: 1 to 50}
-- - share show:     {text: a share string}
-- - share diff:     {flavor, texts: [1 or 2 share strings], config: boolean}
--                   (one string exactly with config)
-- - talents decode: {text: a loadout string}
-- - snap show:      {id: a snapshot id, latest or latest-user}
-- - snap diff:      {a, b: each a snapshot id, latest or latest-user}
-- where flavor is a game version folder's name or null, and character is
-- `<realm folder>/<character folder>` or null.

-- ---------------------------------------------------------------------------
-- Shape checks
-- ---------------------------------------------------------------------------

-- A game version folder's name, or null (the only one with characters
-- opted in on the player's machine).
create function public._request_flavor(v jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select public._plan_null(v) or public._plan_match(v, '^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$');
$$;

-- `<realm folder>/<character folder>` with neither part `.` or `..`, or null.
create function public._request_character(v jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select public._plan_null(v)
    or (public._plan_character(v) and (v #>> '{}') !~ '(^|/)\.\.?(/|$)');
$$;

-- A share string: printable ASCII and line feeds, 8 to 131072 characters.
create function public._request_share(v jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select v is not null and jsonb_typeof(v) = 'string'
    and char_length(v #>> '{}') between 8 and 131072
    and (v #>> '{}') ~ '^[\x20-\x7e\n]+$';
$$;

-- A snapshot: its full id, latest, or latest-user.
create function public._request_snapshot(v jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select public._plan_match(
    v, '^([0-9]{8}T[0-9]{6}\.[0-9]{6}Z-[0-9a-f]{8}|latest|latest-user)$'
  );
$$;

-- One line of text, min_chars to max_chars, not only blanks. A blank is
-- what Python's str.strip takes out that _plan_text lets through: the space
-- separators (Unicode category Zs: U+0020, U+00A0, U+1680, U+2000 to U+200A,
-- U+202F, U+205F, U+3000), written out because what `\s` matches depends on
-- the database's locale; tests/web/test_requests_migration.py holds the list
-- equal to Python's.
create function public._request_words(v jsonb, min_chars integer, max_chars integer)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select public._plan_text(v, min_chars, max_chars, false)
    and (v #>> '{}') ~ '[^\u0020\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]';
$$;

create function public._valid_request(command text, args jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  n jsonb;
begin
  if args is null or jsonb_typeof(args) <> 'object' then
    return false;
  end if;
  if command = 'tree' then
    return public._plan_keys(args, array['flavor', 'path', 'explain'])
      and public._request_flavor(args -> 'flavor')
      and (public._plan_null(args -> 'path') or public._plan_game_path(args -> 'path'))
      and public._plan_bool(args -> 'explain');
  elsif command = 'explain' then
    return public._plan_keys(args, array['flavor', 'path'])
      and public._request_flavor(args -> 'flavor')
      and public._plan_game_path(args -> 'path');
  elsif command = 'sv dump' then
    return public._plan_keys(args, array['flavor', 'character', 'file', 'path'])
      and public._request_flavor(args -> 'flavor')
      and public._request_character(args -> 'character')
      and public._plan_text(args -> 'file', 1, 132, false)
      and (args ->> 'file') !~ '[/\\:]'
      and (args ->> 'file') !~ '^[-.]'
      -- Other players never leave in a read: not Spy's file, and no value
      -- path naming the crew book, the tooltip records or Spy's tables
      -- (wowlab_core.syncrequest.CREW_FILES and CREW_VARIABLES).
      and lower(args ->> 'file') not in ('spy', 'spy.lua')
      and (public._plan_null(args -> 'path')
           or (public._request_words(args -> 'path', 1, 512)
               and (args ->> 'path') !~* '(WowLabCrewDB|WowLabDeskDB|SpyDB|SpyPerCharDB)'));
  elsif command = 'cvar list' then
    return public._plan_keys(args, array['flavor', 'scope', 'character'])
      and public._request_flavor(args -> 'flavor')
      and public._request_character(args -> 'character')
      and jsonb_typeof(args -> 'scope') = 'string'
      and (args ->> 'scope') in ('global', 'account', 'character')
      and ((args ->> 'scope') = 'character') = (not public._plan_null(args -> 'character'));
  elsif command in ('binds list', 'macros list') then
    return public._plan_keys(args, array['flavor', 'character'])
      and public._request_flavor(args -> 'flavor')
      and public._request_character(args -> 'character');
  elsif command = 'lookup' then
    return public._plan_keys(args, array['flavor', 'text', 'kind', 'limit'])
      and public._request_flavor(args -> 'flavor')
      and public._request_words(args -> 'text', 1, 100)
      and (public._plan_null(args -> 'kind')
           or (jsonb_typeof(args -> 'kind') = 'string'
               and (args ->> 'kind') in ('item', 'npc', 'quest', 'object')))
      and public._plan_int(args -> 'limit', 1, 50);
  elsif command = 'share show' then
    return public._plan_keys(args, array['text'])
      and public._request_share(args -> 'text');
  elsif command = 'share diff' then
    if not public._plan_keys(args, array['flavor', 'texts', 'config'])
       or not public._request_flavor(args -> 'flavor')
       or not public._plan_bool(args -> 'config')
       or jsonb_typeof(args -> 'texts') <> 'array'
       or jsonb_array_length(args -> 'texts')
          <> (case when (args ->> 'config')::boolean then 1 else 2 end) then
      return false;
    end if;
    for n in select value from jsonb_array_elements(args -> 'texts') loop
      if not public._request_share(n) then
        return false;
      end if;
    end loop;
    return true;
  elsif command = 'talents decode' then
    return public._plan_keys(args, array['text'])
      and public._plan_match(args -> 'text', '^[A-Za-z0-9+/=._:-]+$')
      and char_length(args ->> 'text') <= 512;
  elsif command = 'snap show' then
    return public._plan_keys(args, array['id'])
      and public._request_snapshot(args -> 'id');
  elsif command = 'snap diff' then
    return public._plan_keys(args, array['a', 'b'])
      and public._request_snapshot(args -> 'a')
      and public._request_snapshot(args -> 'b');
  end if;
  return false;
end;
$$;

-- The checks run in the inserting player's own session (the requests_args
-- check below), so they are granted to signed-in players; they read nothing.
revoke all on function public._request_flavor(jsonb) from public, anon;
revoke all on function public._request_character(jsonb) from public, anon;
revoke all on function public._request_share(jsonb) from public, anon;
revoke all on function public._request_snapshot(jsonb) from public, anon;
revoke all on function public._request_words(jsonb, integer, integer) from public, anon;
revoke all on function public._valid_request(text, jsonb) from public, anon;
grant execute on function public._request_flavor(jsonb) to authenticated;
grant execute on function public._request_character(jsonb) to authenticated;
grant execute on function public._request_share(jsonb) to authenticated;
grant execute on function public._request_snapshot(jsonb) to authenticated;
grant execute on function public._request_words(jsonb, integer, integer) to authenticated;
grant execute on function public._valid_request(text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- The table
-- ---------------------------------------------------------------------------

create table public.requests (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null default auth.uid() references public.players (id) on delete cascade,
  schema_version integer not null default 1 check (schema_version = 1),
  command text not null
    constraint requests_command_check check (command in (
      'tree', 'explain', 'sv dump', 'cvar list', 'binds list', 'macros list', 'lookup',
      'share show', 'share diff', 'talents decode', 'snap show', 'snap diff'
    )),
  args jsonb not null
    -- 192 KiB: one request always fits a page of requests_pending, whose
    -- reply the device reads up to 256 KiB.
    constraint requests_args check (
      octet_length(args::text) <= 196608 and public._valid_request(command, args)
    ),
  status text not null default 'pending'
    check (status in ('pending', 'answered', 'refused', 'expired')),
  -- The cleaned report (answered), or why the device refused (refused).
  result jsonb
    constraint requests_result check (
      result is null or (jsonb_typeof(result) = 'object' and octet_length(result::text) <= 524288)
    ),
  reason text
    constraint requests_reason check (reason is null or reason in (
      'not_opted_in', 'invalid', 'failed', 'too_large', 'withheld', 'other_account'
    )),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours',
  answered_at timestamptz,
  -- The device that answered it.
  device_id uuid references public.devices (id) on delete set null,
  check (expires_at > created_at and expires_at <= created_at + interval '24 hours'),
  check ((status = 'pending') = (answered_at is null)),
  check ((status = 'answered') = (result is not null)),
  check ((status = 'refused') = (reason is not null))
);

create index requests_player_status_idx on public.requests (player_id, status, created_at);
create index requests_device_idx on public.requests (device_id);

-- Whatever an insert says, a new request is pending, queued now, expires in
-- 24 hours, and has no result; a player has at most 5 pending requests and
-- queues at most 30 in an hour. Runs in the player's own session (security
-- invoker), so the counts see only their own requests.
create function public._requests_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.schema_version := 1;
  new.status := 'pending';
  new.result := null;
  new.reason := null;
  new.created_at := now();
  new.expires_at := now() + interval '24 hours';
  new.answered_at := null;
  new.device_id := null;
  if (
    select count(*) from public.requests r
    where r.player_id = new.player_id and r.status = 'pending' and r.expires_at > now()
  ) >= 5 then
    raise exception 'too many pending requests' using errcode = '54000';
  end if;
  if (
    select count(*) from public.requests r
    where r.player_id = new.player_id and r.created_at > now() - interval '1 hour'
  ) >= 30 then
    raise exception 'too many requests this hour' using errcode = '54000';
  end if;
  return new;
end;
$$;

revoke all on function public._requests_before_insert() from public, anon, authenticated;

create trigger requests_before_insert
  before insert on public.requests
  for each row execute function public._requests_before_insert();

-- A player reads, queues and deletes their own requests. A player inserts
-- only the command and the arguments; nobody but request_answer (and the
-- expiry in requests_pending) changes a request.
revoke all on table public.requests from public, anon, authenticated;
grant select, delete on table public.requests to authenticated;
grant insert (command, args) on table public.requests to authenticated;

alter table public.requests enable row level security;

create policy requests_select_own on public.requests
  for select to authenticated using (player_id = (select auth.uid()));
create policy requests_insert_own on public.requests
  for insert to authenticated with check (player_id = (select auth.uid()));
create policy requests_delete_own on public.requests
  for delete to authenticated using (player_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- The device's two calls (the token check is sync_ingest's)
-- ---------------------------------------------------------------------------

-- The device's player's pending requests, oldest first: {"requests": [...],
-- "more": true when pending requests are left after this page}. A page holds
-- requests whose arguments add up to at most 192 KiB (always at least one),
-- so the reply stays under the 256 KiB the device reads. A pending request
-- past its expiry is marked expired first and not returned. Only the device
-- token's own player's requests are ever returned.
create function public.requests_pending(device_token text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  dev public.devices%rowtype;
  r record;
  page jsonb := '[]'::jsonb;
  used integer := 0;
  size integer;
  more boolean := false;
begin
  if device_token is null or char_length(device_token) > 128 then
    raise exception 'invalid device token' using errcode = '28000';
  end if;
  select * into dev from public.devices d
  where d.token_hash = public._secret_hash(device_token) and d.revoked_at is null;
  if not found then
    raise exception 'invalid device token' using errcode = '28000';
  end if;

  update public.requests q set status = 'expired', answered_at = now()
  where q.player_id = dev.player_id and q.status = 'pending' and q.expires_at <= now();

  for r in
    select q.id, q.schema_version, q.command, q.args, q.created_at, q.expires_at
    from public.requests q
    where q.player_id = dev.player_id and q.status = 'pending'
    order by q.created_at, q.id
  loop
    size := octet_length(r.args::text);
    if jsonb_array_length(page) > 0 and used + size > 196608 then
      more := true;
      exit;
    end if;
    used := used + size;
    page := page || jsonb_build_array(jsonb_build_object(
      'id', r.id,
      'schema_version', r.schema_version,
      'command', r.command,
      'args', r.args,
      'created_at', r.created_at,
      'expires_at', r.expires_at
    ));
  end loop;

  update public.devices d set last_seen_at = now() where d.id = dev.id;
  return jsonb_build_object('requests', page, 'more', more);
end;
$$;

revoke all on function public.requests_pending(text) from public;
grant execute on function public.requests_pending(text) to anon, authenticated;

-- Answer one of the device's player's pending requests: answered with the
-- cleaned report (result, an object of at most 512 KiB), or refused with
-- why (reason). A request of another player, one that is no longer pending,
-- or one past its expiry (marked expired here) is refused.
create function public.request_answer(
  device_token text,
  request_id uuid,
  outcome text,
  result jsonb default null,
  reason text default null
)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  dev public.devices%rowtype;
  req public.requests%rowtype;
begin
  if device_token is null or char_length(device_token) > 128 then
    raise exception 'invalid device token' using errcode = '28000';
  end if;
  select * into dev from public.devices d
  where d.token_hash = public._secret_hash(device_token) and d.revoked_at is null;
  if not found then
    raise exception 'invalid device token' using errcode = '28000';
  end if;
  if outcome is null or outcome not in ('answered', 'refused') then
    raise exception 'outcome is answered or refused' using errcode = '22023';
  end if;
  if outcome = 'answered' and (
       result is null or jsonb_typeof(result) <> 'object' or reason is not null
       or octet_length(result::text) > 524288
     ) then
    raise exception 'an answer is one report of at most 512 KiB' using errcode = '22023';
  end if;
  if outcome = 'refused' and (
       (result is not null and jsonb_typeof(result) <> 'null') or reason is null
       or reason not in (
         'not_opted_in', 'invalid', 'failed', 'too_large', 'withheld', 'other_account'
       )
     ) then
    raise exception 'a refusal is one reason and no report' using errcode = '22023';
  end if;

  select * into req from public.requests q
  where q.id = request_id and q.player_id = dev.player_id
  for update;
  if not found then
    raise exception 'no such request' using errcode = 'P0002';
  end if;
  if req.status <> 'pending' then
    raise exception 'request is not pending' using errcode = '22023';
  end if;
  if req.expires_at <= now() then
    update public.requests q set status = 'expired', answered_at = now() where q.id = req.id;
    -- The expiry stands; the answer is refused.
    return 'expired';
  end if;
  update public.requests q
  set status = outcome,
      result = case when outcome = 'answered' then request_answer.result else null end,
      reason = case when outcome = 'refused' then request_answer.reason else null end,
      answered_at = now(),
      device_id = dev.id
  where q.id = req.id;
  update public.devices d set last_seen_at = now() where d.id = dev.id;
  return outcome;
end;
$$;

revoke all on function public.request_answer(text, uuid, text, jsonb, text) from public;
grant execute on function public.request_answer(text, uuid, text, jsonb, text) to anon, authenticated;
