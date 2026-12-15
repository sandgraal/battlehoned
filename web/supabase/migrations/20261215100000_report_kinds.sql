-- The remaining report kinds (M27-03; ADR-0050, amendment of 2026-12-14).
--
-- Widens the closed list of kinds `reports.kind` takes to
-- wowlab_core.syncpacket.REPORT_KINDS. Nothing else changes: the body and
-- per-player caps, the policies and sync_reports() stand as they were.

alter table public.reports drop constraint reports_kind_check;
alter table public.reports add constraint reports_kind_check check (kind in (
    'char show',
    'char gear',
    'char spells',
    'char simc',
    'char pvp',
    'char history',
    'char twink',
    'char binds',
    'char macros',
    'talents char',
    'binds list',
    'binds coach',
    'macros list',
    'macros check',
    'addons list',
    'addons check',
    'addons scan',
    'addons crashes',
    'addons errors',
    'addons usage',
    'addons updates',
    'sv list',
    'sv list --orphans',
    'sv list --unreadable',
    'log practice-trends',
    'market history',
    'state plan',
    'snap list',
    'doctor',
    'char kept',
    'char sim-export',
    'char advise',
    'live recap',
    'mcp log',
    'snap verify',
    'profile list',
    'filemap gaps',
    'install show',
    'log practice',
    'talents list',
    'looks list'
));

-- The bounds migration (M26-28) checks a report's kind before any write with
-- public._valid_report_item(). Where it has been applied, that function takes
-- the same list; where it has not, there is nothing to replace.
do $migration$
begin
  if to_regprocedure('public._valid_report_item(jsonb)') is null then
    return;
  end if;
  create or replace function public._valid_report_item(item jsonb)
  returns boolean
  language sql
  immutable
  set search_path = ''
  as $$
    select coalesce(
      (item ->> 'kind') in (
        'char show',
        'char gear',
        'char spells',
        'char simc',
        'char pvp',
        'char history',
        'char twink',
        'char binds',
        'char macros',
        'talents char',
        'binds list',
        'binds coach',
        'macros list',
        'macros check',
        'addons list',
        'addons check',
        'addons scan',
        'addons crashes',
        'addons errors',
        'addons usage',
        'addons updates',
        'sv list',
        'sv list --orphans',
        'sv list --unreadable',
        'log practice-trends',
        'market history',
        'state plan',
        'snap list',
        'doctor',
        'char kept',
        'char sim-export',
        'char advise',
        'live recap',
        'mcp log',
        'snap verify',
        'profile list',
        'filemap gaps',
        'install show',
        'log practice',
        'talents list',
        'looks list'
      )
      and (item ->> 'schema_version') ~ '^[0-9a-f]{16}$'
      and octet_length((item -> 'body')::text) <= 524288,
      false
    );
  $$;
end
$migration$;
