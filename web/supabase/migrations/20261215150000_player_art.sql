-- Player art: a player's own pictures on the site (M27-05; ADR-0050).
--
-- A private storage bucket, player-art, holds objects named
-- <player_id>/<uuid>, at most 3 MiB each, PNG, JPEG or WebP. The Storage API
-- enforces the size and the types; Postgres does not.
--
-- A player may list, read, sign URLs for and delete the objects under their
-- own id, and nothing else. There is deliberately no insert or update policy
-- for a player: only the site's server writes a picture, with service_role,
-- after it has re-encoded it (M27-06). A player who could upload directly
-- would skip the re-encode that strips EXIF and GPS data, and could store any
-- number of files. The server takes <player_id> from its own verified
-- session, never from the request.
--
-- art_pins says which picture shows where: on one of the player's characters
-- or on a faction, one per slot. The player selects, inserts and deletes only
-- their own rows (to change one, delete and insert). Rows cascade from the
-- player and from the character.
--
-- Account deletion. SQL cannot delete the pictures: a row removed from
-- storage.objects leaves its file behind, and Supabase refuses the delete.
-- The server removes a player's objects through the Storage API before
-- auth.admin.deleteUser(); art_orphans() lists, for service_role only, the
-- objects whose account is gone, so a sweep removes what that step missed.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('player-art', 'player-art', false, 3145728, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy player_art_select_own on storage.objects
  for select to authenticated
  using (bucket_id = 'player-art' and split_part(name, '/', 1) = (select auth.uid())::text);
create policy player_art_delete_own on storage.objects
  for delete to authenticated
  using (bucket_id = 'player-art' and split_part(name, '/', 1) = (select auth.uid())::text);

-- slot and level are the local art cache's names (wowlab_core.artstore).
create table public.art_pins (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null default auth.uid() references public.players (id) on delete cascade,
  character_id uuid,
  faction text check (faction in ('alliance', 'horde')),
  slot text not null check (slot in ('background', 'hero', 'logo', 'crest', 'class_icon', 'spec_icon')),
  object_path text not null,
  level text not null default 'full' check (level in ('full', 'install', 'off')),
  created_at timestamptz not null default now(),
  check (num_nonnulls(character_id, faction) = 1),
  -- The player's own folder, so a pin never names another player's picture.
  check (
    object_path ~ ('^' || player_id::text
      || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
  ),
  -- The character must be this player's (not checked for a faction pin).
  foreign key (character_id, player_id)
    references public.characters (id, player_id) on delete cascade,
  unique nulls not distinct (player_id, character_id, faction, slot)
);

create index art_pins_character_idx on public.art_pins (character_id);

revoke all on table public.art_pins from public, anon, authenticated;
grant select, delete on table public.art_pins to authenticated;
grant insert (character_id, faction, slot, object_path, level) on table public.art_pins to authenticated;

alter table public.art_pins enable row level security;

create policy art_pins_select_own on public.art_pins
  for select to authenticated using (player_id = (select auth.uid()));
create policy art_pins_insert_own on public.art_pins
  for insert to authenticated with check (player_id = (select auth.uid()));
create policy art_pins_delete_own on public.art_pins
  for delete to authenticated using (player_id = (select auth.uid()));

create function public.art_orphans()
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select o.name from storage.objects o
  where o.bucket_id = 'player-art'
    and not exists (select 1 from auth.users u where u.id::text = split_part(o.name, '/', 1))
  order by o.name;
$$;

revoke all on function public.art_orphans() from public, anon, authenticated;
grant execute on function public.art_orphans() to service_role;
