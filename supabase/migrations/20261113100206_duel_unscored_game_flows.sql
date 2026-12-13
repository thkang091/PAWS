-- Four Same-place practice flows. No AI, action verdict, score, winner, media
-- upload, ranking, or rewards. Submitted metadata means only recorded locally.
-- All flow tables are private. The only client entry point is a checked RPC;
-- the existing room revision remains the Realtime notification source.
alter table public.duel_rooms drop constraint duel_rooms_selected_game_check;
alter table public.duel_rooms add constraint duel_rooms_selected_game_check
  check (selected_game in ('paws-says','rock-paper-woof','one-more','just-right','pawrange'));

create table private.duel_flow_matches (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.duel_rooms(id) on delete cascade,
  game_id text not null check (game_id in ('rock-paper-woof','one-more','just-right','pawrange')),
  round_count integer not null check (round_count in (3,5)),
  current_round_id uuid,
  is_current boolean not null default true,
  revision bigint not null default 1 check (revision > 0),
  rules_version text not null default 'duel-unscored-v1' check (rules_version = 'duel-unscored-v1'),
  base_config jsonb not null default '{"stance":"sit","objects":[]}'::jsonb,
  created_at timestamptz not null default clock_timestamp()
);
create unique index duel_flow_current_room_idx on private.duel_flow_matches(room_id) where is_current;
create index duel_flow_matches_room_idx on private.duel_flow_matches(room_id);

create table private.duel_flow_rounds (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references private.duel_flow_matches(id) on delete cascade,
  round_number integer not null check (round_number between 1 and 5),
  attempt_number integer not null default 1 check (attempt_number > 0),
  phase text not null default 'preparing' check (phase in
    ('preparing','countdown','recording','review','round_complete','complete','interrupted')),
  duration_seconds integer not null default 20 check (duration_seconds = 20),
  starts_at timestamptz,
  ends_at timestamptz,
  config jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  unique (match_id, round_number, attempt_number),
  check ((starts_at is null and ends_at is null) or
    (starts_at is not null and ends_at = starts_at + interval '20 seconds'))
);
alter table private.duel_flow_matches add constraint duel_flow_current_round_fk
  foreign key (current_round_id) references private.duel_flow_rounds(id) on delete set null;
create index duel_flow_current_round_idx on private.duel_flow_matches(current_round_id);

