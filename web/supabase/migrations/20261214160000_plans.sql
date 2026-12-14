-- The plan queue: "Apply on my PC" (M26-16; ADR-0050 decision 9 and its
-- amendment of 2026-12-14, "Pull plans, keep assets").
--
-- A signed-in player queues a plan on the site: a change to key bindings and
-- macros, one addon's state for one character, or a saved profile to put
-- back. The companion and `wowlab sync apply` fetch the pending plans with an
-- outgoing request (plans_pending), show each one on the player's machine,
-- and apply it only after the player says yes there, with the game closed,
-- through wowlab's write gate (a snapshot first, and `wowlab undo`). They then
-- mark it applied or declined (plan_mark). Nothing listens for the site, and
-- the site never writes to the player's machine.
--
-- A plan's body is a typed description of the change, held to its shape here
-- (_valid_plan), never a file's bytes. It is checked again on the player's
-- machine, where the local check against the character's own data decides.
--
-- Plans are private to their owner (row-level security), expire 24 hours
-- after they are queued, and cascade from players. A player inserts only a
-- plan's kind and body; who owns it, its status and its times are set here.

-- ---------------------------------------------------------------------------
-- Shape checks
-- ---------------------------------------------------------------------------

-- A JSON string of min_chars to max_chars characters with no control, format
-- or separator character (a line feed is allowed when lines is true): the
-- characters that reorder or break what a terminal or a page shows.
create function public._plan_text(v jsonb, min_chars integer, max_chars integer, lines boolean)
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
  return s !~ '[\x01-\x1f\x7f-\x9f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]';
end;
$$;

-- An object with exactly these keys.
create function public._plan_keys(v jsonb, keys text[])
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
begin
  if v is null or jsonb_typeof(v) <> 'object' then
    return false;
  end if;
  return (select coalesce(array_agg(k order by k), '{}') from jsonb_object_keys(v) k)
    = (select coalesce(array_agg(k order by k), '{}') from unnest(keys) k);
end;
$$;

