-- A plan's outcome as the companion reports it (M28-04; ADR-0054).
--
-- Since ADR-0054 the companion and `wowlab sync apply` apply a pending plan
-- without asking on the player's machine: the button pressed on the site is
-- the player's yes. Every install change still goes through wowlab's write
-- gate (the game closed, a snapshot first, journaled, `wowlab undo`). The
-- device then tells the site what came of the plan, once:
--
-- - `applied`, with the id of the snapshot taken before it wrote into the
--   game folder when it did, so the site can offer to undo it;
-- - `refused`: it could not be applied (wowlab could not read it, its local
--   check refused it, or its write was rolled back). It is not tried again.
--
-- `declined` stays for devices that still ask, and is no longer sent by a
-- current one. A plan that waits (the game is running, the computer is
-- paused or off) stays pending and expires after 24 hours as before.
--
-- plan_mark gains an optional snapshot_id; a call without it (every earlier
-- device) is answered as before.

alter table public.plans drop constraint plans_status_check;
alter table public.plans add constraint plans_status_check
  check (status in ('pending', 'applied', 'declined', 'refused', 'expired'));

-- A snapshot id as wowlab's store names one (`snapshot._ID_RE`), only on an
-- applied plan.
alter table public.plans add column snapshot_id text
  constraint plans_snapshot_id_check
  check (snapshot_id ~ '^[0-9]{8}T[0-9]{6}\.[0-9]{6}Z-[0-9a-f]{8}$');
alter table public.plans add constraint plans_snapshot_applied
  check (snapshot_id is null or status = 'applied');

drop function public.plan_mark(text, uuid, text);

-- Mark one of the device's player's pending plans applied, refused or
-- declined, with the snapshot an applied plan wrote after. A plan of another
-- player, or one that is no longer pending, is refused. What the device did is
-- recorded as it says: the device refuses an expired plan before applying it,
-- so an "applied" arriving after the expiry is a plan applied just before it.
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
  if device_token is null or char_length(device_token) > 128 then
    raise exception 'invalid device token' using errcode = '28000';
  end if;
  select * into dev from public.devices d
  where d.token_hash = public._secret_hash(device_token) and d.revoked_at is null;
  if not found then
    raise exception 'invalid device token' using errcode = '28000';
  end if;
  if outcome is null or outcome not in ('applied', 'refused', 'declined') then
    raise exception 'outcome is applied, refused or declined' using errcode = '22023';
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
  if plan.status <> 'pending' then
    raise exception 'plan is not pending' using errcode = '22023';
  end if;
  update public.plans p
  set status = outcome, decided_at = now(), device_id = dev.id,
      snapshot_id = plan_mark.snapshot_id
  where p.id = plan.id;
  update public.devices d set last_seen_at = now() where d.id = dev.id;
  return outcome;
end;
$$;

revoke all on function public.plan_mark(text, uuid, text, text) from public;
grant execute on function public.plan_mark(text, uuid, text, text) to anon, authenticated;
