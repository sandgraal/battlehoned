-- Battle.net sign-in: claiming characters (M26-09; ADR-0050).
--
-- The app's own route signs the player in and reads /profile/user/wow with
-- the player's Battle.net token (never stored). It then calls
-- claim_characters() under the player's own session with only the typed
-- fields it read. Blizzard's API terms allow caching its data for 30 days at
-- most: claimed_at records when Blizzard last listed the character for this
-- player, and purge_stale_claims() (service role, run daily by a scheduled
-- job) un-claims a character not re-listed within 30 days.
--
-- Deleting an account is auth.admin.deleteUser(): every table cascades from
-- players, which cascades from auth.users, so nothing of the player remains.

alter table public.characters add column claimed_at timestamptz;

-- chars: an array of at most 50 objects {region, realm, name, level, class_name}.
create function public.claim_characters(chars jsonb)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  e jsonb;
  n integer := 0;
begin
  if me is null then
    raise exception 'sign in first' using errcode = '28000';
  end if;
  if jsonb_typeof(chars) <> 'array' or jsonb_array_length(chars) > 50 then
    raise exception 'bad characters' using errcode = '22023';
  end if;
  insert into public.players (id) values (me) on conflict (id) do nothing;
  for e in select * from jsonb_array_elements(chars) loop
    if jsonb_typeof(e) <> 'object'
      or jsonb_typeof(e -> 'region') <> 'string'
      or (e ->> 'region') not in ('us', 'eu', 'kr', 'tw')
      or jsonb_typeof(e -> 'realm') <> 'string'
      or char_length(e ->> 'realm') not between 1 and 64
      or jsonb_typeof(e -> 'name') <> 'string'
      or char_length(e ->> 'name') not between 1 and 64
    then
      raise exception 'bad character' using errcode = '22023';
    end if;
    insert into public.characters (player_id, region, realm, name, level, class_name, claimed, claimed_at)
    values (
      me,
      e ->> 'region',
      e ->> 'realm',
      e ->> 'name',
      case when public._is_count(e -> 'level') and (e ->> 'level')::integer between 1 and 100
        then (e ->> 'level')::integer end,
      case when jsonb_typeof(e -> 'class_name') = 'string' and (e ->> 'class_name') ~ '^[A-Z]{2,16}$'
        then e ->> 'class_name' end,
      true,
      now()
    )
    on conflict (player_id, region, realm, name) do update
      set claimed = true,
          claimed_at = now(),
          level = coalesce(excluded.level, public.characters.level),
          class_name = coalesce(excluded.class_name, public.characters.class_name),
          updated_at = now();
    n := n + 1;
  end loop;
  return n;
end;
$$;

revoke all on function public.claim_characters(jsonb) from public, anon;
grant execute on function public.claim_characters(jsonb) to authenticated;

create function public.purge_stale_claims()
returns integer
language sql
volatile
security definer
set search_path = ''
as $$
  with stale as (
    update public.characters
      set claimed = false, claimed_at = null
      where claimed_at is not null and claimed_at < now() - interval '30 days'
      returning 1
  )
  select count(*)::integer from stale;
$$;

revoke all on function public.purge_stale_claims() from public, anon, authenticated;
grant execute on function public.purge_stale_claims() to service_role;
