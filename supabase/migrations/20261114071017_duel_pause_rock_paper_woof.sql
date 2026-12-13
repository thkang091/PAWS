-- Development pause for Rock, Paper, Woof. Preserve definitions and history.
-- No rows are deleted or rewritten; read, interrupt, reset and leave stay available.
-- Existing checked functions are replaced only to add their pause guards.

create or replace function private.duel_flow_select_game(target_room_id uuid, game_slug text)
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
  if game_slug='rock-paper-woof' then raise exception 'DUEL_GAME_PAUSED'; end if;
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

create or replace function private.duel_flow_action(target_room_id uuid, action_name text, expected_round_id uuid default null, action_payload jsonb default '{}'::jsonb)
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
  -- Paused games retain readable history and explicit interruption/cleanup.
  if m.game_id='rock-paper-woof' and action_name not in ('get','interrupt') then raise exception 'DUEL_GAME_PAUSED'; end if;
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

-- A room can already have this game selected when the pause is applied.
-- Enforce the pause at the transition too, including older clients/RPC paths.
create function private.duel_block_paused_game_start()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.selected_game='rock-paper-woof' and new.phase='playing' then
    if tg_op='INSERT' then raise exception 'DUEL_GAME_PAUSED'; end if;
    if old.phase is distinct from 'playing' then raise exception 'DUEL_GAME_PAUSED'; end if;
  end if;
  return new;
end;
$$;
revoke all on function private.duel_block_paused_game_start() from public,anon,authenticated;
create trigger duel_block_paused_game_start before insert or update of phase on public.duel_rooms
  for each row execute function private.duel_block_paused_game_start();
