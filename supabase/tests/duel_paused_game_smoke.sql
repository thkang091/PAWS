-- Administrator-only smoke test. All identities and data are synthetic.
-- The result is returned before unconditional ROLLBACK. No existing rows change.
-- Recording acknowledgments/timestamps are fixtures, not camera validation.
begin;
create temporary table duel_pause_assertions(message text not null);
create temporary table duel_pause_report(value jsonb not null);
create function pg_temp.duel_pause_assert(condition boolean, message text)
returns void language plpgsql as $$ begin
  if condition is distinct from true then raise exception 'SMOKE_ASSERT: %',message; end if;
  insert into duel_pause_assertions values(message);
end; $$;
create function pg_temp.duel_pause_rpc(actor uuid, statement text)
returns jsonb language plpgsql security invoker as $$ declare result jsonb; begin
  execute 'set local role authenticated';
  perform set_config('request.jwt.claim.sub',coalesce(actor::text,''),true);
  execute statement into result;
  execute 'reset role'; return result;
exception when others then execute 'reset role'; raise;
end; $$;
create function pg_temp.duel_pause_error(actor uuid, statement text, expected text)
returns void language plpgsql as $$ declare rejected boolean:=false; begin
  begin perform pg_temp.duel_pause_rpc(actor,statement);
  exception when others then if position(expected in sqlerrm)=0 then raise; end if; rejected:=true; end;
  perform pg_temp.duel_pause_assert(rejected,'Denied: '||expected);