create table private.duel_flow_players (
  round_id uuid not null references private.duel_flow_rounds(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  dog_id uuid not null references public.dogs(id) on delete cascade,
  slot smallint not null check (slot in (1,2)),
  name text not null,
  choice text check (choice in ('sit','down','stand')),
  camera_ready boolean not null default false,
  capturing boolean not null default false,
  submitted_at timestamptz,
  recording_id uuid,
  duration_seconds numeric,
  continued boolean not null default false,
  primary key (round_id,user_id),
  unique (round_id,slot),
  check ((submitted_at is null and recording_id is null and duration_seconds is null) or
    (submitted_at is not null and recording_id is not null and duration_seconds between 20 and 60))
);
create unique index duel_flow_recording_once_idx on private.duel_flow_players(user_id,recording_id) where recording_id is not null;
create index duel_flow_players_user_idx on private.duel_flow_players(user_id);
create index duel_flow_players_dog_idx on private.duel_flow_players(dog_id);
alter table private.duel_flow_matches enable row level security;
alter table private.duel_flow_rounds enable row level security;
alter table private.duel_flow_players enable row level security;
revoke all on private.duel_flow_matches, private.duel_flow_rounds, private.duel_flow_players from public,anon,authenticated;

-- Internal helper, never callable by app roles. The caller holds the room lock.
create function private.duel_flow_new_round(target_match_id uuid, next_number integer, retry_of uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  m private.duel_flow_matches;
  previous private.duel_flow_rounds;
  new_id uuid;
  next_config jsonb;
  sequence_value jsonb := '[]'::jsonb;
  choices text[] := array['sit','down','stand'];
  last_pose text;
begin
  select * into strict m from private.duel_flow_matches where id = target_match_id;
  if next_number < 1 or next_number > m.round_count then raise exception 'DUEL_FLOW_INVALID_REQUEST'; end if;
  if m.current_round_id is not null then
    select * into strict previous from private.duel_flow_rounds where id = m.current_round_id;
  end if;
  if retry_of is not null then
    if retry_of is distinct from m.current_round_id or previous.phase <> 'interrupted' or next_number <> previous.round_number then
      raise exception 'DUEL_FLOW_STALE_ROUND';
    end if;
    next_config := previous.config;
  else
    if m.game_id = 'one-more' then
      sequence_value := coalesce(previous.config->'sequence','[]'::jsonb);
      last_pose := sequence_value->>-1;
      if last_pose is not null then choices := array_remove(choices,last_pose); end if;
      sequence_value := sequence_value || jsonb_build_array(choices[1 + get_byte(decode(replace(gen_random_uuid()::text,'-',''),'hex'),0) % cardinality(choices)]);
    end if;
    next_config := jsonb_build_object('sequence',sequence_value,'stance',m.base_config->>'stance',
      'targetSeconds',case when m.game_id='just-right' then (array[3,5,7])[least(next_number,3)] else 0 end,
      'objects',m.base_config->'objects');
  end if;
  insert into private.duel_flow_rounds(match_id,round_number,attempt_number,config)
    values (m.id,next_number,case when retry_of is null then 1 else previous.attempt_number+1 end,next_config)
    returning id into new_id;
  insert into private.duel_flow_players(round_id,user_id,dog_id,slot,name)
    select new_id,p.user_id,p.dog_id,p.slot,p.name from public.duel_room_players p where p.room_id=m.room_id;
  update private.duel_flow_matches set current_round_id=new_id where id=m.id;
  return new_id;
end;
$$;
revoke all on function private.duel_flow_new_round(uuid,integer,uuid) from public,anon,authenticated;

create function private.duel_flow_room_transition()
returns trigger language plpgsql security definer set search_path = '' as $$
declare new_match uuid;
begin
  if new.phase='playing' and old.phase <> 'playing' and new.selected_game in ('rock-paper-woof','one-more','just-right','pawrange') then
    if auth.uid() is not null and auth.uid() <> new.host_user_id then raise exception 'DUEL_HOST_REQUIRED'; end if;
    if (select count(*) from public.duel_room_players where room_id=new.id) <> 2 then raise exception 'DUEL_FRIEND_REQUIRED'; end if;
    update private.duel_flow_matches set is_current=false where room_id=new.id and is_current;
    insert into private.duel_flow_matches(room_id,game_id,round_count)
      values(new.id,new.selected_game,case when new.selected_game='one-more' then 5 else 3 end) returning id into new_match;
    perform private.duel_flow_new_round(new_match,1);
  elsif old.phase='playing' and (new.phase <> 'playing' or new.selected_game is distinct from old.selected_game) then
    update private.duel_flow_rounds r set phase='interrupted'
      from private.duel_flow_matches m where m.room_id=new.id and m.is_current and r.id=m.current_round_id
      and r.phase not in ('complete','interrupted');
    if found then update private.duel_flow_matches set revision=revision+1 where room_id=new.id and is_current; end if;
  end if;
  return new;
end;
$$;
revoke all on function private.duel_flow_room_transition() from public,anon,authenticated;
create trigger duel_flow_room_transition after update of phase,selected_game on public.duel_rooms
  for each row execute function private.duel_flow_room_transition();

create function private.duel_flow_membership_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
declare affected_room uuid;
begin
  affected_room := case when tg_op='DELETE' then old.room_id else new.room_id end;
  update private.duel_flow_rounds r set phase='interrupted'
    from private.duel_flow_matches m where m.room_id=affected_room and m.is_current and r.id=m.current_round_id
    and r.phase not in ('complete','interrupted');
  if found then
    update private.duel_flow_matches set revision=revision+1 where room_id=affected_room and is_current;
    update public.duel_rooms set revision=revision+1,updated_at=clock_timestamp() where id=affected_room;
  end if;
  return null;
end;
$$;
revoke all on function private.duel_flow_membership_changed() from public,anon,authenticated;
create trigger duel_flow_membership_changed after insert or delete or update of user_id,dog_id,slot on public.duel_room_players
  for each row execute function private.duel_flow_membership_changed();

create function private.duel_flow_snapshot(target_room_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  m private.duel_flow_matches;
  r private.duel_flow_rounds;
  room_host uuid;
  participants jsonb;
begin
  if actor is null then raise exception 'DUEL_AUTH_REQUIRED'; end if;
  if not private.duel_is_member(target_room_id) then raise exception 'DUEL_ROOM_NOT_FOUND'; end if;
  select * into m from private.duel_flow_matches where room_id=target_room_id and is_current;
  if not found then raise exception 'DUEL_FLOW_NOT_FOUND'; end if;
  select * into strict r from private.duel_flow_rounds where id=m.current_round_id;
  if not exists(select 1 from private.duel_flow_players where round_id=r.id and user_id=actor) then raise exception 'DUEL_FLOW_NOT_FOUND'; end if;
  select host_user_id into room_host from public.duel_rooms where id=target_room_id;
  select jsonb_agg(jsonb_build_object('userId',p.user_id,'dogId',p.dog_id,'name',p.name,
    'choice',case when p.user_id=actor or r.phase in ('round_complete','complete') then p.choice else null end,
    'choiceLocked',p.choice is not null,'cameraReady',p.camera_ready,'capturing',p.capturing,
    'submitted',p.submitted_at is not null,'continued',p.continued) order by p.slot)
    into participants from private.duel_flow_players p where p.round_id=r.id;
  return jsonb_build_object('roomId',target_room_id,'matchId',m.id,'roundId',r.id,'gameId',m.game_id,'phase',r.phase,
    'revision',m.revision,'roundNumber',r.round_number,'roundCount',m.round_count,'durationSeconds',r.duration_seconds,
    'startsAt',r.starts_at,'endsAt',r.ends_at,'serverTime',clock_timestamp(),'hostUserId',room_host,'meUserId',actor,
    'config',r.config,'players',participants,'verification','disabled','score',null,'winnerUserId',null);
end;
$$;
revoke all on function private.duel_flow_snapshot(uuid) from public,anon,authenticated;

create function private.duel_flow_action(target_room_id uuid, action_name text, expected_round_id uuid default null, action_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  room_row public.duel_rooms;
  m private.duel_flow_matches;
  r private.duel_flow_rounds;
  me private.duel_flow_players;
  at_time timestamptz;
  changed boolean := false;
  interrupted_now boolean := false;
  ready_value boolean;
  pose_value text;
  objects_value jsonb;
  record_id uuid;
  duration_value numeric;
  count_value integer;
begin
  if actor is null then raise exception 'DUEL_AUTH_REQUIRED'; end if;
  if action_name is null or action_name not in ('get','choice','configure','ready','capturing','submit','continue','interrupt','retry')
    or action_payload is null or jsonb_typeof(action_payload) <> 'object' then raise exception 'DUEL_FLOW_INVALID_REQUEST'; end if;
  if not private.duel_is_member(target_room_id) then raise exception 'DUEL_ROOM_NOT_FOUND'; end if;
  -- Same room-first lock order as the room RPCs and their triggers.
  select * into room_row from public.duel_rooms where id=target_room_id for update;
  if not found or not private.duel_is_member(target_room_id) then raise exception 'DUEL_ROOM_NOT_FOUND'; end if;
  select * into m from private.duel_flow_matches where room_id=target_room_id and is_current for update;
  if not found then raise exception 'DUEL_FLOW_NOT_FOUND'; end if;
  select * into strict r from private.duel_flow_rounds where id=m.current_round_id for update;
  select * into me from private.duel_flow_players where round_id=r.id and user_id=actor;
  if not found then raise exception 'DUEL_FLOW_NOT_FOUND'; end if;
  if (action_name <> 'get' and expected_round_id is null) or
    (expected_round_id is not null and expected_round_id <> r.id) then raise exception 'DUEL_FLOW_STALE_ROUND'; end if;
  at_time := clock_timestamp();
  select count(*) into count_value from private.duel_flow_players fp
    join public.duel_room_players rp on rp.room_id=target_room_id and rp.user_id=fp.user_id and rp.dog_id=fp.dog_id and rp.slot=fp.slot
    join public.dogs d on d.id=fp.dog_id and d.owner_id=fp.user_id
    where fp.round_id=r.id;
  if room_row.phase <> 'playing' or room_row.selected_game <> m.game_id or room_row.expires_at <= at_time or count_value <> 2 then
    if r.phase not in ('complete','interrupted') then
      update private.duel_flow_rounds set phase='interrupted' where id=r.id;
      update private.duel_flow_matches set revision=revision+1 where id=m.id;
      update public.duel_rooms set revision=revision+1,updated_at=at_time where id=target_room_id;
    end if;
    if action_name not in ('get','interrupt') then raise exception 'DUEL_FLOW_INACTIVE'; end if;
    return private.duel_flow_snapshot(target_room_id);
  end if;
  -- Reads reconcile deadlines without starting a new match. Client receipt time
  -- is never used as the shared start or finish time.
  if r.phase='countdown' and at_time >= r.starts_at then
    if (select count(*)=2 and bool_and(capturing) from private.duel_flow_players where round_id=r.id) then
      r.phase := 'recording';
    else
      r.phase := 'interrupted'; interrupted_now := true;
      update private.duel_flow_players set continued=false where round_id=r.id;
    end if;
    update private.duel_flow_rounds set phase=r.phase where id=r.id;
    changed := true;
  end if;
  if r.phase='recording' and at_time >= r.ends_at then
    r.phase := 'review'; update private.duel_flow_rounds set phase=r.phase where id=r.id; changed := true;
  end if;

  if action_name='get' or interrupted_now then
    null;
  elsif action_name='choice' then
    if m.game_id <> 'rock-paper-woof' then raise exception 'DUEL_FLOW_INVALID_REQUEST'; end if;
    pose_value := action_payload->>'choice';
    if pose_value is null or pose_value not in ('sit','down','stand') or action_payload - 'choice' <> '{}'::jsonb then raise exception 'DUEL_FLOW_INVALID_REQUEST'; end if;
    if me.choice is not null then
      if me.choice <> pose_value then raise exception 'DUEL_FLOW_CHOICE_LOCKED'; end if;
    else
      if r.phase <> 'preparing' then raise exception 'DUEL_FLOW_INVALID_PHASE'; end if;
      update private.duel_flow_players set choice=pose_value where round_id=r.id and user_id=actor; changed := true;
    end if;
  elsif action_name='configure' then
    if room_row.host_user_id <> actor then raise exception 'DUEL_HOST_REQUIRED'; end if;
    if r.phase <> 'preparing' or exists(select 1 from private.duel_flow_players where round_id=r.id and camera_ready) then raise exception 'DUEL_FLOW_CONFIG_LOCKED'; end if;
    if m.game_id='just-right' then
      pose_value := action_payload->>'stance';
      if pose_value is null or pose_value not in ('sit','down') or action_payload - 'stance' <> '{}'::jsonb then raise exception 'DUEL_FLOW_INVALID_REQUEST'; end if;
      r.config := jsonb_set(r.config,'{stance}',to_jsonb(pose_value));
      update private.duel_flow_matches set base_config=jsonb_set(base_config,'{stance}',to_jsonb(pose_value)) where id=m.id;
    elsif m.game_id='pawrange' then
      objects_value := action_payload->'objects';
      if objects_value is null or jsonb_typeof(objects_value) <> 'array' or action_payload - 'objects' <> '{}'::jsonb then raise exception 'DUEL_FLOW_INVALID_REQUEST'; end if;
      if jsonb_array_length(objects_value) <> 3 then raise exception 'DUEL_FLOW_INVALID_REQUEST'; end if;
      if exists(select 1 from jsonb_array_elements(objects_value) v where jsonb_typeof(v) <> 'string' or char_length(btrim(v#>>'{}')) not between 1 and 60) then raise exception 'DUEL_FLOW_INVALID_REQUEST'; end if;
      select jsonb_agg(btrim(v#>>'{}') order by ord) into objects_value from jsonb_array_elements(objects_value) with ordinality a(v,ord);
      r.config := jsonb_set(r.config,'{objects}',objects_value);
      update private.duel_flow_matches set base_config=jsonb_set(base_config,'{objects}',objects_value) where id=m.id;
    else raise exception 'DUEL_FLOW_INVALID_REQUEST'; end if;
    update private.duel_flow_rounds set config=r.config where id=r.id; changed := true;
  elsif action_name='ready' then
    if jsonb_typeof(action_payload->'ready') is distinct from 'boolean' or action_payload - 'ready' <> '{}'::jsonb then raise exception 'DUEL_FLOW_INVALID_REQUEST'; end if;
    ready_value := (action_payload->>'ready')::boolean;
    if r.phase <> 'preparing' then
      if not (ready_value and me.camera_ready and r.phase in ('countdown','recording')) then raise exception 'DUEL_FLOW_INVALID_PHASE'; end if;
    else
      if ready_value and m.game_id='rock-paper-woof' and me.choice is null then raise exception 'DUEL_FLOW_CHOICE_REQUIRED'; end if;
      if ready_value and m.game_id='pawrange' and jsonb_array_length(r.config->'objects') <> 3 then raise exception 'DUEL_FLOW_CONFIG_REQUIRED'; end if;
      if me.camera_ready is distinct from ready_value then
        update private.duel_flow_players set camera_ready=ready_value where round_id=r.id and user_id=actor; changed := true;
      end if;
      if (select count(*)=2 and bool_and(camera_ready) from private.duel_flow_players where round_id=r.id) then
        update private.duel_flow_rounds set phase='countdown',starts_at=at_time+interval '8 seconds',ends_at=at_time+interval '28 seconds' where id=r.id;
        changed := true;
      end if;
    end if;
  elsif action_name='capturing' then
    if action_payload <> '{}'::jsonb then raise exception 'DUEL_FLOW_INVALID_REQUEST'; end if;
    if not me.capturing then
      if r.phase <> 'countdown' or at_time >= r.starts_at or not me.camera_ready then raise exception 'DUEL_FLOW_INVALID_PHASE'; end if;
      update private.duel_flow_players set capturing=true where round_id=r.id and user_id=actor; changed := true;
    end if;
  elsif action_name='submit' then
    if action_payload - array['recordingId','durationSeconds'] <> '{}'::jsonb or jsonb_typeof(action_payload->'recordingId') is distinct from 'string'
      or jsonb_typeof(action_payload->'durationSeconds') is distinct from 'number' then raise exception 'DUEL_FLOW_INVALID_REQUEST'; end if;
    begin record_id := (action_payload->>'recordingId')::uuid; duration_value := (action_payload->>'durationSeconds')::numeric;
    exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'DUEL_FLOW_INVALID_REQUEST'; end;
    if duration_value not between 20 and 60 then raise exception 'DUEL_FLOW_INCOMPLETE_RECORDING'; end if;
    if me.submitted_at is not null then
      if me.recording_id <> record_id or me.duration_seconds <> duration_value then raise exception 'DUEL_FLOW_ALREADY_SUBMITTED'; end if;
    else
      if r.phase <> 'review' or r.ends_at is null or at_time < r.ends_at or not me.capturing then raise exception 'DUEL_FLOW_INVALID_PHASE'; end if;
      begin
        update private.duel_flow_players set submitted_at=at_time,recording_id=record_id,duration_seconds=duration_value where round_id=r.id and user_id=actor;
      exception when unique_violation then raise exception 'DUEL_FLOW_RECORDING_USED'; end;
      if (select count(*)=2 and bool_and(submitted_at is not null) from private.duel_flow_players where round_id=r.id) then
        update private.duel_flow_rounds set phase='round_complete' where id=r.id;
      end if;
      changed := true;
    end if;
  elsif action_name in ('continue','retry') then
    if action_payload <> '{}'::jsonb then raise exception 'DUEL_FLOW_INVALID_REQUEST'; end if;
    if action_name='continue' and r.phase='complete' then null;
    else
      if (action_name='continue' and r.phase <> 'round_complete') or (action_name='retry' and r.phase <> 'interrupted') then raise exception 'DUEL_FLOW_INVALID_PHASE'; end if;
      if not me.continued then update private.duel_flow_players set continued=true where round_id=r.id and user_id=actor; changed := true; end if;
      if (select count(*)=2 and bool_and(continued) from private.duel_flow_players where round_id=r.id) then
        if action_name='retry' then perform private.duel_flow_new_round(m.id,r.round_number,r.id);
        elsif r.round_number=m.round_count then update private.duel_flow_rounds set phase='complete' where id=r.id;
        else perform private.duel_flow_new_round(m.id,r.round_number+1); end if;
        changed := true;
      end if;
    end if;
  elsif action_name='interrupt' then
    if action_payload <> '{}'::jsonb then raise exception 'DUEL_FLOW_INVALID_REQUEST'; end if;
    if r.phase not in ('interrupted','complete','round_complete') then
      update private.duel_flow_rounds set phase='interrupted' where id=r.id;
      update private.duel_flow_players set continued=false where round_id=r.id; changed := true;
    end if;
  end if;
  if changed then
    update private.duel_flow_matches set revision=revision+1 where id=m.id;
    update public.duel_rooms set revision=revision+1,updated_at=at_time where id=target_room_id;
  end if;
  return private.duel_flow_snapshot(target_room_id);
end;
$$;
revoke all on function private.duel_flow_action(uuid,text,uuid,jsonb) from public,anon;
grant execute on function private.duel_flow_action(uuid,text,uuid,jsonb) to authenticated;

create function public.duel_flow_action(target_room_id uuid, action_name text, expected_round_id uuid default null, action_payload jsonb default '{}'::jsonb)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.duel_flow_action(target_room_id,action_name,expected_round_id,action_payload); $$;
revoke all on function public.duel_flow_action(uuid,text,uuid,jsonb) from public,anon;
grant execute on function public.duel_flow_action(uuid,text,uuid,jsonb) to authenticated;

-- Retain the old game for already-open clients. New app selectors offer only
-- the four practice flows; legacy starts deliberately create no flow match.
create function private.duel_flow_select_game(target_room_id uuid, game_slug text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  room_row public.duel_rooms;
  all_ready boolean;
  at_time timestamptz;
begin
  if game_slug='paws-says' then return private.duel_room_action('select',target_room_id,game_slug=>game_slug); end if;
  if actor is null then raise exception 'DUEL_AUTH_REQUIRED'; end if;
  -- This also acquires the existing per-user lock, normalizes expiry and stale
  -- Ready, and checks membership before acquiring the same room lock below.
  perform private.duel_room_action('get',target_room_id);
  select * into room_row from public.duel_rooms where id=target_room_id for update;
  if not found or not private.duel_is_member(target_room_id) then raise exception 'DUEL_ROOM_NOT_FOUND'; end if;
  if room_row.phase='closed' then return private.duel_snapshot(target_room_id); end if;
  if room_row.host_user_id <> actor then raise exception 'DUEL_HOST_REQUIRED'; end if;
  if room_row.phase='playing' then raise exception 'DUEL_GAME_IN_PROGRESS'; end if;
  if game_slug is null or game_slug not in ('rock-paper-woof','one-more','just-right','pawrange') then raise exception 'DUEL_GAME_INVALID'; end if;
  at_time := clock_timestamp();
  update public.duel_room_players set last_seen_at=at_time where room_id=target_room_id and user_id=actor;
  select count(*)=2 and bool_and(ready and last_seen_at >= at_time-interval '90 seconds') into all_ready
    from public.duel_room_players where room_id=target_room_id;
  if not all_ready or room_row.phase <> 'selecting' then raise exception 'DUEL_NOT_READY'; end if;
  update public.duel_rooms set selected_game=game_slug,revision=revision+1,updated_at=at_time where id=target_room_id;
  return private.duel_snapshot(target_room_id);
end;
$$;
revoke all on function private.duel_flow_select_game(uuid,text) from public,anon;
grant execute on function private.duel_flow_select_game(uuid,text) to authenticated;
create or replace function public.select_duel_game(target_room_id uuid, game_slug text)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.duel_flow_select_game(target_room_id,game_slug); $$;
revoke all on function public.select_duel_game(uuid,text) from public,anon;
grant execute on function public.select_duel_game(uuid,text) to authenticated;
