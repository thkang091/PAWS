-- Synthetic administrator SQL protocol test, always rolled back. No camera,
-- AI, competitive scores, rewards or live-user changes are exercised.
begin;
create temporary table duel_turn_assertions(message text not null);
create temporary table duel_turn_report(value jsonb not null);
create function pg_temp.duel_turn_assert(condition boolean,message text) returns void language plpgsql as $$ begin
  if condition is distinct from true then raise exception 'SMOKE_ASSERT: %',message; end if;
  insert into duel_turn_assertions values(message);
end; $$;
create function pg_temp.duel_turn_rpc(actor uuid,statement text) returns jsonb language plpgsql security invoker as $$
declare response jsonb; begin
  execute 'set local role authenticated'; perform set_config('request.jwt.claim.sub',coalesce(actor::text,''),true);
  execute statement into response; execute 'reset role'; return response;
exception when others then execute 'reset role'; raise; end; $$;
create function pg_temp.duel_turn_error(actor uuid,statement text,expected text) returns void language plpgsql as $$
declare rejected boolean:=false; begin
  begin perform pg_temp.duel_turn_rpc(actor,statement);
  exception when others then if position(expected in sqlerrm)=0 then raise; end if; rejected:=true; end;
  perform pg_temp.duel_turn_assert(rejected,'Denied: '||expected);
