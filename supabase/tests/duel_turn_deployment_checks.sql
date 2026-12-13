-- Read-only inspection after applying the turn development migration.
select jsonb_build_object(
  'publicRpcSecurityInvoker',not (select prosecdef from pg_proc where oid='public.duel_turn_action(uuid,text,uuid,jsonb)'::regprocedure),
  'anonExecute',has_function_privilege('anon','public.duel_turn_action(uuid,text,uuid,jsonb)','EXECUTE'),
  'authenticatedExecute',has_function_privilege('authenticated','public.duel_turn_action(uuid,text,uuid,jsonb)','EXECUTE'),
  'snapshotClientExecute',has_function_privilege('authenticated','private.duel_turn_snapshot(uuid)','EXECUTE'),
  'tables',(select jsonb_agg(jsonb_build_object('name',c.relname,'rls',c.relrowsecurity,
    'clientSelect',has_table_privilege('authenticated',c.oid,'SELECT'),
    'clientWrite',has_table_privilege('authenticated',c.oid,'INSERT,UPDATE,DELETE')) order by c.relname)
    from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='private' and c.relname in ('duel_turn_matches','duel_turn_players','duel_turn_attempts')),
  'roomRealtime',exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='duel_rooms')
) as duel_turn_deployment;
