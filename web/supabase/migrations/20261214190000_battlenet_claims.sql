-- Battle.net sign-in: claiming characters (M26-09; ADR-0050 decisions 5 and 8).
--
-- The server, never the player, reads /profile/user/wow with the player's
-- Battle.net token (which it does not keep) and records what Blizzard listed
-- in bnet_listed, through claim_characters(), which only service_role may
-- execute. A listed character is claimed when the player's character row
-- exists, whichever comes first: claim_characters() marks the rows that are
-- there, and a trigger marks a row the companion inserts later. A claim
-- creates no characters row, so it never counts toward the 50-character cap
-- and never leaves a separate empty row beside the one the companion syncs.
--
-- Key form. The companion names a Forever character "<First>-<Second>"
-- (syncpacket.character_ref), with the realm slot holding the ruleset
-- ("Roleplay PvP"). Blizzard's list gives the first name and the second name
-- (surname) and no ruleset. A claim therefore matches on region and
-- lower(name) = lower(first || '-' || second) and ignores the realm. Whether
-- a region and a name make a character unique across rulesets is not yet
-- confirmed (syncpacket.character_ref's docstring); if it is not, one
-- listing marks the same name on every ruleset of that player.
--
-- Blizzard's API terms allow caching its data for 30 days at most: a listing
-- older than that is deleted by purge_stale_claims() (run daily by a Vercel
-- cron route, /api/cron/purge-claims, with service_role) and the rows it
-- marked are un-claimed. Nothing of Blizzard's but the listed name is stored;
-- level and class come only from the companion's own snapshot.
--
-- One player holds a claim on a character: claiming it takes it from any
-- other player, because Blizzard's list is the authority.
--
-- Deleting an account is auth.admin.deleteUser(): every table cascades from
-- players, which cascades from auth.users.

alter table public.characters add column claimed_via_bnet boolean not null default false;

-- Public text. A claimed character's name and realm appear on a public recap,
-- and both are free text the uploader controls. Refuse control characters,
-- line and paragraph separators, zero-width and bidi controls, as map_name
-- does, in new and changed rows only (NOT VALID: no existing row is
-- re-checked). Digits, spaces and punctuation stay allowed: a realm may be
-- "Area 52", and the companion's ruleset is "Roleplay PvP".
alter table public.characters
  add constraint characters_public_text check (
    name ~ '^[^\x01-\x1f\x7f-\x9f\u2028\u2029\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]{1,64}$'
    and realm ~ '^[^\x01-\x1f\x7f-\x9f\u2028\u2029\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]{1,64}$'
  ) not valid;

-- A letters-only name part, 1 to 24 characters, that does not depend on the
-- database's ctype (the [[:alpha:]] class does): everything except ASCII
-- control, space, digits, punctuation and symbols, the C1 controls, no-break
-- space and the format and separator characters. The excluded range from
-- U+007B to U+00BF also holds three letters, U+00AA, U+00B5 and U+00BA, which
-- the site's own check (\p{L}{1,24}, bnetauth.ts) lets through and this
-- refuses; claim_characters skips an entry this refuses.
create function public._bnet_name_ok(v text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select v ~ '^[^\x01-\x40\x5b-\x60\x7b-\xbf\u2000-\u206f\u2028\u2029\ufeff]{1,24}-[^\x01-\x40\x5b-\x60\x7b-\xbf\u2000-\u206f\u2028\u2029\ufeff]{1,24}$';
$$;

revoke all on function public._bnet_name_ok(text) from public, anon, authenticated;

create table public.bnet_listed (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players (id) on delete cascade,
  region text not null check (region in ('us', 'eu', 'kr', 'tw')),
  -- "First-Second", letters only, as syncpacket.character_ref names it.
  name text not null check (public._bnet_name_ok(name)),
  listed_at timestamptz not null default now()
);

create unique index bnet_listed_one_owner on public.bnet_listed (region, lower(name));
create index bnet_listed_player on public.bnet_listed (player_id);

alter table public.bnet_listed enable row level security;
create policy bnet_listed_select_own on public.bnet_listed
  for select to authenticated using (player_id = (select auth.uid()));
create policy bnet_listed_delete_own on public.bnet_listed
  for delete to authenticated using (player_id = (select auth.uid()));
revoke all on table public.bnet_listed from public, anon, authenticated;
grant select, delete on table public.bnet_listed to authenticated;

-- At most one claimed character per (region, realm, name) across players.
create unique index characters_one_claim on public.characters (region, lower(realm), lower(name))
  where claimed;
-- One listing marks one realm (ruleset) of a name per player, not every one.
create unique index characters_one_claim_per_player on public.characters (player_id, region, lower(name))
  where claimed;

-- A character the companion inserts after a listing is claimed from the start,
-- unless another claimed row already holds the character.
create function public._claim_on_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.bnet_listed b
    where b.player_id = new.player_id and b.region = new.region
      and lower(b.name) = lower(new.name)
  ) and not exists (
    select 1 from public.characters c
    where c.claimed and c.region = new.region and lower(c.name) = lower(new.name)
      and (c.player_id = new.player_id or lower(c.realm) = lower(new.realm))
  ) then
    new.claimed := true;
    new.claimed_via_bnet := true;
  end if;
  return new;
end;
$$;

create trigger characters_claim_on_insert
  before insert on public.characters
  for each row execute function public._claim_on_insert();

revoke all on function public._claim_on_insert() from public, anon, authenticated;

-- p_player: the player's id from the server's own sign-in (never the caller's
-- claim). chars: at most 50 objects {region, first, second}: the complete list
-- Blizzard gave for this player. It replaces the player's previous listing.
create function public.claim_characters(p_player uuid, chars jsonb)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  e jsonb;
  key text;
  n integer := 0;
begin
  if p_player is null or not exists (select 1 from auth.users u where u.id = p_player) then
    raise exception 'no such player' using errcode = '22023';
  end if;
  if jsonb_typeof(chars) <> 'array' or jsonb_array_length(chars) > 50 then
    raise exception 'too many characters' using errcode = '54000';
  end if;
  insert into public.players (id) values (p_player) on conflict (id) do nothing;
  -- Calls for one player run one at a time; everything below reads after the lock.
  perform 1 from public.players p where p.id = p_player for no key update;

  -- The new list replaces the old: what Blizzard no longer lists is un-claimed.
  update public.characters c
    set claimed = false, claimed_via_bnet = false
    where c.player_id = p_player and c.claimed_via_bnet;
  delete from public.bnet_listed b where b.player_id = p_player;

  for e in select * from jsonb_array_elements(chars) loop
    if jsonb_typeof(e) <> 'object'
      or jsonb_typeof(e -> 'region') <> 'string'
      or (e ->> 'region') not in ('us', 'eu', 'kr', 'tw')
      or jsonb_typeof(e -> 'first') <> 'string'
      or jsonb_typeof(e -> 'second') <> 'string'
    then
      raise exception 'bad character' using errcode = '22023';
    end if;
    key := (e ->> 'first') || '-' || (e ->> 'second');
    -- An entry this site would not name is skipped, never fatal: one odd name
    -- must not stop the rest of the list, or the sign-in.
    if not public._bnet_name_ok(key) then
      continue;
    end if;
    -- Blizzard's list is the authority: any other player's claim is withdrawn.
    update public.characters c
      set claimed = false, claimed_via_bnet = false
      where c.player_id <> p_player and c.claimed_via_bnet
        and c.region = e ->> 'region' and lower(c.name) = lower(key);
    delete from public.bnet_listed b
      where b.player_id <> p_player and b.region = e ->> 'region' and lower(b.name) = lower(key);
    insert into public.bnet_listed (player_id, region, name)
    values (p_player, e ->> 'region', key)
    on conflict (region, lower(name)) do nothing;
    n := n + 1;
  end loop;

  if (select count(*) from public.bnet_listed b where b.player_id = p_player) > 50 then
    raise exception 'too many characters' using errcode = '54000';
  end if;

  -- Mark the rows the companion already synced (a row held claimed by someone
  -- else is left alone; the unique index would refuse it).
  -- At most one row per (region, lower(name)): the most recently synced.
  update public.characters c
    set claimed = true, claimed_via_bnet = true
    where c.id in (
      select distinct on (x.region, lower(x.name)) x.id
      from public.characters x
      where x.player_id = p_player
        and exists (
          select 1 from public.bnet_listed b
          where b.player_id = p_player and b.region = x.region and lower(b.name) = lower(x.name)
        )
        and not exists (
          select 1 from public.characters o
          where o.claimed and o.region = x.region and lower(o.name) = lower(x.name)
            and (o.player_id = p_player or lower(o.realm) = lower(x.realm))
        )
      order by x.region, lower(x.name), x.updated_at desc, x.id
    );
  return n;
end;
$$;

revoke all on function public.claim_characters(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.claim_characters(uuid, jsonb) to service_role;

-- The 30-day rule: drop listings older than 30 days and un-claim what they marked.
create function public.purge_stale_claims()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  with gone as (
    delete from public.bnet_listed where listed_at < now() - interval '30 days' returning 1
  )
  select count(*)::integer into n from gone;
  update public.characters c
    set claimed = false, claimed_via_bnet = false
    where c.claimed_via_bnet
      and not exists (
        select 1 from public.bnet_listed b
        where b.player_id = c.player_id and b.region = c.region and lower(b.name) = lower(c.name)
      );
  return n;
end;
$$;

revoke all on function public.purge_stale_claims() from public, anon, authenticated;
grant execute on function public.purge_stale_claims() to service_role;