-- `<realm folder>/<character folder>`, as the synced reports name a character.
create function public._plan_character(v jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
begin
  return public._plan_text(v, 3, 129, false)
    and (v #>> '{}') ~ '^[^/\\]{1,64}/[^/\\]{1,64}$';
end;
$$;

-- One change of a proposal: wowlab_core.proposal's ops the site makes.
create function public._valid_plan_change(c jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  op text;
begin
  if c is null or jsonb_typeof(c) <> 'object' or jsonb_typeof(c -> 'op') is distinct from 'string' then
    return false;
  end if;
  op := c ->> 'op';
  if op = 'bind' then
    return public._plan_keys(c, array['op', 'key', 'command'])
      and jsonb_typeof(c -> 'key') = 'string' and (c ->> 'key') ~ '^[!-~]{1,64}$'
      and jsonb_typeof(c -> 'command') = 'string' and (c ->> 'command') ~ '^[A-Z0-9_]{1,128}$';
  elsif op = 'unbind' then
    return public._plan_keys(c, array['op', 'key'])
      and jsonb_typeof(c -> 'key') = 'string' and (c ->> 'key') ~ '^[!-~]{1,64}$';
  elsif op in ('macro set', 'macro add', 'macro remove') then
    if jsonb_typeof(c -> 'scope') is distinct from 'string'
       or (c ->> 'scope') not in ('account', 'character') then
      return false;
    end if;
    if op = 'macro set' then
      return public._plan_keys(c, array['op', 'scope', 'id', 'body'])
        and jsonb_typeof(c -> 'id') = 'string' and (c ->> 'id') ~ '^[0-9A-Fa-f]{1,32}$'
        and public._plan_text(c -> 'body', 0, 255, true);
    elsif op = 'macro add' then
      return public._plan_keys(c, array['op', 'scope', 'name', 'body'])
        and public._plan_text(c -> 'name', 1, 16, false)
        and position('"' in (c ->> 'name')) = 0
        and public._plan_text(c -> 'body', 0, 255, true);
    else
      return public._plan_keys(c, array['op', 'scope', 'id'])
        and jsonb_typeof(c -> 'id') = 'string' and (c ->> 'id') ~ '^[0-9A-Fa-f]{1,32}$';
    end if;
  end if;
  return false;
end;
$$;

-- A plan's body, by its kind (wowlab_core.syncplan holds the same shapes):
-- - proposal: {"character", "changes": [1 to 500 changes]};
-- - addons:   {"character", "addon", "state": "enabled" | "disabled"};
-- - profile:  {"profile"}, a profile name as `wowlab profile save` takes it.
create function public._valid_plan(kind text, body jsonb)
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
  return false;
end;
$$;

-- The checks run in the inserting player's own session (the plans_body
-- check below), so they are granted to signed-in players; they read nothing.
revoke all on function public._plan_text(jsonb, integer, integer, boolean) from public, anon;
revoke all on function public._plan_keys(jsonb, text[]) from public, anon;
revoke all on function public._plan_character(jsonb) from public, anon;
revoke all on function public._valid_plan_change(jsonb) from public, anon;
revoke all on function public._valid_plan(text, jsonb) from public, anon;
grant execute on function public._plan_text(jsonb, integer, integer, boolean) to authenticated;
grant execute on function public._plan_keys(jsonb, text[]) to authenticated;
grant execute on function public._plan_character(jsonb) to authenticated;
grant execute on function public._valid_plan_change(jsonb) to authenticated;
grant execute on function public._valid_plan(text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- The table
-- ---------------------------------------------------------------------------

create table public.plans (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null default auth.uid() references public.players (id) on delete cascade,
  schema_version integer not null default 1 check (schema_version = 1),
  kind text not null check (kind in ('proposal', 'addons', 'profile')),
  body jsonb not null
    -- 192 KiB: one plan always fits a page of plans_pending, whose reply the
    -- device reads up to 256 KiB.
    constraint plans_body check (octet_length(body::text) <= 196608 and public._valid_plan(kind, body)),
  status text not null default 'pending'
    check (status in ('pending', 'applied', 'declined', 'expired')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours',
  decided_at timestamptz,
  -- The device that applied or declined it.
  device_id uuid references public.devices (id) on delete set null,
  check (expires_at > created_at and expires_at <= created_at + interval '24 hours'),
  check ((status = 'pending') = (decided_at is null))
);

create index plans_player_status_idx on public.plans (player_id, status, created_at);
create index plans_device_idx on public.plans (device_id);

-- Whatever an insert says, a new plan is pending, queued now, and expires in
-- 24 hours; a player has at most 20 pending plans. Runs in the player's own
-- session (security invoker), so the count sees only their own plans.
create function public._plans_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.status := 'pending';
  new.created_at := now();
  new.expires_at := now() + interval '24 hours';
  new.decided_at := null;
  new.device_id := null;
  if (
    select count(*) from public.plans p
    where p.player_id = new.player_id and p.status = 'pending' and p.expires_at > now()
  ) >= 20 then
    raise exception 'too many pending plans' using errcode = '54000';
  end if;
  return new;
end;
$$;

revoke all on function public._plans_before_insert() from public, anon, authenticated;

create trigger plans_before_insert
  before insert on public.plans
  for each row execute function public._plans_before_insert();

-- A player reads, queues and deletes their own plans. A player inserts only
-- the kind and the body; nobody but plan_mark (and the expiry in
-- plans_pending) changes a plan.
revoke all on table public.plans from public, anon, authenticated;
grant select, delete on table public.plans to authenticated;
grant insert (kind, body) on table public.plans to authenticated;

alter table public.plans enable row level security;

create policy plans_select_own on public.plans
  for select to authenticated using (player_id = (select auth.uid()));
create policy plans_insert_own on public.plans
  for insert to authenticated with check (player_id = (select auth.uid()));
create policy plans_delete_own on public.plans
  for delete to authenticated using (player_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- The device's two calls (the token check is sync_ingest's)
-- ---------------------------------------------------------------------------

-- One page of the device's player's pending plans, oldest first: {"plans":
-- [...], "more": true when pending plans are left after this page}. A page
-- holds plans whose bodies add up to at most 192 KiB (always at least one,
-- and no body is larger), so a reply stays well under the 256 KiB the device
-- reads and a full queue of the largest plans drains page by page. after_id,
-- the last plan of the previous page, starts the next page after it. A
-- pending plan past its expiry is marked expired first and not returned.
create function public.plans_pending(device_token text, after_id uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  dev public.devices%rowtype;
  cursor_at timestamptz;
  cursor_id uuid;
  p record;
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

  update public.plans q set status = 'expired', decided_at = now()
  where q.player_id = dev.player_id and q.status = 'pending' and q.expires_at <= now();

  if after_id is not null then
    select q.created_at, q.id into cursor_at, cursor_id from public.plans q
    where q.id = after_id and q.player_id = dev.player_id;
    if not found then
      raise exception 'no such plan' using errcode = 'P0002';
    end if;
  end if;

  for p in
    select q.id, q.schema_version, q.kind, q.body, q.created_at, q.expires_at
    from public.plans q
    where q.player_id = dev.player_id and q.status = 'pending'
      and (cursor_id is null or (q.created_at, q.id) > (cursor_at, cursor_id))
    order by q.created_at, q.id
  loop
    size := octet_length(p.body::text);
    if jsonb_array_length(page) > 0 and used + size > 196608 then
      more := true;
      exit;
    end if;
    used := used + size;
    page := page || jsonb_build_array(jsonb_build_object(
      'id', p.id,
      'schema_version', p.schema_version,
      'kind', p.kind,
      'body', p.body,
      'created_at', p.created_at,
      'expires_at', p.expires_at
    ));
  end loop;

  update public.devices d set last_seen_at = now() where d.id = dev.id;
  return jsonb_build_object('plans', page, 'more', more);
end;
$$;

revoke all on function public.plans_pending(text, uuid) from public;
grant execute on function public.plans_pending(text, uuid) to anon, authenticated;

-- Mark one of the device's player's pending plans applied or declined. A plan
-- of another player, or one that is no longer pending, is refused. What the
-- device did is recorded as it says: the device refuses an expired plan
-- before applying it, so an "applied" arriving after the expiry is a plan
-- applied just before it.
create function public.plan_mark(device_token text, plan_id uuid, outcome text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  dev public.devices%rowtype;
  plan public.plans%rowtype;
begin
  if device_token is null or char_length(device_token) > 128 then
    raise exception 'invalid device token' using errcode = '28000';
  end if;
  select * into dev from public.devices d
  where d.token_hash = public._secret_hash(device_token) and d.revoked_at is null;
  if not found then
    raise exception 'invalid device token' using errcode = '28000';
  end if;
  if outcome is null or outcome not in ('applied', 'declined') then
    raise exception 'outcome is applied or declined' using errcode = '22023';
  end if;

  select * into plan from public.plans p
  where p.id = plan_id and p.player_id = dev.player_id
  for update;
  if not found then
    raise exception 'no such plan' using errcode = 'P0002';
  end if;
  if plan.status <> 'pending' then
    raise exception 'plan is not pending' using errcode = '22023';
  end if;
  update public.plans p
  set status = outcome, decided_at = now(), device_id = dev.id
  where p.id = plan.id;
  update public.devices d set last_seen_at = now() where d.id = dev.id;
  return outcome;
end;
$$;

revoke all on function public.plan_mark(text, uuid, text) from public;
grant execute on function public.plan_mark(text, uuid, text) to anon, authenticated;
