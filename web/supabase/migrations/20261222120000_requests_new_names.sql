-- Read requests refuse the lab-addon's new saved-data names too (M30-14).
--
-- From the release named battlehoned on, the lab-addon saves the crew book as
-- BattlehonedCrewDB and its tooltip records as BattlehonedDeskDB. Both hold
-- other players' names, which never leave the player's computer in a read, as
-- WowLabCrewDB and WowLabDeskDB, the names up to release 0.7.0, never do.
--
-- _valid_request (20261215140000_requests.sql) is replaced by itself with those
-- two names added to the `sv dump` refusal, and nothing else: it takes no request
-- it did not take before. Its owner, its grants and the table's check, which
-- calls it by name, stay as they are.
--
-- Apply it before an addon that saves the new names is released.

create or replace function public._valid_request(command text, args jsonb)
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
      -- (battlehoned.syncrequest.CREW_FILES and CREW_VARIABLES).
      and lower(args ->> 'file') not in ('spy', 'spy.lua')
      and (public._plan_null(args -> 'path')
           or (public._request_words(args -> 'path', 1, 512)
               and (args ->> 'path') !~* '(WowLabCrewDB|WowLabDeskDB|BattlehonedCrewDB|BattlehonedDeskDB|SpyDB|SpyPerCharDB)'));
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

revoke all on function public._valid_request(text, jsonb) from public, anon;
grant execute on function public._valid_request(text, jsonb) to authenticated;
