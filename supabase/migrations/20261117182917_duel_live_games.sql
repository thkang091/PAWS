-- Gemini Live Duel: service-owned deterministic reducer state, no client verdict writes.
create table private.duel_live_matches (
  id uuid primary key,
  room_id uuid not null references public.duel_rooms(id) on delete cascade,
  launch_id uuid not null unique references private.duel_flow_matches(id) on delete cascade,
  revision bigint not null check (revision > 0),
  state jsonb not null check (jsonb_typeof(state) = 'object'),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
create index duel_live_matches_room_idx on private.duel_live_matches(room_id);
create table private.duel_live_commits (
  match_id uuid not null references private.duel_live_matches(id) on delete cascade,
  request_key text not null check (char_length(request_key) between 1 and 160),
  payload_hash text not null,
  primary key(match_id,request_key)
);
alter table private.duel_live_matches enable row level security;
alter table private.duel_live_commits enable row level security;
revoke all on private.duel_live_matches,private.duel_live_commits from public,anon,authenticated;
grant usage on schema private to service_role;
grant select,insert,update on private.duel_live_matches,private.duel_live_commits to service_role;
grant select on private.duel_flow_matches,public.duel_room_players,public.dogs to service_role;
grant select,update on public.duel_rooms to service_role;

-- Invoker functions: service role only, never use caller-editable metadata for authorization.
create function public.duel_live_context(target_room_id uuid,actor_id uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare room_row public.duel_rooms; launch private.duel_flow_matches; participants jsonb; stored jsonb;
begin
  if actor_id is null or not exists(select 1 from public.duel_room_players where room_id=target_room_id and user_id=actor_id) then
    raise exception 'DUEL_LIVE_NOT_MEMBER';
  end if;
  select * into room_row from public.duel_rooms where id=target_room_id;
  select * into launch from private.duel_flow_matches where room_id=target_room_id and is_current;
  if room_row.phase<>'playing' or room_row.expires_at<=clock_timestamp() or launch.id is null or
    launch.game_id not in ('one-more','just-right','pawrange') or room_row.selected_game is distinct from launch.game_id then
    raise exception 'DUEL_LIVE_INACTIVE';
  end if;
  select jsonb_agg(jsonb_build_object('userId',p.user_id,'dogId',p.dog_id,'name',p.name,'slot',p.slot) order by p.slot)
    into participants from public.duel_room_players p join public.dogs d on d.id=p.dog_id and d.owner_id=p.user_id
    where p.room_id=target_room_id;
  if jsonb_array_length(coalesce(participants,'[]'::jsonb))<>2 or not exists(
    select 1 from public.duel_room_players where room_id=target_room_id and user_id=room_row.host_user_id and slot=1) then
    raise exception 'DUEL_LIVE_INVALID_PLAYERS';
  end if;
  select state into stored from private.duel_live_matches where launch_id=launch.id;
  return jsonb_build_object('seed',jsonb_build_object('roomId',target_room_id,'launchId',launch.id,
    'gameId',launch.game_id,'hostUserId',room_row.host_user_id,'players',participants),'state',stored);
end;
$$;
revoke all on function public.duel_live_context(uuid,uuid) from public,anon,authenticated;
grant execute on function public.duel_live_context(uuid,uuid) to service_role;

create function public.duel_live_commit(target_room_id uuid,actor_id uuid,target_launch_id uuid,
  expected_revision bigint,next_state jsonb,request_key text default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare room_row public.duel_rooms; launch private.duel_flow_matches; current_match private.duel_live_matches;
  context_value jsonb; prior_hash text; candidate_id uuid; participants jsonb;
begin
  -- Every mutation locks room before match, consistent with existing leave/reset RPCs.
  select * into room_row from public.duel_rooms where id=target_room_id for update;
  context_value:=public.duel_live_context(target_room_id,actor_id);
  if (context_value#>>'{seed,launchId}')::uuid<>target_launch_id then raise exception 'DUEL_LIVE_STALE_LAUNCH'; end if;
  select * into current_match from private.duel_live_matches where launch_id=target_launch_id for update;
  if next_state is null or jsonb_typeof(next_state)<>'object' or octet_length(next_state::text)>262144 or
    next_state->>'roomId' is distinct from target_room_id::text or
    next_state->>'launchId' is distinct from target_launch_id::text or
    next_state->>'gameId' is distinct from context_value#>>'{seed,gameId}' or
    next_state->>'hostUserId' is distinct from room_row.host_user_id::text or
    next_state->>'rulesVersion' is distinct from 'duel-live-v1' or coalesce(next_state->>'mode','') not in ('dev','ai') or
    (next_state->>'revision')::bigint is distinct from expected_revision+1 or
    jsonb_typeof(next_state->'players') is distinct from 'array' or jsonb_array_length(next_state->'players')<>2 then
    raise exception 'DUEL_LIVE_INVALID_STATE';
  end if;
  candidate_id:=(next_state->>'matchId')::uuid;
  if candidate_id is null or (next_state->>'turnId')::uuid is null then raise exception 'DUEL_LIVE_INVALID_STATE'; end if;
  if exists(select 1 from jsonb_array_elements(next_state->'players') p where not exists(
    select 1 from public.duel_room_players rp join public.dogs d on d.id=rp.dog_id and d.owner_id=rp.user_id
    where rp.room_id=target_room_id and rp.user_id::text=p->>'userId' and rp.dog_id::text=p->>'dogId' and rp.slot::text=p->>'slot')) or
    (select count(distinct p->>'userId') from jsonb_array_elements(next_state->'players') p)<>2 or
    not exists(select 1 from jsonb_array_elements(next_state->'players') p where p->>'userId'=next_state->>'activeUserId') then
    raise exception 'DUEL_LIVE_INVALID_PLAYERS';
  end if;
  if current_match.id is not null then
    -- Concurrent initial gets converge on the first persisted state/mode/targets.
    if expected_revision=0 then return current_match.state; end if;
    if request_key is not null then
      select payload_hash into prior_hash from private.duel_live_commits where match_id=current_match.id and duel_live_commits.request_key=duel_live_commit.request_key;
      if prior_hash is not null then
        if prior_hash<>md5(next_state::text) then raise exception 'DUEL_LIVE_IDEMPOTENCY_CONFLICT'; end if;
        return current_match.state;
      end if;
    end if;
    if current_match.revision<>expected_revision then raise exception 'DUEL_LIVE_STALE'; end if;
    if candidate_id<>current_match.id or next_state->>'mode' is distinct from current_match.state->>'mode' then raise exception 'DUEL_LIVE_MODE_LOCKED'; end if;
    update private.duel_live_matches set state=next_state,revision=expected_revision+1,updated_at=clock_timestamp() where id=current_match.id;
  else
    if expected_revision<>0 then raise exception 'DUEL_LIVE_STALE'; end if;
    insert into private.duel_live_matches(id,room_id,launch_id,revision,state) values(candidate_id,target_room_id,target_launch_id,1,next_state);
  end if;
  if request_key is not null then insert into private.duel_live_commits(match_id,request_key,payload_hash) values(candidate_id,request_key,md5(next_state::text)); end if;
  update public.duel_rooms set revision=revision+1,updated_at=clock_timestamp() where id=target_room_id;
  return next_state;
end;
$$;
revoke all on function public.duel_live_commit(uuid,uuid,uuid,bigint,jsonb,text) from public,anon,authenticated;
grant execute on function public.duel_live_commit(uuid,uuid,uuid,bigint,jsonb,text) to service_role;

-- Signed URLs are issued only by the authenticated gateway for paths present in the viewer's match.
-- No anon/authenticated storage policies: app clients cannot upload forged verification media.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('duel-live-evidence','duel-live-evidence',false,524288,array['image/jpeg'])
on conflict(id) do update set public=false,file_size_limit=524288,allowed_mime_types=array['image/jpeg'];