end; $$;
create function pg_temp.duel_turn_call(actor uuid,room uuid,action text,turn uuid default null,payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql as $$ begin
  return pg_temp.duel_turn_rpc(actor,format('select public.duel_turn_action(%L::uuid,%L,%L::uuid,%L::jsonb)',room,action,turn,payload));
end; $$;

do $$
#variable_conflict use_variable
declare
  host_id uuid:=gen_random_uuid(); guest_id uuid:=gen_random_uuid(); outsider_id uuid:=gen_random_uuid();
  host_dog uuid:=gen_random_uuid(); guest_dog uuid:=gen_random_uuid(); room_id uuid; turn_id uuid; match_id uuid; launch_id uuid;
  actor_id uuid; other_id uuid; request_id uuid; old_turn uuid; first_match uuid;
  created jsonb; state jsonb; other_state jsonb; before_state jsonb; payload jsonb; last_config jsonb;
  game text; action text; rounds integer; number integer; round_no integer; expected_points integer; measured integer;
  anchor timestamptz; old_revision bigint; count_before integer; old_score integer; old_completed integer;
begin
  insert into auth.users(id) values(host_id),(guest_id),(outsider_id);
  insert into public.profiles(id) values(host_id),(guest_id),(outsider_id) on conflict(id) do nothing;
  insert into public.dogs(id,owner_id,name,gender,age_years,breed,obedience_level,energy_level,dog_tag) values
    (host_dog,host_id,'Turn smoke host','unknown',3,'Test breed','beginner','moderate','DUEL-TURN-SMOKE-'||host_dog),
    (guest_dog,guest_id,'Turn smoke guest','unknown',3,'Test breed','beginner','moderate','DUEL-TURN-SMOKE-'||guest_dog);
  created:=pg_temp.duel_turn_rpc(host_id,format('select public.create_duel_room(%L::uuid,%L::uuid)',host_dog,gen_random_uuid()));
  room_id:=(created#>>'{room,id}')::uuid;
  perform pg_temp.duel_turn_rpc(guest_id,format('select public.join_duel_room(%L,%L::uuid)',created#>>'{room,code}',guest_dog));
  perform pg_temp.duel_turn_assert(not has_function_privilege('anon','public.duel_turn_action(uuid,text,uuid,jsonb)','EXECUTE'),'Anonymous role cannot call turn RPC');
  perform pg_temp.duel_turn_assert(has_function_privilege('authenticated','public.duel_turn_action(uuid,text,uuid,jsonb)','EXECUTE'),'Authenticated RPC grant exists');
  perform pg_temp.duel_turn_assert(not has_function_privilege('authenticated','private.duel_turn_snapshot(uuid)','EXECUTE'),'Snapshot helper cannot be called');
  perform pg_temp.duel_turn_assert(not has_table_privilege('authenticated','private.duel_turn_attempts','SELECT'),'Turn table is not directly readable');
  perform pg_temp.duel_turn_error(null,format('select public.duel_turn_action(%L::uuid,%L)',room_id,'get'),'DUEL_AUTH_REQUIRED');
  perform pg_temp.duel_turn_error(outsider_id,format('select public.duel_turn_action(%L::uuid,%L)',room_id,'get'),'DUEL_ROOM_NOT_FOUND');
  foreach game in array array['one-more','just-right','pawrange'] loop
    perform pg_temp.duel_turn_rpc(host_id,format('select public.reset_duel_round(%L::uuid)',room_id));
    perform pg_temp.duel_turn_rpc(host_id,format('select public.set_duel_ready(%L::uuid,true)',room_id));
    perform pg_temp.duel_turn_rpc(guest_id,format('select public.set_duel_ready(%L::uuid,true)',room_id));
    perform pg_temp.duel_turn_rpc(host_id,format('select public.select_duel_game(%L::uuid,%L)',room_id,game));
    perform pg_temp.duel_turn_rpc(host_id,format('select public.start_duel_room(%L::uuid)',room_id));
    state:=pg_temp.duel_turn_call(host_id,room_id,'get');
    match_id:=(state->>'matchId')::uuid; turn_id:=(state->>'turnId')::uuid; rounds:=case when game='one-more' then 5 else 3 end;
    perform pg_temp.duel_turn_assert(state->>'phase'='setup' and state->>'gameId'=game and (state->>'turnCount')::integer=rounds*2,'New setup and turn count: '||game);
    perform pg_temp.duel_turn_assert(state->>'verificationMode'='development' and state->'competitive'='false'::jsonb and state->'outcome'='null'::jsonb,'Development-only match is explicit');
    perform pg_temp.duel_turn_assert(state->>'activeUserId'=host_id::text and state->>'nextUserId'=guest_id::text,'Host starts and guest is next');
    other_state:=pg_temp.duel_turn_call(guest_id,room_id,'get');
    perform pg_temp.duel_turn_assert(other_state-'meUserId'-'serverTime'=state-'meUserId'-'serverTime','Both participants share exact initial state');
    state:=pg_temp.duel_turn_call(host_id,room_id,'get');
    perform pg_temp.duel_turn_assert(state->>'matchId'=match_id::text and state->>'turnId'=turn_id::text,'Refresh does not start a new match');
    perform pg_temp.duel_turn_error(host_id,format('select public.duel_turn_action(%L::uuid,%L,null,%L::jsonb)',room_id,'ready','{"ready":true}'),'DUEL_TURN_STALE');
    perform pg_temp.duel_turn_error(host_id,format('select public.duel_turn_action(%L::uuid,%L,%L::uuid,%L::jsonb)',room_id,'get',turn_id,'{"extra":1}'),'DUEL_TURN_INVALID_REQUEST');
    if game='pawrange' then
      perform pg_temp.duel_turn_error(host_id,format('select public.duel_turn_action(%L::uuid,%L,%L::uuid,%L::jsonb)',room_id,'ready',turn_id,'{"ready":true}'),'DUEL_TURN_CONFIG_REQUIRED');
      -- Setup interruption keeps configuration reachable after retry.
      state:=pg_temp.duel_turn_call(guest_id,room_id,'interrupt',turn_id); old_turn:=turn_id;
      perform pg_temp.duel_turn_error(guest_id,format('select public.duel_turn_action(%L::uuid,%L,%L::uuid)',room_id,'retry',turn_id),'DUEL_TURN_NOT_ACTIVE');
      state:=pg_temp.duel_turn_call(host_id,room_id,'retry',turn_id); turn_id:=(state->>'turnId')::uuid;
      perform pg_temp.duel_turn_assert(state->>'phase'='setup' and turn_id<>old_turn and state#>>'{players,0,ready}'='false','Interrupted setup retries as setup with new attempt');
      perform pg_temp.duel_turn_error(guest_id,format('select public.duel_turn_action(%L::uuid,%L,%L::uuid,%L::jsonb)',room_id,'configure',turn_id,'{"objects":["A","B","C"]}'),'DUEL_HOST_REQUIRED');
      perform pg_temp.duel_turn_error(host_id,format('select public.duel_turn_action(%L::uuid,%L,%L::uuid,%L::jsonb)',room_id,'configure',turn_id,'{"objects":["A",null,"C"]}'),'DUEL_TURN_INVALID_REQUEST');
      state:=pg_temp.duel_turn_call(host_id,room_id,'configure',turn_id,'{"objects":[" Soft ball ","Tug toy","Large soft toy"]}');
      perform pg_temp.duel_turn_assert(state#>>'{config,objects,0}'='Soft ball','Object names trimmed and synchronized');
    elsif game='just-right' then
      state:=pg_temp.duel_turn_call(host_id,room_id,'configure',turn_id,'{"stance":"down"}');
      perform pg_temp.duel_turn_assert(state#>>'{config,stance}'='down','Host can select shared hold pose');
    end if;
    state:=pg_temp.duel_turn_call(host_id,room_id,'ready',turn_id,'{"ready":true}');
    perform pg_temp.duel_turn_assert(state->>'phase'='setup','One ready participant cannot start');
    if game='just-right' then perform pg_temp.duel_turn_error(host_id,format('select public.duel_turn_action(%L::uuid,%L,%L::uuid,%L::jsonb)',room_id,'configure',turn_id,'{"stance":"sit"}'),'DUEL_TURN_CONFIG_LOCKED'); end if;
    state:=pg_temp.duel_turn_call(guest_id,room_id,'ready',turn_id,'{"ready":true}');
    perform pg_temp.duel_turn_assert(state->>'phase'='handoff','Both ready enter explicit handoff');
    if game='one-more' then
      -- Interrupted active turns never score, and retry cannot replay a stale ID.
      state:=pg_temp.duel_turn_call(host_id,room_id,'start',turn_id);
      state:=pg_temp.duel_turn_call(guest_id,room_id,'interrupt',turn_id); old_turn:=turn_id;
      perform pg_temp.duel_turn_assert(state->>'phase'='interrupted' and state#>>'{players,0,score}'='0','Interrupt awards no fabricated result');
      state:=pg_temp.duel_turn_call(host_id,room_id,'retry',turn_id); turn_id:=(state->>'turnId')::uuid;
      perform pg_temp.duel_turn_assert(state->>'phase'='handoff' and turn_id<>old_turn and state->>'turnNumber'='1','Retry restarts same index as a new turn ID');
      perform pg_temp.duel_turn_error(host_id,format('select public.duel_turn_action(%L::uuid,%L,%L::uuid)',room_id,'start',old_turn),'DUEL_TURN_STALE');
    end if;
    last_config:=null;
    for number in 1..rounds*2 loop
      turn_id:=(state->>'turnId')::uuid; round_no:=(number+1)/2;
      actor_id:=case when number%2=1 then host_id else guest_id end; other_id:=case when number%2=1 then guest_id else host_id end;
      perform pg_temp.duel_turn_assert(state->>'activeUserId'=actor_id::text and (state->>'roundNumber')::integer=round_no and (state->>'turnNumber')::integer=number,'Strict host/guest order: '||game||' '||number);
      if number%2=0 then perform pg_temp.duel_turn_assert(state->'config'=last_config,'Both players face the same round goal'); end if;
      if game='one-more' then
        perform pg_temp.duel_turn_assert(jsonb_array_length(state#>'{config,sequence}')=round_no,'Sequence adds one move only after both turns');
        if number%2=1 and number>1 then
          perform pg_temp.duel_turn_assert((state#>'{config,sequence}')-(-1)=last_config->'sequence','Sequence preserves the preceding prefix');
          perform pg_temp.duel_turn_assert(state#>'{config,sequence}'->>-1<>state#>'{config,sequence}'->>-2,'New pose differs from adjacent pose');
        end if;
      elsif game='just-right' then perform pg_temp.duel_turn_assert((state#>>'{config,targetSeconds}')::integer=(array[3,5,7])[round_no] and state#>>'{config,stance}'='down','Target and pose persist for the round');
      else perform pg_temp.duel_turn_assert(jsonb_array_length(state#>'{config,objects}')=3,'Agreed objects persist'); end if;
      last_config:=state->'config';
      perform pg_temp.duel_turn_error(other_id,format('select public.duel_turn_action(%L::uuid,%L,%L::uuid)',room_id,'start',turn_id),'DUEL_TURN_NOT_ACTIVE');
      state:=pg_temp.duel_turn_call(actor_id,room_id,'start',turn_id);
      perform pg_temp.duel_turn_assert(state->>'phase'='countdown' and (state->>'endsAt')::timestamptz=(state->>'startsAt')::timestamptz+interval '20 seconds','Shared countdown and deadline');
      before_state:=state; state:=pg_temp.duel_turn_call(actor_id,room_id,'start',turn_id);
      perform pg_temp.duel_turn_assert(state-'serverTime'=before_state-'serverTime','Duplicate start does not move deadlines');
      request_id:=gen_random_uuid();
      if game='just-right' then measured:=(state#>>'{config,targetSeconds}')::integer*1000+case when number%2=1 then 125 else 500 end; payload:=jsonb_build_object('requestId',request_id,'result','timed','measuredMs',measured); expected_points:=case when number%2=1 then 88 else 50 end;
      else payload:=jsonb_build_object('requestId',request_id,'result',case when number%2=1 then 'pass' else 'fail' end); expected_points:=case when number%2=1 then 1 else 0 end; end if;
      perform pg_temp.duel_turn_error(actor_id,format('select public.duel_turn_action(%L::uuid,%L,%L::uuid,%L::jsonb)',room_id,'dev_result',turn_id,payload),'DUEL_TURN_INVALID_PHASE');
      anchor:=clock_timestamp();
      update private.duel_turn_attempts set starts_at=anchor-case when number=2 then interval '21 seconds' else interval '1 second' end,
        ends_at=anchor+case when number=2 then interval '-1 seconds' else interval '19 seconds' end where id=turn_id;
      state:=pg_temp.duel_turn_call(actor_id,room_id,'get');
      perform pg_temp.duel_turn_assert(state->>'phase'=case when number=2 then 'awaiting_result' else 'playing' end and state->'outcome'='null'::jsonb,'Clock expiry never fabricates a verdict');
      if number=1 then
        perform pg_temp.duel_turn_error(actor_id,format('select public.duel_turn_action(%L::uuid,%L,%L::uuid,%L::jsonb)',room_id,'dev_result',turn_id,payload||'{"source":"ai"}'::jsonb),'DUEL_TURN_INVALID_REQUEST');
        if game='just-right' then
          perform pg_temp.duel_turn_error(actor_id,format('select public.duel_turn_action(%L::uuid,%L,%L::uuid,%L::jsonb)',room_id,'dev_result',turn_id,jsonb_set(payload,'{measuredMs}','-1')),'DUEL_TURN_INVALID_REQUEST');
          perform pg_temp.duel_turn_error(actor_id,format('select public.duel_turn_action(%L::uuid,%L,%L::uuid,%L::jsonb)',room_id,'dev_result',turn_id,jsonb_set(payload,'{measuredMs}','20001')),'DUEL_TURN_INVALID_REQUEST');
          perform pg_temp.duel_turn_error(actor_id,format('select public.duel_turn_action(%L::uuid,%L,%L::uuid,%L::jsonb)',room_id,'dev_result',turn_id,jsonb_set(payload,'{measuredMs}','3000.5')),'DUEL_TURN_INVALID_REQUEST');
          perform pg_temp.duel_turn_error(actor_id,format('select public.duel_turn_action(%L::uuid,%L,%L::uuid,%L::jsonb)',room_id,'dev_result',turn_id,payload-'measuredMs'),'DUEL_TURN_INVALID_REQUEST');
        else
          perform pg_temp.duel_turn_error(actor_id,format('select public.duel_turn_action(%L::uuid,%L,%L::uuid,%L::jsonb)',room_id,'dev_result',turn_id,payload||'{"measuredMs":3000}'::jsonb),'DUEL_TURN_INVALID_REQUEST');
        end if;
      end if;
      perform pg_temp.duel_turn_error(other_id,format('select public.duel_turn_action(%L::uuid,%L,%L::uuid,%L::jsonb)',room_id,'dev_result',turn_id,payload),'DUEL_TURN_NOT_ACTIVE');
      old_score:=(select p.score from private.duel_turn_players p where p.match_id=match_id and p.user_id=actor_id);
      old_completed:=(select completed_turns from private.duel_turn_players p where p.match_id=match_id and p.user_id=actor_id);
      state:=pg_temp.duel_turn_call(actor_id,room_id,'dev_result',turn_id,payload);
      perform pg_temp.duel_turn_assert(state->>'phase'='turn_result' and state#>>'{outcome,source}'='dev' and (state#>>'{outcome,points}')::integer=expected_points,'Only dev result applies practice points');
      perform pg_temp.duel_turn_assert((select p.score=old_score+expected_points and p.completed_turns=old_completed+1 from private.duel_turn_players p where p.match_id=match_id and p.user_id=actor_id),'Exactly one score and completed-turn increment');
      before_state:=state; state:=pg_temp.duel_turn_call(actor_id,room_id,'dev_result',turn_id,payload);
      perform pg_temp.duel_turn_assert(state-'serverTime'=before_state-'serverTime','Same verdict request is idempotent');
      perform pg_temp.duel_turn_error(actor_id,format('select public.duel_turn_action(%L::uuid,%L,%L::uuid,%L::jsonb)',room_id,'dev_result',turn_id,jsonb_set(payload,'{result}',to_jsonb(case when game='just-right' then 'fail' when number%2=1 then 'fail' else 'pass' end))-'measuredMs'),'DUEL_TURN_IDEMPOTENCY_CONFLICT');
      perform pg_temp.duel_turn_error(actor_id,format('select public.duel_turn_action(%L::uuid,%L,%L::uuid,%L::jsonb)',room_id,'dev_result',turn_id,jsonb_set(payload,'{requestId}',to_jsonb(gen_random_uuid()))),'DUEL_TURN_ALREADY_RESOLVED');
      perform pg_temp.duel_turn_error(other_id,format('select public.duel_turn_action(%L::uuid,%L,%L::uuid)',room_id,'advance',turn_id),'DUEL_TURN_NOT_ACTIVE');
      state:=pg_temp.duel_turn_call(actor_id,room_id,'advance',turn_id);
      perform pg_temp.duel_turn_assert(state->>'phase'=case when number=rounds*2 then 'complete' else 'handoff' end,'Explicit handoff advances once');
      before_state:=state; state:=pg_temp.duel_turn_call(actor_id,room_id,'dev_result',turn_id,payload);
      perform pg_temp.duel_turn_assert(state-'serverTime'=before_state-'serverTime','Late duplicate verdict after handoff cannot double-score');
    end loop;
    perform pg_temp.duel_turn_assert(state->>'phase'='complete' and state->'nextUserId'='null'::jsonb,'Final turn finishes without another player');
    perform pg_temp.duel_turn_assert((state#>>'{players,0,completedTurns}')::integer=rounds and (state#>>'{players,1,completedTurns}')::integer=rounds,'Both players have equal completed turns');
    first_match:=match_id;
    before_state:=state; state:=pg_temp.duel_turn_call(host_id,room_id,'get');
    perform pg_temp.duel_turn_assert(state-'meUserId'-'serverTime'=before_state-'meUserId'-'serverTime','Completed refresh preserves match');
  end loop;
  -- Reset/expiry/ownership/membership leave a readable stopped match, never a
  -- silently recreated game, while ordinary room cleanup stays available.
  perform pg_temp.duel_turn_rpc(host_id,format('select public.reset_duel_round(%L::uuid)',room_id));
  state:=pg_temp.duel_turn_call(host_id,room_id,'get');
  perform pg_temp.duel_turn_assert(state->>'matchId'=first_match::text and state->>'phase'='complete','Reset does not reinitialize a completed turn match');
  perform pg_temp.duel_turn_error(host_id,format('select public.duel_turn_action(%L::uuid,%L,%L::uuid)',room_id,'start',state->>'turnId'),'DUEL_TURN_INACTIVE');
  perform pg_temp.duel_turn_rpc(host_id,format('select public.set_duel_ready(%L::uuid,true)',room_id));
  perform pg_temp.duel_turn_rpc(guest_id,format('select public.set_duel_ready(%L::uuid,true)',room_id));
  perform pg_temp.duel_turn_rpc(host_id,format('select public.select_duel_game(%L::uuid,%L)',room_id,'one-more'));
  perform pg_temp.duel_turn_rpc(host_id,format('select public.start_duel_room(%L::uuid)',room_id));
  state:=pg_temp.duel_turn_call(host_id,room_id,'get');match_id:=(state->>'matchId')::uuid;turn_id:=(state->>'turnId')::uuid;
  perform pg_temp.duel_turn_assert(match_id<>first_match and state->>'phase'='setup','A new room launch creates one fresh turn match');
  update public.dogs set owner_id=outsider_id where id=guest_dog;
  state:=pg_temp.duel_turn_call(host_id,room_id,'get');
  perform pg_temp.duel_turn_assert(state->>'phase'='interrupted','Dog ownership change interrupts');
  update public.dogs set owner_id=guest_id where id=guest_dog;
  state:=pg_temp.duel_turn_call(host_id,room_id,'retry',turn_id);turn_id:=(state->>'turnId')::uuid;
  update public.duel_rooms set expires_at=clock_timestamp()-interval '1 second' where id=room_id;
  state:=pg_temp.duel_turn_call(host_id,room_id,'get');
  perform pg_temp.duel_turn_assert(state->>'phase'='interrupted','Expired room interrupts instead of advancing or scoring');
  perform pg_temp.duel_turn_error(host_id,format('select public.duel_turn_action(%L::uuid,%L,%L::uuid)',room_id,'retry',turn_id),'DUEL_TURN_INACTIVE');
  update public.duel_rooms set expires_at=clock_timestamp()+interval '1 day' where id=room_id;
  state:=pg_temp.duel_turn_call(host_id,room_id,'retry',turn_id);turn_id:=(state->>'turnId')::uuid;
  perform pg_temp.duel_turn_rpc(guest_id,format('select public.leave_duel_room(%L::uuid)',room_id));
  state:=pg_temp.duel_turn_call(host_id,room_id,'get');
  perform pg_temp.duel_turn_assert(state->>'phase'='interrupted','Remaining participant can read interruption after guest leaves');
  perform pg_temp.duel_turn_error(guest_id,format('select public.duel_turn_action(%L::uuid,%L)',room_id,'get'),'DUEL_ROOM_NOT_FOUND');
  perform pg_temp.duel_turn_call(host_id,room_id,'interrupt',turn_id);
  select count(*) into count_before from private.duel_turn_matches;
  update private.duel_flow_matches set game_id='rock-paper-woof',round_count=3 where id=(select launch_id from private.duel_turn_matches where id=match_id);
  update public.duel_rooms set selected_game='rock-paper-woof' where id=room_id;
  perform pg_temp.duel_turn_error(host_id,format('select public.duel_turn_action(%L::uuid,%L)',room_id,'get'),'DUEL_GAME_PAUSED');
  perform pg_temp.duel_turn_assert((select count(*) from private.duel_turn_matches)=count_before,'Paused game get cannot create a match');
  insert into duel_turn_report select jsonb_build_object('passed',true,'assertions',count(*),'activeGames',3,'completedTurns',22,'rollbackFollows',true) from duel_turn_assertions;
exception when others then
  insert into duel_turn_report values(jsonb_build_object('passed',false,'error',sqlerrm,'state',sqlstate,'rollbackFollows',true));
end; $$;
select value as duel_turn_smoke from duel_turn_report;
rollback;
