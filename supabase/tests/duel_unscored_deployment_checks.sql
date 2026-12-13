-- Read-only hosted/local schema checks. No application rows or private choices
-- are read. A pass establishes schema/permission deployment, not two-device QA.
select jsonb_build_object(
  'flowTables', (
    select jsonb_agg(jsonb_build_object('name',c.relname,'rls',c.relrowsecurity,
      'authenticatedSelect',has_table_privilege('authenticated',c.oid,'SELECT'),
      'authenticatedWrite',has_table_privilege('authenticated',c.oid,'INSERT,UPDATE,DELETE'),
      'anonSelect',has_table_privilege('anon',c.oid,'SELECT')) order by c.relname)
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='private' and c.relname in ('duel_flow_matches','duel_flow_rounds','duel_flow_players')
  ),
  'flowRpc', (
    select jsonb_build_object('securityDefiner',p.prosecdef,
      'authenticatedExecute',has_function_privilege('authenticated',p.oid,'EXECUTE'),
      'anonExecute',has_function_privilege('anon',p.oid,'EXECUTE'))
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname='duel_flow_action'
  ),
  'internalHelperGrants', (
    select jsonb_agg(jsonb_build_object('name',p.proname,
      'authenticatedExecute',has_function_privilege('authenticated',p.oid,'EXECUTE'),
      'anonExecute',has_function_privilege('anon',p.oid,'EXECUTE')) order by p.proname)
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='private' and p.proname in
      ('duel_flow_snapshot','duel_flow_new_round','duel_flow_room_transition','duel_flow_membership_changed')
  ),
  'roomTriggers', (
    select jsonb_agg(jsonb_build_object('name',tgname,'enabled',tgenabled) order by tgname)
    from pg_trigger where not tgisinternal and tgname in ('duel_flow_room_transition','duel_flow_membership_changed')
  ),
  'roomRealtime', exists(select 1 from pg_publication_tables
    where pubname='supabase_realtime' and schemaname='public' and tablename='duel_rooms')
) as duel_flow_deployment;
