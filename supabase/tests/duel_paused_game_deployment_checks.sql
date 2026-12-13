-- Read-only metadata verification after applying the pause migration.
select jsonb_build_object(
  'selectGuard',position('DUEL_GAME_PAUSED' in pg_get_functiondef('private.duel_flow_select_game(uuid,text)'::regprocedure))>0,
  'gameplayGuard',position('DUEL_GAME_PAUSED' in pg_get_functiondef('private.duel_flow_action(uuid,text,uuid,jsonb)'::regprocedure))>0,
  'startTriggerEnabled',exists(select 1 from pg_trigger where tgrelid='public.duel_rooms'::regclass and tgname='duel_block_paused_game_start' and tgenabled='O'),
  'triggerSecurityInvoker',not (select prosecdef from pg_proc where oid='private.duel_block_paused_game_start()'::regprocedure),
  'triggerClientExecutable',has_function_privilege('authenticated','private.duel_block_paused_game_start()','EXECUTE'),
  'flowRpcSecurityInvoker',not (select prosecdef from pg_proc where oid='public.duel_flow_action(uuid,text,uuid,jsonb)'::regprocedure),
  'flowRpcAnonExecutable',has_function_privilege('anon','public.duel_flow_action(uuid,text,uuid,jsonb)','EXECUTE'),
  'flowRpcAuthenticatedExecutable',has_function_privilege('authenticated','public.duel_flow_action(uuid,text,uuid,jsonb)','EXECUTE')
) as duel_pause_deployment;
