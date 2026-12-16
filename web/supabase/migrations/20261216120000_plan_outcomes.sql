-- Plans claimed by one computer, and their outcome as it reports it (M28-04;
-- ADR-0054).
--
-- Since ADR-0054 the companion and `wowlab sync apply` apply a pending plan
-- without asking on the player's machine: the button pressed on the site is
-- the player's yes. Every install change still goes through wowlab's write
-- gate (the game closed, a snapshot first, journaled, `wowlab undo`).
--
-- A player may have several computers logged in. So a device first claims a
-- plan (plans_claim): one atomic step from pending to claimed, with its
-- device id, and only the winner gets the plan's body back. Only the device
-- that claimed a plan may then mark it (plan_mark), once:
--
-- - `applied`, with the id of the snapshot taken before it wrote into the
--   game folder when it did, so the site can offer to undo it;
-- - `refused`: it could not be applied (wowlab could not read it, its local
--   check refused it, or its write was rolled back). It is not tried again.
--
-- A device that must leave a claimed plan waiting (the game started just
-- before its write) gives it back (plans_release), to pending. A claimed
-- plan whose computer never reports still expires 24 hours after it was
-- queued, as a pending one does (plans_pending and plans_claim expire it).
--
-- `declined` stays a status of plans earlier devices declined. Those devices
-- marked a pending plan, which plan_mark no longer takes: they must update.

alter table public.plans drop constraint plans_status_check;
alter table public.plans add constraint plans_status_check
  check (status in ('pending', 'claimed', 'applied', 'declined', 'refused', 'expired'));

-- The plans migration's unnamed "decided exactly when not pending" check,
-- found by what it says, becomes "decided exactly when neither pending nor
-- claimed".
do $$
declare
  c text;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.plans'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) like '%decided_at IS NULL%'
  loop
    execute format('alter table public.plans drop constraint %I', c);
  end loop;
end;
$$;
alter table public.plans add constraint plans_decided
  check ((status in ('pending', 'claimed')) = (decided_at is null));

-- A claimed plan names the device that claimed it.
alter table public.plans add constraint plans_claimed_device
  check (status <> 'claimed' or device_id is not null);

-- A snapshot id as wowlab's store names one (`snapshot._ID_RE`), only on an
-- applied plan.
alter table public.plans add column snapshot_id text
  constraint plans_snapshot_id_check
  check (snapshot_id ~ '^[0-9]{8}T[0-9]{6}\.[0-9]{6}Z-[0-9a-f]{8}$');
alter table public.plans add constraint plans_snapshot_applied
  check (snapshot_id is null or status = 'applied');

-- The device whose token this is, or the error every device call raises.
-- Called only by the definer functions below, so it runs with their rights.
create function public._plan_device(device_token text)
returns public.devices
language plpgsql
volatile
set search_path = ''
as $$
declare
  dev public.devices%rowtype;
begin
  if device_token is null or char_length(device_token) > 128 then
    raise exception 'invalid device token' using errcode = '28000';
  end if;
  select * into dev from public.devices d
  where d.token_hash = public._secret_hash(device_token) and d.revoked_at is null;
  if not found then
    raise exception 'invalid device token' using errcode = '28000';
  end if;
  return dev;
end;
$$;

revoke all on function public._plan_device(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- plans_pending: as before, but a claimed plan past its expiry is expired too
-- ---------------------------------------------------------------------------

create or replace function public.plans_pending(device_token text, after_id uuid default null)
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
  dev := public._plan_device(device_token);

  update public.plans q set status = 'expired', decided_at = now()
  where q.player_id = dev.player_id and q.status in ('pending', 'claimed')
    and q.expires_at <= now();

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

-- ---------------------------------------------------------------------------
-- plans_claim: one device takes one pending plan
-- ---------------------------------------------------------------------------

-- Claim one of the device's player's pending plans: the plan as plans_pending
-- lists it, to this device alone, or null when it is not there to take (no
-- such plan of this player, another device claimed it first or is claiming
-- it now, it was decided, or it expired, which this marks).
create function public.plans_claim(device_token text, plan_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  dev public.devices%rowtype;
  p public.plans%rowtype;
begin
  dev := public._plan_device(device_token);
  select * into p from public.plans q
  where q.id = plan_id and q.player_id = dev.player_id and q.status = 'pending'
  for update skip locked;
  if not found then
    return null;
  end if;
  if p.expires_at <= now() then
    update public.plans q set status = 'expired', decided_at = now() where q.id = p.id;
    return null;
  end if;
  update public.plans q set status = 'claimed', device_id = dev.id where q.id = p.id;
  update public.devices d set last_seen_at = now() where d.id = dev.id;
  return jsonb_build_object(
    'id', p.id,
    'schema_version', p.schema_version,
    'kind', p.kind,
    'body', p.body,
    'created_at', p.created_at,
    'expires_at', p.expires_at
  );
end;
$$;

revoke all on function public.plans_claim(text, uuid) from public;
grant execute on function public.plans_claim(text, uuid) to anon, authenticated;

-- Give back a plan this device claimed and could not run yet: it is pending
-- again, for any of the player's devices. True when it was this device's
-- claimed plan.
create function public.plans_release(device_token text, plan_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  dev public.devices%rowtype;
  released boolean;
begin
  dev := public._plan_device(device_token);
  update public.plans q set status = 'pending', device_id = null
  where q.id = plan_id and q.player_id = dev.player_id and q.status = 'claimed'
    and q.device_id = dev.id;
  released := found;
  update public.devices d set last_seen_at = now() where d.id = dev.id;
  return released;
end;
$$;

revoke all on function public.plans_release(text, uuid) from public;
grant execute on function public.plans_release(text, uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- plan_mark: only the claiming device, only its claimed plan
-- ---------------------------------------------------------------------------

drop function public.plan_mark(text, uuid, text);

-- Mark a plan this device claimed applied or refused, with the snapshot an
-- applied plan wrote after. A plan of another player, one another device
-- claimed, or one that is not claimed (pending, decided, expired) is refused.
-- What the device did is recorded as it says: the device refuses an expired
-- plan before applying it, so an "applied" arriving after the expiry is a
-- plan applied just before it.
create function public.plan_mark(
  device_token text,
  plan_id uuid,
  outcome text,
  snapshot_id text default null
)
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
  dev := public._plan_device(device_token);
  if outcome is null or outcome not in ('applied', 'refused') then
    raise exception 'outcome is applied or refused' using errcode = '22023';
  end if;
  if snapshot_id is not null and (
    outcome <> 'applied'
    or snapshot_id !~ '^[0-9]{8}T[0-9]{6}\.[0-9]{6}Z-[0-9a-f]{8}$'
  ) then
    raise exception 'a snapshot id names an applied plan''s snapshot' using errcode = '22023';
  end if;

  select * into plan from public.plans p
  where p.id = plan_id and p.player_id = dev.player_id
  for update;
  if not found then
    raise exception 'no such plan' using errcode = 'P0002';
  end if;
  if plan.status <> 'claimed' or plan.device_id is distinct from dev.id then
    raise exception 'plan is not claimed by this device' using errcode = '22023';
  end if;
  update public.plans p
  set status = outcome, decided_at = now(), snapshot_id = plan_mark.snapshot_id
  where p.id = plan.id;
  update public.devices d set last_seen_at = now() where d.id = dev.id;
  return outcome;
end;
$$;

revoke all on function public.plan_mark(text, uuid, text, text) from public;
grant execute on function public.plan_mark(text, uuid, text, text) to anon, authenticated;
