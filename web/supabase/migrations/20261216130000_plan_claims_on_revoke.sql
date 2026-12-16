-- Removing a computer ends the plans it had claimed (M28-04, review of #952).
--
-- The plan outcomes migration (20261216120000) holds a claimed plan to the
-- device that claimed it (plans_claimed_device), while plans.device_id is
-- `on delete set null`. Removing that device (the site's Remove, which
-- deletes its row) then broke the check, so the delete failed and the
-- token stayed valid.
--
-- Before a device row is deleted (or once it is revoked in place), every
-- plan it holds claimed is ended as `refused`. It is not handed back to pending: the computer being removed
-- may be half way through applying it, and another computer running it
-- again could repeat a change already made (an undo, a restore, an addon
-- update). Refused shows as "Not applied" on the site, and the player can
-- queue it again; wowlab's snapshot on that computer still undoes anything
-- it did write. The set null then leaves no claimed plan without a device.

create function public._plans_end_claims_of_device()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.plans p
  set status = 'refused', decided_at = now()
  where p.device_id = old.id and p.status = 'claimed';
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function public._plans_end_claims_of_device() from public, anon, authenticated;

create trigger devices_end_plan_claims
  before delete on public.devices
  for each row execute function public._plans_end_claims_of_device();

-- A device revoked in place (revoked_at set) can no longer mark what it
-- claimed either: its claims end the same way.
create trigger devices_revoked_end_plan_claims
  after update of revoked_at on public.devices
  for each row when (old.revoked_at is null and new.revoked_at is not null)
  execute function public._plans_end_claims_of_device();
