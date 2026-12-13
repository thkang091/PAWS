-- Administrator-only, transactionally isolated hosted smoke test.
-- Requires both Duel migrations. Uses new synthetic identities exclusively.
-- No existing user rows are read or changed. No videos, AI, or Auth API calls.
-- The body catches test errors and records them so the final ROLLBACK always
-- runs. Inspect passed=true in the returned report AND completion of ROLLBACK.
-- Simulated recording acknowledgments/metadata test the protocol, not cameras.
begin;

create temporary table duel_flow_smoke_assertions(message text not null);
create temporary table duel_flow_smoke_report(value jsonb not null);

create function pg_temp.duel_flow_smoke_assert(condition boolean, message text)
returns void language plpgsql as $$
begin
  if condition is distinct from true then raise exception 'SMOKE_ASSERT: %',message; end if;
  insert into duel_flow_smoke_assertions values(message);
end;
$$;

-- SECURITY INVOKER deliberately exercises the real authenticated RPC grants.
-- actor_id and statement are generated solely by this fixed synthetic script.
create function pg_temp.duel_flow_smoke_rpc(actor_id uuid, statement text)
returns jsonb language plpgsql security invoker as $$
declare response jsonb;
begin
  execute 'set local role authenticated';
  perform set_config('request.jwt.claim.sub',coalesce(actor_id::text,''),true);
  execute statement into response;
  execute 'reset role';
  return response;
exception when others then
  execute 'reset role';
  raise;
end;
$$;

create function pg_temp.duel_flow_smoke_error(actor_id uuid, statement text, expected text)
returns void language plpgsql security invoker as $$
declare rejected boolean := false;
begin
  begin
    perform pg_temp.duel_flow_smoke_rpc(actor_id,statement);
  exception when others then
    if position(expected in sqlerrm)=0 then raise; end if;
    rejected := true;
  end;
  perform pg_temp.duel_flow_smoke_assert(rejected,'Denied: '||expected);
end;
$$;

