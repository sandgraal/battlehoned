-- Report sync: the local reports, privately on the site (M26-11; ADR-0050,
-- amendment of 2026-12-14).
--
-- Table: reports. One row per character and kind, the latest report of that
-- kind (an older one never replaces a newer one). Private to the uploader:
-- a signed-in player selects and deletes only their own rows, and there is
-- no public view of it. Every row cascades from its character and from
-- players, so deleting either removes it (ADR-0050 decision 8).
--
-- Writes go through sync_reports() only: security definer, an empty
-- search_path, no dynamic SQL. It takes a packet of report items alone (the
-- reports scope and nothing else; sync_ingest takes everything else), and
-- holds the same bounds as wowlab_core.syncpacket.ReportItem: the closed list
-- of kinds, a 16-hex-digit schema version, an ISO-8601 time with an offset,
-- and a body that is a JSON object of at most 512 KiB as jsonb text. The
-- crew book has no kind here (ADR-0036; ADR-0050 decision 6), and no path
-- reaches a body: the client rewrites every absolute path before it sends
-- (syncpacket.PathSanitizer; decision 6). What is inside
-- a body is not checked against its model: the client did that, and nothing
-- in a body reaches anyone but its uploader.
--
-- Storage per player is capped (security review of M26-11): sync_reports
-- creates a character only while the player has fewer than 50, and refuses
-- a packet after which the player's reports would hold more than 32 MiB of
-- body text; both with errcode 54000, and nothing of that packet is written.
-- (sync_ingest has the same 50-character cap since M26-25, and both functions
-- take a lock on the player's row, a rate limit and row bounds since M26-28,
-- 20261214180000_sync_bounds.sql. Comment text only; the behaviour here is as applied.)

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players (id) on delete cascade,
  character_id uuid not null,
  -- The command, as typed after `wowlab` (syncpacket.REPORT_KINDS).
  kind text not null check (kind in (
    'char show', 'char gear', 'char spells', 'char simc', 'char pvp', 'char history',
    'char twink', 'char binds', 'char macros',
    'talents char',
    'binds list', 'binds coach', 'macros list', 'macros check',
    'addons list', 'addons check', 'addons scan', 'addons crashes',
    'addons errors', 'addons usage', 'addons updates',
    'sv list', 'sv list --orphans', 'sv list --unreadable',
    'log practice-trends',
    'market history',
    'state plan',
    'snap list',
    'doctor'
  )),
  -- syncpacket.report_schema_version: a digest of the report model's schema.
  schema_version text not null check (schema_version ~ '^[0-9a-f]{16}$'),
  body jsonb not null
    check (jsonb_typeof(body) = 'object' and octet_length(body::text) <= 524288),
  synced_at timestamptz not null check (isfinite(synced_at)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (player_id, character_id, kind),
  foreign key (character_id, player_id)
    references public.characters (id, player_id) on delete cascade
);

create index reports_character_idx on public.reports (character_id);

alter table public.sync_log add column reports integer not null default 0;

revoke all on table public.reports from public, anon, authenticated;
grant select, delete on table public.reports to authenticated;

alter table public.reports enable row level security;

create policy reports_select_own on public.reports
  for select to authenticated using (player_id = (select auth.uid()));
create policy reports_delete_own on public.reports
  for delete to authenticated using (player_id = (select auth.uid()));

-- Write one packet of reports (wowlab_core.syncpacket.SyncPacket with the
-- reports scope alone) for the device's player. A report replaces the
-- stored one of its character and kind unless the stored one is newer. Any
-- bad field fails a check or a cast and nothing of the packet is written.
create function public.sync_reports(device_token text, packet jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  dev public.devices%rowtype;
  item jsonb;
  ch jsonb;
  char_id uuid;
  report_id uuid;
  written integer := 0;
  bytes integer;
  max_characters constant integer := 50;
  max_report_bytes constant bigint := 33554432;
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
  if packet -> 'scopes' is distinct from '["reports"]'::jsonb then
    raise exception 'a reports packet has the reports scope alone' using errcode = '42501';
  end if;
  if jsonb_typeof(packet -> 'items') is distinct from 'array'
     or jsonb_array_length(packet -> 'items') > 200 then
    raise exception 'packet needs at most 200 items' using errcode = '22023';
  end if;

  for item in select value from jsonb_array_elements(packet -> 'items') loop
    if jsonb_typeof(item) <> 'object' or jsonb_typeof(item -> 'character') <> 'object' then
      raise exception 'item is not an object with a character' using errcode = '22023';
    end if;
    if item ->> 'type' is distinct from 'report' then
      raise exception 'item is not a report' using errcode = '22023';
    end if;
    if jsonb_typeof(item -> 'kind') is distinct from 'string'
       or jsonb_typeof(item -> 'schema_version') is distinct from 'string'
       or jsonb_typeof(item -> 'synced_at') is distinct from 'string'
       or jsonb_typeof(item -> 'body') is distinct from 'object' then
      raise exception 'report is malformed' using errcode = '22023';
    end if;
    ch := item -> 'character';

    if not exists (
      select 1 from public.characters c
      where c.player_id = dev.player_id
        and c.region = ch ->> 'region' and c.realm = ch ->> 'realm' and c.name = ch ->> 'name'
    ) and (
      select count(*) from public.characters c where c.player_id = dev.player_id
    ) >= max_characters then
      raise exception 'a player keeps at most % characters', max_characters
        using errcode = '54000';
    end if;

    insert into public.characters as c (player_id, region, realm, name)
    values (dev.player_id, ch ->> 'region', ch ->> 'realm', ch ->> 'name')
    on conflict (player_id, region, realm, name) do update set updated_at = now()
    returning c.id into char_id;

    report_id := null;
    insert into public.reports as r (player_id, character_id, kind, schema_version, body, synced_at)
    values (
      dev.player_id, char_id, item ->> 'kind', item ->> 'schema_version', item -> 'body',
      public._packet_time(item ->> 'synced_at')
    )
    on conflict (player_id, character_id, kind) do update set
      schema_version = excluded.schema_version,
      body = excluded.body,
      synced_at = excluded.synced_at,
      updated_at = now()
    where r.synced_at <= excluded.synced_at
    returning r.id into report_id;
    if report_id is not null then
      written := written + 1;
    end if;
  end loop;

  -- Checked once the packet is in: past the cap, the raise undoes it all.
  if (
    select coalesce(sum(octet_length(r.body::text)), 0) from public.reports r
    where r.player_id = dev.player_id
  ) > max_report_bytes then
    raise exception 'a player''s reports hold at most 32 MiB' using errcode = '54000';
  end if;

  update public.devices d set last_seen_at = now() where d.id = dev.id;
  insert into public.sync_log (player_id, device_id, schema_version, scopes, reports, packet_bytes)
  values (dev.player_id, dev.id, 1, array['reports'], written, bytes);

  return jsonb_build_object('reports', written);
end;
$$;

revoke all on function public.sync_reports(text, jsonb) from public;
grant execute on function public.sync_reports(text, jsonb) to anon, authenticated;