end; $$;
create function pg_temp.duel_pause_flow(actor uuid, room uuid, action text, round uuid, payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql as $$ begin
  return pg_temp.duel_pause_rpc(actor,format('select public.duel_flow_action(%L::uuid,%L,%L::uuid,%L::jsonb)',room,action,round,payload));
end; $$;
do $$
#variable_conflict use_variable
declare
  host_id uuid:=gen_random_uuid(); guest_id uuid:=gen_random_uuid(); outsider_id uuid:=gen_random_uuid();
  host_dog uuid:=gen_random_uuid(); guest_dog uuid:=gen_random_uuid(); room_id uuid; round_id uuid; match_id uuid;
  created jsonb; state jsonb; before_state jsonb; game text; action text; rounds integer; number integer; count_before integer; round_start timestamptz;
begin
  insert into auth.users(id) values(host_id),(guest_id),(outsider_id);
  insert into public.profiles(id) values(host_id),(guest_id),(outsider_id) on conflict(id) do nothing;
  insert into public.dogs(id,owner_id,name,gender,age_years,breed,obedience_level,energy_level,dog_tag) values
    (host_dog,host_id,'Duel pause smoke host','unknown',3,'Test breed','beginner','moderate','DUEL-PAUSE-SMOKE-'||host_dog),
    (guest_dog,guest_id,'Duel pause smoke guest','unknown',3,'Test breed','beginner','moderate','DUEL-PAUSE-SMOKE-'||guest_dog);
  created:=pg_temp.duel_pause_rpc(host_id,format('select public.create_duel_room(%L::uuid,%L::uuid)',host_dog,gen_random_uuid()));
  room_id:=(created#>>'{room,id}')::uuid;
  perform pg_temp.duel_pause_rpc(guest_id,format('select public.join_duel_room(%L,%L::uuid)',created#>>'{room,code}',guest_dog));
  perform pg_temp.duel_pause_rpc(host_id,format('select public.set_duel_ready(%L::uuid,true)',room_id));
  perform pg_temp.duel_pause_rpc(guest_id,format('select public.set_duel_ready(%L::uuid,true)',room_id));
  perform pg_temp.duel_pause_error(host_id,format('select public.select_duel_game(%L::uuid,%L)',room_id,'rock-paper-woof'),'DUEL_GAME_PAUSED');
  perform pg_temp.duel_pause_error(guest_id,format('select public.select_duel_game(%L::uuid,%L)',room_id,'rock-paper-woof'),'DUEL_HOST_REQUIRED');
  -- Administrator fixture represents a room that selected the game before pause.
  update public.duel_rooms set selected_game='rock-paper-woof' where id=room_id;
  perform pg_temp.duel_pause_error(host_id,format('select public.start_duel_room(%L::uuid)',room_id),'DUEL_GAME_PAUSED');
  perform pg_temp.duel_pause_assert((select phase='selecting' from public.duel_rooms where id=room_id),'Blocked start leaves room unchanged');
  perform pg_temp.duel_pause_assert((select count(*) from private.duel_flow_matches m where m.room_id=room_id)=0,'Blocked start creates no match');
  -- Use an ordinary allowed start, then construct only this synthetic paused match.
  perform pg_temp.duel_pause_rpc(host_id,format('select public.select_duel_game(%L::uuid,%L)',room_id,'one-more'));
  perform pg_temp.duel_pause_rpc(host_id,format('select public.start_duel_room(%L::uuid)',room_id));
  state:=pg_temp.duel_pause_flow(host_id,room_id,'get',null); match_id:=(state->>'matchId')::uuid; round_id:=(state->>'roundId')::uuid;
  update private.duel_flow_matches set game_id='rock-paper-woof',round_count=3 where id=match_id;
  update public.duel_rooms set selected_game='rock-paper-woof' where id=room_id;
  update private.duel_flow_rounds set phase='preparing' where id=round_id;
  before_state:=pg_temp.duel_pause_flow(host_id,room_id,'get',null);
  perform pg_temp.duel_pause_assert(before_state->>'gameId'='rock-paper-woof' and before_state->>'phase'='preparing','Paused match remains readable');
  foreach action in array array['choice','configure','ready','capturing','submit','continue','retry'] loop
    perform pg_temp.duel_pause_error(host_id,format('select public.duel_flow_action(%L::uuid,%L,%L::uuid)',room_id,action,round_id),'DUEL_GAME_PAUSED');
  end loop;
  state:=pg_temp.duel_pause_flow(host_id,room_id,'get',null);
  perform pg_temp.duel_pause_assert(state-'serverTime'=before_state-'serverTime','Denied mutations preserve the entire paused state');
  perform pg_temp.duel_pause_error(outsider_id,format('select public.duel_flow_action(%L::uuid,%L,%L::uuid)',room_id,'ready',round_id),'DUEL_ROOM_NOT_FOUND');
  perform pg_temp.duel_pause_error(null,format('select public.duel_flow_action(%L::uuid,%L,%L::uuid)',room_id,'ready',round_id),'DUEL_AUTH_REQUIRED');
  state:=pg_temp.duel_pause_flow(guest_id,room_id,'interrupt',round_id);
  perform pg_temp.duel_pause_assert(state->>'phase'='interrupted','Participant can interrupt paused match');
  perform pg_temp.duel_pause_assert(not has_function_privilege('authenticated','private.duel_block_paused_game_start()','EXECUTE'),'Pause trigger not callable by client');
  perform pg_temp.duel_pause_assert(not has_function_privilege('anon','public.duel_flow_action(uuid,text,uuid,jsonb)','EXECUTE'),'Anon flow access stays denied');
  foreach game in array array['one-more','just-right','pawrange'] loop
    perform pg_temp.duel_pause_rpc(host_id,format('select public.reset_duel_round(%L::uuid)',room_id));
    perform pg_temp.duel_pause_rpc(host_id,format('select public.set_duel_ready(%L::uuid,true)',room_id));
    perform pg_temp.duel_pause_rpc(guest_id,format('select public.set_duel_ready(%L::uuid,true)',room_id));
    perform pg_temp.duel_pause_rpc(host_id,format('select public.select_duel_game(%L::uuid,%L)',room_id,game));
    perform pg_temp.duel_pause_rpc(host_id,format('select public.start_duel_room(%L::uuid)',room_id));
    state:=pg_temp.duel_pause_flow(host_id,room_id,'get',null); rounds:=case when game='one-more' then 5 else 3 end;
    perform pg_temp.duel_pause_assert(state->>'gameId'=game,'Allowed game starts: '||game);
    for number in 1..rounds loop
      round_id:=(state->>'roundId')::uuid;
      if game='just-right' then perform pg_temp.duel_pause_flow(host_id,room_id,'configure',round_id,'{"stance":"down"}'); end if;
      if game='pawrange' then perform pg_temp.duel_pause_flow(host_id,room_id,'configure',round_id,'{"objects":["Soft ball","Rope toy","Large plush"]}'); end if;
      perform pg_temp.duel_pause_flow(host_id,room_id,'ready',round_id,'{"ready":true}');
      state:=pg_temp.duel_pause_flow(guest_id,room_id,'ready',round_id,'{"ready":true}');
      perform pg_temp.duel_pause_assert(state->>'phase'='countdown','Both ready: '||game||' '||number);
      perform pg_temp.duel_pause_flow(host_id,room_id,'capturing',round_id);
      perform pg_temp.duel_pause_flow(guest_id,room_id,'capturing',round_id);
      -- Administrator-only synthetic clock movement; never accepted by client RPC.
      round_start:=clock_timestamp()-interval '21 seconds';
      update private.duel_flow_rounds set starts_at=round_start,ends_at=round_start+interval '20 seconds' where id=round_id;
      state:=pg_temp.duel_pause_flow(host_id,room_id,'get',null);
      perform pg_temp.duel_pause_assert(state->>'phase'='review','Review: '||game||' '||number);
      perform pg_temp.duel_pause_flow(host_id,room_id,'submit',round_id,jsonb_build_object('recordingId',gen_random_uuid(),'durationSeconds',20));
      state:=pg_temp.duel_pause_flow(guest_id,room_id,'submit',round_id,jsonb_build_object('recordingId',gen_random_uuid(),'durationSeconds',20));
      perform pg_temp.duel_pause_assert(state->>'phase'='round_complete' and state->'score'='null'::jsonb,'Unscored recap: '||game||' '||number);
      state:=pg_temp.duel_pause_flow(host_id,room_id,'continue',round_id);
      perform pg_temp.duel_pause_assert(state->>'phase'='round_complete','Wait for both continue: '||game||' '||number);
      state:=pg_temp.duel_pause_flow(guest_id,room_id,'continue',round_id);
      perform pg_temp.duel_pause_assert(state->>'phase'=case when number=rounds then 'complete' else 'preparing' end,'Mutual continuation: '||game||' '||number);
    end loop;
  end loop;
  perform pg_temp.duel_pause_rpc(host_id,format('select public.reset_duel_round(%L::uuid)',room_id));
  perform pg_temp.duel_pause_rpc(host_id,format('select public.set_duel_ready(%L::uuid,true)',room_id));
  perform pg_temp.duel_pause_rpc(guest_id,format('select public.set_duel_ready(%L::uuid,true)',room_id));
  select count(*) into count_before from private.duel_flow_matches m where m.room_id=room_id;
  perform pg_temp.duel_pause_rpc(host_id,format('select public.select_duel_game(%L::uuid,%L)',room_id,'paws-says'));
  state:=pg_temp.duel_pause_rpc(host_id,format('select public.start_duel_room(%L::uuid)',room_id));
  perform pg_temp.duel_pause_assert(state#>>'{room,phase}'='playing','Legacy start remains available');
  perform pg_temp.duel_pause_assert((select count(*) from private.duel_flow_matches m where m.room_id=room_id)=count_before,'Legacy start creates no flow match');
  perform pg_temp.duel_pause_rpc(guest_id,format('select public.leave_duel_room(%L::uuid)',room_id));
  perform pg_temp.duel_pause_assert((select count(*) from public.duel_room_players p where p.room_id=room_id)=1,'Leave remains available');
  insert into duel_pause_report select jsonb_build_object('passed',true,'assertions',count(*),'activeGames',3,'completedRounds',11,'rollbackFollows',true) from duel_pause_assertions;
exception when others then
  insert into duel_pause_report values(jsonb_build_object('passed',false,'error',sqlerrm,'state',sqlstate,'rollbackFollows',true));
end; $$;
select value as duel_pause_smoke from duel_pause_report;
rollback;