create function pg_temp.duel_flow_smoke_action(actor_id uuid, room_id uuid, operation text, round_id uuid, payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security invoker as $$
begin
  return pg_temp.duel_flow_smoke_rpc(actor_id,format(
    'select public.duel_flow_action(%L::uuid,%L,%L::uuid,%L::jsonb)',room_id,operation,round_id,payload));
end;
$$;

do $$
declare
  host_id uuid := gen_random_uuid(); guest_id uuid := gen_random_uuid(); outsider_id uuid := gen_random_uuid();
  host_dog uuid := gen_random_uuid(); guest_dog uuid := gen_random_uuid();
  room_id uuid; round_id uuid; old_round uuid; match_id uuid; recording_id uuid;
  state jsonb; other_state jsonb; created jsonb; old_sequence jsonb;
  game text; number integer; rounds integer; index_value integer;
  sql_state text; error_message text; error_detail text; error_context text;
begin
  -- IDs are fresh UUIDs, unrelated to any account or dog in the project.
  insert into auth.users(id) values(host_id),(guest_id),(outsider_id);
  insert into public.profiles(id) values(host_id),(guest_id),(outsider_id) on conflict(id) do nothing;
  insert into public.dogs(id,owner_id,name,gender,age_years,breed,obedience_level,energy_level,dog_tag) values
    (host_dog,host_id,'Duel flow smoke host','unknown',3,'Test breed','beginner','moderate','DUEL-FLOW-SMOKE-'||host_dog),
    (guest_dog,guest_id,'Duel flow smoke guest','unknown',3,'Test breed','beginner','moderate','DUEL-FLOW-SMOKE-'||guest_dog);

  perform pg_temp.duel_flow_smoke_assert(not has_function_privilege('anon','public.duel_flow_action(uuid,text,uuid,jsonb)','EXECUTE'),'anon has no flow execution grant');
  perform pg_temp.duel_flow_smoke_assert(has_function_privilege('authenticated','public.duel_flow_action(uuid,text,uuid,jsonb)','EXECUTE'),'authenticated can execute the checked wrapper');
  perform pg_temp.duel_flow_smoke_assert(not has_table_privilege('authenticated','private.duel_flow_players','SELECT'),'private choices are not directly readable');

  created := pg_temp.duel_flow_smoke_rpc(host_id,format('select public.create_duel_room(%L::uuid,%L::uuid)',host_dog,gen_random_uuid()));
  room_id := (created#>>'{room,id}')::uuid;
  perform pg_temp.duel_flow_smoke_rpc(guest_id,format('select public.join_duel_room(%L,%L::uuid)',created#>>'{room,code}',guest_dog));
  perform pg_temp.duel_flow_smoke_error(null,format('select public.duel_flow_action(%L::uuid,%L)',room_id,'get'),'DUEL_AUTH_REQUIRED');
  perform pg_temp.duel_flow_smoke_error(outsider_id,format('select public.duel_flow_action(%L::uuid,%L)',room_id,'get'),'DUEL_ROOM_NOT_FOUND');

  foreach game in array array['rock-paper-woof','one-more','just-right','pawrange'] loop
    perform pg_temp.duel_flow_smoke_rpc(host_id,format('select public.reset_duel_round(%L::uuid)',room_id));
    perform pg_temp.duel_flow_smoke_rpc(host_id,format('select public.set_duel_ready(%L::uuid,true)',room_id));
    perform pg_temp.duel_flow_smoke_rpc(guest_id,format('select public.set_duel_ready(%L::uuid,true)',room_id));
    perform pg_temp.duel_flow_smoke_error(guest_id,format('select public.select_duel_game(%L::uuid,%L)',room_id,game),'DUEL_HOST_REQUIRED');
    perform pg_temp.duel_flow_smoke_rpc(host_id,format('select public.select_duel_game(%L::uuid,%L)',room_id,game));
    perform pg_temp.duel_flow_smoke_rpc(host_id,format('select public.start_duel_room(%L::uuid)',room_id));
    state := pg_temp.duel_flow_smoke_action(host_id,room_id,'get',null);
    match_id := (state->>'matchId')::uuid;
    rounds := case when game='one-more' then 5 else 3 end;
    perform pg_temp.duel_flow_smoke_assert(state->>'gameId'=game and state->>'phase'='preparing' and (state->>'roundCount')::int=rounds,'New match uses '||game);
    other_state := pg_temp.duel_flow_smoke_action(guest_id,room_id,'get',null);
    perform pg_temp.duel_flow_smoke_assert(other_state->>'matchId'=match_id::text and other_state->>'roundId'=state->>'roundId','Both participants read the same current match');
    old_sequence := '[]'::jsonb;

    for number in 1..rounds loop
      round_id := (state->>'roundId')::uuid;
      perform pg_temp.duel_flow_smoke_assert(state->>'matchId'=match_id::text and (state->>'roundNumber')::int=number,'Current round is bound to its original match');
      if game='rock-paper-woof' then
        state := pg_temp.duel_flow_smoke_action(host_id,room_id,'choice',round_id,'{"choice":"sit"}');
        other_state := pg_temp.duel_flow_smoke_action(guest_id,room_id,'get',null);
        perform pg_temp.duel_flow_smoke_assert(other_state#>'{players,0,choice}'='null'::jsonb and other_state#>>'{players,0,choiceLocked}'='true','Guest sees lock but not host choice');
        perform pg_temp.duel_flow_smoke_error(host_id,format('select public.duel_flow_action(%L::uuid,%L,%L::uuid,%L::jsonb)',room_id,'choice',round_id,'{"choice":"stand"}'),'DUEL_FLOW_CHOICE_LOCKED');
        state := pg_temp.duel_flow_smoke_action(guest_id,room_id,'choice',round_id,'{"choice":"down"}');
      elsif game='one-more' then
        perform pg_temp.duel_flow_smoke_assert(jsonb_array_length(state#>'{config,sequence}')=number,'Sequence grows by exactly one pose');
        if number>1 then
          for index_value in 0..number-2 loop
            perform pg_temp.duel_flow_smoke_assert(state#>'{config,sequence}'->index_value=old_sequence->index_value,'Previous sequence prefix is preserved');
          end loop;
          perform pg_temp.duel_flow_smoke_assert(state#>'{config,sequence}'->>-1 <> state#>'{config,sequence}'->>-2,'Adjacent identical poses are not generated');
        end if;
        old_sequence := state#>'{config,sequence}';
      elsif game='just-right' then
        perform pg_temp.duel_flow_smoke_assert((state#>>'{config,targetSeconds}')::int=(array[3,5,7])[number],'Just Right target progresses 3/5/7');
        state := pg_temp.duel_flow_smoke_action(host_id,room_id,'configure',round_id,'{"stance":"down"}');
      elsif game='pawrange' and number=1 then
        perform pg_temp.duel_flow_smoke_error(guest_id,format('select public.duel_flow_action(%L::uuid,%L,%L::uuid,%L::jsonb)',room_id,'ready',round_id,'{"ready":true}'),'DUEL_FLOW_CONFIG_REQUIRED');
        perform pg_temp.duel_flow_smoke_error(guest_id,format('select public.duel_flow_action(%L::uuid,%L,%L::uuid,%L::jsonb)',room_id,'configure',round_id,'{"objects":["Ball","Rope","Plush"]}'),'DUEL_HOST_REQUIRED');
        state := pg_temp.duel_flow_smoke_action(host_id,room_id,'configure',round_id,'{"objects":["Ball","Rope","Plush"]}');
      end if;
      if game='pawrange' then perform pg_temp.duel_flow_smoke_assert(state#>'{config,objects}'='["Ball","Rope","Plush"]'::jsonb,'Host object list persists across all stages'); end if;
      perform pg_temp.duel_flow_smoke_action(host_id,room_id,'ready',round_id,'{"ready":true}');
      state := pg_temp.duel_flow_smoke_action(guest_id,room_id,'ready',round_id,'{"ready":true}');
      perform pg_temp.duel_flow_smoke_assert(state->>'phase'='countdown' and (state->>'endsAt')::timestamptz-(state->>'startsAt')::timestamptz=interval '20 seconds','Both Ready schedule the same complete 20-second round');
      if game='rock-paper-woof' then perform pg_temp.duel_flow_smoke_assert(state#>'{players,0,choice}'='null'::jsonb,'Opponent choice remains hidden during countdown'); end if;
      perform pg_temp.duel_flow_smoke_action(host_id,room_id,'capturing',round_id);
      perform pg_temp.duel_flow_smoke_action(guest_id,room_id,'capturing',round_id);
      -- Move only this synthetic private round's timestamps. Unlike
      -- clock_timestamp(), statement_timestamp() is identical on both sides.
      update private.duel_flow_rounds set starts_at=statement_timestamp()-interval '21 seconds',
        ends_at=statement_timestamp()-interval '1 second' where id=round_id;
      state := pg_temp.duel_flow_smoke_action(host_id,room_id,'get',null);
      perform pg_temp.duel_flow_smoke_assert(state->>'phase'='review','Ended acknowledged capture moves to review');
      recording_id := gen_random_uuid();
      state := pg_temp.duel_flow_smoke_action(host_id,room_id,'submit',round_id,jsonb_build_object('recordingId',recording_id,'durationSeconds',20));
      perform pg_temp.duel_flow_smoke_assert(state->>'phase'='review' and state#>>'{players,0,submitted}'='true' and state#>>'{players,1,submitted}'='false','First metadata submission waits for peer');
      other_state := pg_temp.duel_flow_smoke_action(host_id,room_id,'submit',round_id,jsonb_build_object('recordingId',recording_id,'durationSeconds',20));
      perform pg_temp.duel_flow_smoke_assert(other_state->>'revision'=state->>'revision','Metadata retry is idempotent');
      state := pg_temp.duel_flow_smoke_action(guest_id,room_id,'submit',round_id,jsonb_build_object('recordingId',gen_random_uuid(),'durationSeconds',20));
      perform pg_temp.duel_flow_smoke_assert(state->>'phase'='round_complete' and state->>'verification'='disabled' and state->'score'='null'::jsonb and state->'winnerUserId'='null'::jsonb,'Both submissions finish only an unscored practice round');
      if game='rock-paper-woof' then perform pg_temp.duel_flow_smoke_assert(state#>>'{players,0,choice}'='sit' and state#>>'{players,1,choice}'='down','Choices reveal together after both submissions'); end if;
      state := pg_temp.duel_flow_smoke_action(host_id,room_id,'continue',round_id);
      perform pg_temp.duel_flow_smoke_assert(state->>'phase'='round_complete' and state->>'roundId'=round_id::text,'One participant cannot advance the other');
      state := pg_temp.duel_flow_smoke_action(guest_id,room_id,'continue',round_id);
      if number<rounds then
        perform pg_temp.duel_flow_smoke_assert(state->>'phase'='preparing' and state->>'roundId'<>round_id::text,'Mutual continuation creates a new round');
        perform pg_temp.duel_flow_smoke_error(host_id,format('select public.duel_flow_action(%L::uuid,%L,%L::uuid)',room_id,'interrupt',round_id),'DUEL_FLOW_STALE_ROUND');
      else
        perform pg_temp.duel_flow_smoke_assert(state->>'phase'='complete' and state->>'roundId'=round_id::text and state->'winnerUserId'='null'::jsonb,'Last round ends the existing match without a fabricated winner');
      end if;
    end loop;
  end loop;

  perform pg_temp.duel_flow_smoke_rpc(host_id,format('select public.reset_duel_round(%L::uuid)',room_id));
  perform pg_temp.duel_flow_smoke_rpc(host_id,format('select public.set_duel_ready(%L::uuid,true)',room_id));
  perform pg_temp.duel_flow_smoke_rpc(guest_id,format('select public.set_duel_ready(%L::uuid,true)',room_id));
  perform pg_temp.duel_flow_smoke_rpc(host_id,format('select public.select_duel_game(%L::uuid,%L)',room_id,'one-more'));
  perform pg_temp.duel_flow_smoke_rpc(host_id,format('select public.start_duel_room(%L::uuid)',room_id));
  state := pg_temp.duel_flow_smoke_action(host_id,room_id,'get',null); round_id := (state->>'roundId')::uuid;
  state := pg_temp.duel_flow_smoke_action(guest_id,room_id,'interrupt',round_id);
  perform pg_temp.duel_flow_smoke_assert(state->>'phase'='interrupted','Either participant can interrupt');
  state := pg_temp.duel_flow_smoke_action(host_id,room_id,'retry',round_id);
  perform pg_temp.duel_flow_smoke_assert(state->>'roundId'=round_id::text and state->>'phase'='interrupted','One retry acknowledgement cannot restart');
  state := pg_temp.duel_flow_smoke_action(guest_id,room_id,'retry',round_id);
  perform pg_temp.duel_flow_smoke_assert(state->>'roundId'<>round_id::text and state->>'roundNumber'='1' and state->>'phase'='preparing','Mutual retry creates a new attempt, same round');
  perform pg_temp.duel_flow_smoke_rpc(guest_id,format('select public.leave_duel_room(%L::uuid)',room_id));
  state := pg_temp.duel_flow_smoke_action(host_id,room_id,'get',null);
  perform pg_temp.duel_flow_smoke_assert(state->>'phase'='interrupted','Room membership departure interrupts active flow');
  perform pg_temp.duel_flow_smoke_rpc(host_id,format('select public.leave_duel_room(%L::uuid)',room_id));

  insert into duel_flow_smoke_report values(jsonb_build_object('passed',true,
    'assertions',(select count(*) from duel_flow_smoke_assertions),'games',4,'completedRounds',14,
    'syntheticUsers',3,'rollbackFollows',true,
    'limitations','SQL protocol test only. No Auth API login, camera, media upload, Realtime delivery, or AI verification.'));
exception when others then
  get stacked diagnostics sql_state=returned_sqlstate,error_message=message_text,error_detail=pg_exception_detail,error_context=pg_exception_context;
  execute 'reset role';
  insert into duel_flow_smoke_report values(jsonb_build_object('passed',false,'sqlState',sql_state,
    'error',error_message,'detail',error_detail,'context',error_context,'rollbackFollows',true));
end;
$$;

select value as duel_flow_hosted_smoke from duel_flow_smoke_report;
rollback;
