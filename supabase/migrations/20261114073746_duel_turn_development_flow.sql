-- Alternating Duel practice. Development verdicts are deliberately separate
-- from pose verification, competitive results, rewards and the legacy flow.
create table private.duel_turn_matches (
  id uuid primary key default gen_random_uuid(),
  launch_id uuid not null unique references private.duel_flow_matches(id) on delete cascade,
  room_id uuid not null references public.duel_rooms(id) on delete cascade,
  game_id text not null check (game_id in ('one-more','just-right','pawrange')),
  round_count integer not null check (round_count in (3,5)),
  current_turn_id uuid,
  revision bigint not null default 1 check (revision>0),
  verification_mode text not null default 'development' check (verification_mode='development'),
  competitive boolean not null default false check (not competitive),
  created_at timestamptz not null default clock_timestamp()
);
create index duel_turn_matches_room_idx on private.duel_turn_matches(room_id);

create table private.duel_turn_players (
  match_id uuid not null references private.duel_turn_matches(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  dog_id uuid not null references public.dogs(id) on delete cascade,
  slot smallint not null check (slot in (1,2)),
  name text not null,
  ready boolean not null default false,
  score integer not null default 0 check (score>=0),
  completed_turns integer not null default 0 check (completed_turns between 0 and 5),
  primary key(match_id,user_id), unique(match_id,slot)
);
create index duel_turn_players_user_idx on private.duel_turn_players(user_id);
create index duel_turn_players_dog_idx on private.duel_turn_players(dog_id);

create table private.duel_turn_attempts (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references private.duel_turn_matches(id) on delete cascade,
  turn_number integer not null check (turn_number between 1 and 10),
  attempt_number integer not null default 1 check (attempt_number>0),
  active_user_id uuid not null references auth.users(id) on delete cascade,
  phase text not null check (phase in ('setup','handoff','countdown','playing','awaiting_result','turn_result','complete','interrupted')),
  interrupted_from text check (interrupted_from in ('setup','handoff','countdown','playing','awaiting_result','turn_result')),
  starts_at timestamptz,
  ends_at timestamptz,
  config jsonb not null,
  request_id uuid,
  request_payload jsonb,
  outcome jsonb,
  created_at timestamptz not null default clock_timestamp(),
  unique(match_id,turn_number,attempt_number),
  unique(match_id,request_id),
  check ((starts_at is null and ends_at is null) or
    (starts_at is not null and ends_at is not null and ends_at=starts_at+interval '20 seconds')),
  check ((request_id is null and request_payload is null and outcome is null) or
    (request_id is not null and request_payload is not null and outcome is not null and
     outcome->>'source'='dev' and outcome->>'result' in ('pass','fail','timed')))
);
create index duel_turn_attempts_user_idx on private.duel_turn_attempts(active_user_id);
alter table private.duel_turn_matches add constraint duel_turn_current_attempt_fk
  foreign key(current_turn_id) references private.duel_turn_attempts(id) on delete set null;
create index duel_turn_current_attempt_idx on private.duel_turn_matches(current_turn_id);
alter table private.duel_turn_matches enable row level security;
alter table private.duel_turn_players enable row level security;
alter table private.duel_turn_attempts enable row level security;
revoke all on private.duel_turn_matches,private.duel_turn_players,private.duel_turn_attempts from public,anon,authenticated;

-- Internal only. Caller holds the room lock before touching match/turn state.
create function private.duel_turn_snapshot(target_match_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); m private.duel_turn_matches; t private.duel_turn_attempts;
  room_host uuid; participants jsonb; next_user uuid;
begin
  if actor is null then raise exception 'DUEL_AUTH_REQUIRED'; end if;
  select * into m from private.duel_turn_matches where id=target_match_id;
  if not found or not private.duel_is_member(m.room_id) then raise exception 'DUEL_ROOM_NOT_FOUND'; end if;
  if not exists(select 1 from private.duel_turn_players where match_id=m.id and user_id=actor) then raise exception 'DUEL_TURN_NOT_FOUND'; end if;
  select * into strict t from private.duel_turn_attempts where id=m.current_turn_id;
  select host_user_id into room_host from public.duel_rooms where id=m.room_id;
  select jsonb_agg(jsonb_build_object('userId',p.user_id,'dogId',p.dog_id,'name',p.name,'slot',p.slot,
    'ready',p.ready,'score',p.score,'completedTurns',p.completed_turns) order by p.slot)
    into participants from private.duel_turn_players p where p.match_id=m.id;
  if t.turn_number < m.round_count*2 then
    select user_id into next_user from private.duel_turn_players where match_id=m.id and user_id<>t.active_user_id;
  end if;
  return jsonb_build_object('roomId',m.room_id,'matchId',m.id,'turnId',t.id,'gameId',m.game_id,
    'phase',t.phase,'revision',m.revision,'serverTime',clock_timestamp(),'hostUserId',room_host,'meUserId',actor,
    'activeUserId',t.active_user_id,'nextUserId',next_user,'roundNumber',(t.turn_number+1)/2,
    'roundCount',m.round_count,'turnNumber',t.turn_number,'turnCount',m.round_count*2,
    'startsAt',t.starts_at,'endsAt',t.ends_at,'config',t.config,'players',participants,'outcome',t.outcome,
    'verificationMode','development','competitive',false);
end; $$;
revoke all on function private.duel_turn_snapshot(uuid) from public,anon,authenticated;

create function private.duel_turn_action(target_room_id uuid,action_name text,expected_turn_id uuid default null,action_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid(); room_row public.duel_rooms; launch private.duel_flow_matches;
  m private.duel_turn_matches; t private.duel_turn_attempts; prior private.duel_turn_attempts;
  me private.duel_turn_players; at_time timestamptz; changed boolean:=false;
  participants integer; next_id uuid; next_user uuid; next_number integer;
  config_value jsonb; sequence_value jsonb; object_value jsonb;
  poses text[]:=array['sit','down','stand']; last_pose text; stance_value text; result_value text;
  ready_value boolean; req_id uuid; measured_value integer; error_value integer; points_value integer;
  normalized_payload jsonb; inactive boolean;
begin
  if actor is null then raise exception 'DUEL_AUTH_REQUIRED'; end if;
  if action_name is null or action_name not in ('get','configure','ready','start','dev_result','advance','retry','interrupt')
    or action_payload is null or jsonb_typeof(action_payload)<>'object' then raise exception 'DUEL_TURN_INVALID_REQUEST'; end if;
  if not private.duel_is_member(target_room_id) then raise exception 'DUEL_ROOM_NOT_FOUND'; end if;
  -- Room-first locking matches all room RPCs. No nested room RPC takes an
  -- advisory user lock after this point, preventing inverted lock order.
  select * into room_row from public.duel_rooms where id=target_room_id for update;
  if not found or not private.duel_is_member(target_room_id) then raise exception 'DUEL_ROOM_NOT_FOUND'; end if;
  select * into launch from private.duel_flow_matches where room_id=target_room_id and is_current;
  if room_row.selected_game='rock-paper-woof' or launch.game_id='rock-paper-woof' then raise exception 'DUEL_GAME_PAUSED'; end if;
  if launch.id is null or launch.game_id not in ('one-more','just-right','pawrange') then raise exception 'DUEL_TURN_NOT_FOUND'; end if;
  select * into m from private.duel_turn_matches where launch_id=launch.id for update;
  at_time:=clock_timestamp();
  if not found then
    if action_name<>'get' then raise exception 'DUEL_TURN_NOT_FOUND'; end if;
    if room_row.phase<>'playing' or room_row.selected_game<>launch.game_id or room_row.expires_at<=at_time then raise exception 'DUEL_TURN_INACTIVE'; end if;
    select count(*) into participants from public.duel_room_players p join public.dogs d on d.id=p.dog_id and d.owner_id=p.user_id where p.room_id=target_room_id;
    if participants<>2 then raise exception 'DUEL_FRIEND_REQUIRED'; end if;
    insert into private.duel_turn_matches(launch_id,room_id,game_id,round_count)
      values(launch.id,target_room_id,launch.game_id,case when launch.game_id='one-more' then 5 else 3 end) returning * into m;
    insert into private.duel_turn_players(match_id,user_id,dog_id,slot,name)
      select m.id,p.user_id,p.dog_id,p.slot,p.name from public.duel_room_players p where p.room_id=target_room_id;
    sequence_value:=case when m.game_id='one-more' then jsonb_build_array(poses[1+get_byte(decode(replace(gen_random_uuid()::text,'-',''),'hex'),0)%3]) else '[]'::jsonb end;
    config_value:=jsonb_build_object('sequence',sequence_value,'stance','sit','targetSeconds',case when m.game_id='just-right' then 3 else 0 end,'objects','[]'::jsonb);
    select user_id into next_user from private.duel_turn_players where match_id=m.id and slot=1;
    if next_user<>room_row.host_user_id then raise exception 'DUEL_TURN_INACTIVE'; end if;
    insert into private.duel_turn_attempts(match_id,turn_number,active_user_id,phase,config)
      values(m.id,1,next_user,'setup',config_value) returning id into next_id;
    update private.duel_turn_matches set current_turn_id=next_id where id=m.id returning * into m;
    update public.duel_rooms set revision=revision+1,updated_at=at_time where id=target_room_id;
  end if;
  select * into strict t from private.duel_turn_attempts where id=m.current_turn_id for update;
  select * into me from private.duel_turn_players where match_id=m.id and user_id=actor;
  if not found then raise exception 'DUEL_TURN_NOT_FOUND'; end if;

  -- Validate and canonicalize development verdicts before deduplication. A
  -- retried request may read its current match even after a successful advance.
  if action_name='dev_result' then
    if action_payload-array['requestId','result','measuredMs']<>'{}'::jsonb or
      jsonb_typeof(action_payload->'requestId') is distinct from 'string' or
      jsonb_typeof(action_payload->'result') is distinct from 'string' then raise exception 'DUEL_TURN_INVALID_REQUEST'; end if;
    begin req_id:=(action_payload->>'requestId')::uuid;
    exception when invalid_text_representation then raise exception 'DUEL_TURN_INVALID_REQUEST'; end;
    result_value:=action_payload->>'result';
    if m.game_id='just-right' then
      if result_value not in ('timed','fail') then raise exception 'DUEL_TURN_INVALID_REQUEST'; end if;
    elsif result_value not in ('pass','fail') then raise exception 'DUEL_TURN_INVALID_REQUEST'; end if;
    if result_value='timed' then
      if jsonb_typeof(action_payload->'measuredMs') is distinct from 'number' then raise exception 'DUEL_TURN_INVALID_REQUEST'; end if;
      begin
        if (action_payload->>'measuredMs')::numeric not between 0 and 20000 or
          (action_payload->>'measuredMs')::numeric<>trunc((action_payload->>'measuredMs')::numeric) then raise exception 'DUEL_TURN_INVALID_REQUEST'; end if;
        measured_value:=(action_payload->>'measuredMs')::integer;
      exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'DUEL_TURN_INVALID_REQUEST'; end;
    elsif action_payload ? 'measuredMs' and action_payload->'measuredMs'<>'null'::jsonb then raise exception 'DUEL_TURN_INVALID_REQUEST'; end if;
    normalized_payload:=jsonb_build_object('requestId',req_id,'result',result_value,'measuredMs',measured_value);
    select * into prior from private.duel_turn_attempts where match_id=m.id and request_id=req_id;
    if found then
      if prior.active_user_id<>actor then raise exception 'DUEL_TURN_NOT_ACTIVE'; end if;
      if prior.id is distinct from expected_turn_id or prior.request_payload<>normalized_payload then raise exception 'DUEL_TURN_IDEMPOTENCY_CONFLICT'; end if;
      return private.duel_turn_snapshot(m.id);
    end if;
  end if;
  if (action_name<>'get' and expected_turn_id is null) or
    (expected_turn_id is not null and expected_turn_id<>t.id) then raise exception 'DUEL_TURN_STALE'; end if;
  if action_name in ('get','start','advance','retry','interrupt') and action_payload<>'{}'::jsonb then raise exception 'DUEL_TURN_INVALID_REQUEST'; end if;

  select count(*) into participants from private.duel_turn_players tp
    join public.duel_room_players rp on rp.room_id=m.room_id and rp.user_id=tp.user_id and rp.dog_id=tp.dog_id and rp.slot=tp.slot
    join public.dogs d on d.id=tp.dog_id and d.owner_id=tp.user_id where tp.match_id=m.id;
  inactive:=room_row.phase<>'playing' or room_row.selected_game is distinct from m.game_id or
    room_row.expires_at<=at_time or participants<>2 or not exists(
      select 1 from private.duel_turn_players where match_id=m.id and slot=1 and user_id=room_row.host_user_id);
  if inactive then
    if t.phase not in ('complete','interrupted') then
      update private.duel_turn_attempts set interrupted_from=t.phase,phase='interrupted' where id=t.id;
      update private.duel_turn_matches set revision=revision+1 where id=m.id;
      update public.duel_rooms set revision=revision+1,updated_at=at_time where id=target_room_id;
    end if;
    if action_name not in ('get','interrupt') then raise exception 'DUEL_TURN_INACTIVE'; end if;
    return private.duel_turn_snapshot(m.id);
  end if;
  -- Deadline reconciliation never invents a result or awards timeout points.
  if t.phase='countdown' and at_time>=t.starts_at then
    t.phase:='playing'; update private.duel_turn_attempts set phase=t.phase where id=t.id; changed:=true;
  end if;
  if t.phase='playing' and at_time>=t.ends_at then
    t.phase:='awaiting_result'; update private.duel_turn_attempts set phase=t.phase where id=t.id; changed:=true;
  end if;
  if action_name='get' then null;
  elsif action_name='configure' then
    if actor<>room_row.host_user_id then raise exception 'DUEL_HOST_REQUIRED'; end if;
    if t.phase<>'setup' or exists(select 1 from private.duel_turn_players where match_id=m.id and ready) then raise exception 'DUEL_TURN_CONFIG_LOCKED'; end if;
    if m.game_id='just-right' then
      stance_value:=action_payload->>'stance';
      if stance_value is null or stance_value not in ('sit','down') or action_payload-'stance'<>'{}'::jsonb then raise exception 'DUEL_TURN_INVALID_REQUEST'; end if;
      t.config:=jsonb_set(t.config,'{stance}',to_jsonb(stance_value));
    elsif m.game_id='pawrange' then
      object_value:=action_payload->'objects';
      if object_value is null or jsonb_typeof(object_value)<>'array' or action_payload-'objects'<>'{}'::jsonb then raise exception 'DUEL_TURN_INVALID_REQUEST'; end if;
      if jsonb_array_length(object_value)<>3 or exists(select 1 from jsonb_array_elements(object_value) v where jsonb_typeof(v)<>'string' or char_length(btrim(v#>>'{}')) not between 1 and 60) then raise exception 'DUEL_TURN_INVALID_REQUEST'; end if;
      select jsonb_agg(btrim(v#>>'{}') order by ord) into object_value from jsonb_array_elements(object_value) with ordinality a(v,ord);
      t.config:=jsonb_set(t.config,'{objects}',object_value);
    else raise exception 'DUEL_TURN_INVALID_REQUEST'; end if;
    update private.duel_turn_attempts set config=t.config where id=t.id; changed:=true;
  elsif action_name='ready' then
    if jsonb_typeof(action_payload->'ready') is distinct from 'boolean' or action_payload-'ready'<>'{}'::jsonb then raise exception 'DUEL_TURN_INVALID_REQUEST'; end if;
    ready_value:=(action_payload->>'ready')::boolean;
    if t.phase<>'setup' then
      if not (ready_value and me.ready and t.phase in ('handoff','countdown','playing','awaiting_result')) then raise exception 'DUEL_TURN_INVALID_PHASE'; end if;
    else
      if ready_value and m.game_id='pawrange' and jsonb_array_length(t.config->'objects')<>3 then raise exception 'DUEL_TURN_CONFIG_REQUIRED'; end if;
      if me.ready is distinct from ready_value then update private.duel_turn_players set ready=ready_value where match_id=m.id and user_id=actor; changed:=true; end if;
      if (select count(*)=2 and bool_and(ready) from private.duel_turn_players where match_id=m.id) then
        update private.duel_turn_attempts set phase='handoff' where id=t.id; changed:=true;
      end if;
    end if;
  elsif action_name='start' then
    if actor<>t.active_user_id then raise exception 'DUEL_TURN_NOT_ACTIVE'; end if;
    if t.phase in ('countdown','playing','awaiting_result') and t.starts_at is not null then null;
    else
      if t.phase<>'handoff' then raise exception 'DUEL_TURN_INVALID_PHASE'; end if;
      if m.game_id='pawrange' and jsonb_array_length(t.config->'objects')<>3 then raise exception 'DUEL_TURN_CONFIG_REQUIRED'; end if;
      update private.duel_turn_attempts set phase='countdown',starts_at=at_time+interval '3 seconds',ends_at=at_time+interval '23 seconds' where id=t.id; changed:=true;
    end if;
  elsif action_name='dev_result' then
    if actor<>t.active_user_id then raise exception 'DUEL_TURN_NOT_ACTIVE'; end if;
    if t.outcome is not null then raise exception 'DUEL_TURN_ALREADY_RESOLVED'; end if;
    if t.phase not in ('playing','awaiting_result') then raise exception 'DUEL_TURN_INVALID_PHASE'; end if;
    if result_value='timed' then error_value:=abs(measured_value-(t.config->>'targetSeconds')::integer*1000); points_value:=greatest(0,100-error_value/10);
    else points_value:=case when result_value='pass' then 1 else 0 end; end if;
    update private.duel_turn_attempts set phase='turn_result',request_id=req_id,request_payload=normalized_payload,
      outcome=jsonb_build_object('userId',actor,'result',result_value,'measuredMs',measured_value,'errorMs',error_value,'points',points_value,'source','dev') where id=t.id;
    update private.duel_turn_players set score=score+points_value,completed_turns=completed_turns+1 where match_id=m.id and user_id=actor; changed:=true;
  elsif action_name='advance' then
    if actor<>t.active_user_id then raise exception 'DUEL_TURN_NOT_ACTIVE'; end if;
    if t.phase='complete' then null;
    else
      if t.phase<>'turn_result' then raise exception 'DUEL_TURN_INVALID_PHASE'; end if;
      if t.turn_number=m.round_count*2 then update private.duel_turn_attempts set phase='complete' where id=t.id;
      else
        next_number:=t.turn_number+1; config_value:=t.config;
        if next_number%2=1 then
          if m.game_id='one-more' then
            sequence_value:=t.config->'sequence'; last_pose:=sequence_value->>-1; poses:=array_remove(poses,last_pose);
            sequence_value:=sequence_value||jsonb_build_array(poses[1+get_byte(decode(replace(gen_random_uuid()::text,'-',''),'hex'),0)%cardinality(poses)]);
            config_value:=jsonb_set(config_value,'{sequence}',sequence_value);
          elsif m.game_id='just-right' then config_value:=jsonb_set(config_value,'{targetSeconds}',to_jsonb((array[3,5,7])[(next_number+1)/2])); end if;
        end if;
        select user_id into next_user from private.duel_turn_players where match_id=m.id and user_id<>t.active_user_id;
        insert into private.duel_turn_attempts(match_id,turn_number,active_user_id,phase,config) values(m.id,next_number,next_user,'handoff',config_value) returning id into next_id;
        update private.duel_turn_matches set current_turn_id=next_id where id=m.id;
      end if;
      changed:=true;
    end if;
  elsif action_name='retry' then
    if actor<>t.active_user_id then raise exception 'DUEL_TURN_NOT_ACTIVE'; end if;
    if t.phase<>'interrupted' or t.outcome is not null then raise exception 'DUEL_TURN_INVALID_PHASE'; end if;
    if t.interrupted_from='setup' then update private.duel_turn_players set ready=false where match_id=m.id; end if;
    insert into private.duel_turn_attempts(match_id,turn_number,attempt_number,active_user_id,phase,config)
      values(m.id,t.turn_number,t.attempt_number+1,t.active_user_id,case when t.interrupted_from='setup' then 'setup' else 'handoff' end,t.config) returning id into next_id;
    update private.duel_turn_matches set current_turn_id=next_id where id=m.id; changed:=true;
  elsif action_name='interrupt' then
    if t.phase not in ('complete','turn_result','interrupted') then
      update private.duel_turn_attempts set interrupted_from=t.phase,phase='interrupted' where id=t.id; changed:=true;
    end if;
  end if;
  if changed then
    update private.duel_turn_matches set revision=revision+1 where id=m.id;
    update public.duel_rooms set revision=revision+1,updated_at=at_time where id=target_room_id;
  end if;
  return private.duel_turn_snapshot(m.id);
end; $$;
revoke all on function private.duel_turn_action(uuid,text,uuid,jsonb) from public,anon;
grant execute on function private.duel_turn_action(uuid,text,uuid,jsonb) to authenticated;
create function public.duel_turn_action(target_room_id uuid,action_name text,expected_turn_id uuid default null,action_payload jsonb default '{}'::jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select private.duel_turn_action(target_room_id,action_name,expected_turn_id,action_payload);
$$;
revoke all on function public.duel_turn_action(uuid,text,uuid,jsonb) from public,anon;
grant execute on function public.duel_turn_action(uuid,text,uuid,jsonb) to authenticated;
