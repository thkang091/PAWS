-- Gold is earned one way: silver from training and care, spent as a game's entry fee, at 10 silver to 1 gold.
--
--   Train       30 silver for the first training finished each day; more training that day pays nothing more
--   Care        5 silver for each routine, 20 a day; "Practice a training" is paid by Train instead
--   one person  50 silver a day over all their dogs, so at most 5 gold a day. 100 gold is one dollar of gift card
--   Solo        50 silver to enter for gold, 5 gold if the clip passes; playing for nothing stays free
--   challenge   never more than a tenth of its entry fee
--
-- This replaces the daily gold limits of 20270401120000. Weekly arena prizes are separate and unchanged.

-- ---------- Train ----------

-- Pays the day's training once per person. The day is the owner's own calendar day, checked to be near the server's.
create or replace function training_private.award_train_silver(
  p_dog_id uuid, p_local_date date, p_source_type text, p_source_id uuid
)
returns integer
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  c_day constant integer := 30;
  v_owner uuid;
  v_key text;
begin
  if p_local_date is null or abs(p_local_date - (now() at time zone 'UTC')::date) > 1 then
    raise exception 'Invalid local date';
  end if;
  select owner_id into v_owner from dogs where id = p_dog_id;
  if v_owner is null then raise exception 'Dog not found'; end if;
  -- Two dogs finishing at once are one day's training.
  perform pg_advisory_xact_lock(hashtextextended('train_silver:' || v_owner::text, 0));
  v_key := 'train-day-' || v_owner::text || '-' || p_local_date::text;
  if exists (select 1 from wallet_transactions where idempotency_key = v_key) then return 0; end if;
  perform apply_wallet_transaction(p_dog_id, 'silver_coin', c_day, 'training_day_completed', v_key, p_source_type, p_source_id);
  return c_day;
end;
$$;
revoke all on function training_private.award_train_silver(uuid, date, text, uuid) from public, anon, authenticated;

-- The round logic is untouched. When this very call finishes the round, the day's silver is paid with it.
create or replace function public.training_round_action(
  p_dog_id uuid, p_skill_id uuid, p_action text, p_local_date date, p_payload jsonb default '{}'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_result jsonb := training_private.training_round_action(p_dog_id, p_skill_id, p_action, p_local_date, p_payload);
  v_round uuid := (v_result -> 'round' ->> 'id')::uuid;
  v_silver integer := 0;
begin
  if p_action = 'continue' and v_result -> 'round' ->> 'status' = 'completed' then
    -- now() is this transaction's time, so a round finished earlier never matches and cannot be replayed for another day.
    if (v_result -> 'round' ->> 'completed_at')::timestamptz = now() then
      v_silver := training_private.award_train_silver(p_dog_id, p_local_date, 'training_round', v_round);
    else
      -- The first answer was lost on the way: say again what that round paid.
      select coalesce(sum(amount), 0) into v_silver from public.wallet_transactions
        where dog_id = p_dog_id and source_entity_type = 'training_round' and source_entity_id = v_round;
    end if;
  end if;
  return v_result || jsonb_build_object('silverEarned', v_silver);
end;
$$;
revoke all on function public.training_round_action(uuid, uuid, text, date, jsonb) from public, anon;
grant execute on function public.training_round_action(uuid, uuid, text, date, jsonb) to authenticated;

-- A finished lesson has no more rounds. Watching one of its practices again is that day's training.
create or replace function public.complete_training_review(p_dog_id uuid, p_skill_id uuid, p_local_date date)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if auth.uid() is null or not owns_dog(p_dog_id) then raise exception 'Dog not found'; end if;
  if not exists (
    select 1 from dog_training_skill_progress
    where dog_id = p_dog_id and skill_id = p_skill_id
      and (level5_completed_at is not null or checkpoint_status = 'passed')
  ) or exists (
    select 1 from training_level_difficulties d join training_levels l on l.id = d.level_id
    where d.dog_id = p_dog_id and l.skill_id = p_skill_id and d.resolved_at is null
  ) then
    raise exception 'Lesson not completed';
  end if;
  return jsonb_build_object('silverEarned', training_private.award_train_silver(p_dog_id, p_local_date, 'training_review', p_skill_id));
end;
$$;
revoke all on function public.complete_training_review(uuid, uuid, date) from public, anon;
grant execute on function public.complete_training_review(uuid, uuid, date) to authenticated;

-- ---------- Care ----------

create index dog_care_routine_completions_owner_date_idx on public.dog_care_routine_completions (owner_id, completion_date);

create or replace function public.complete_dog_care_routine(
  target_routine_id uuid,
  completion_date_value date,
  request_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  c_each constant integer := 5;
  c_max_day constant integer := 20;
  v_routine dog_care_routines;
  v_owner_id uuid;
  v_existing dog_care_routine_completions;
  v_completion dog_care_routine_completions;
  v_paid integer;
  v_silver integer;
begin
  select * into v_routine from dog_care_routines where id = target_routine_id;
  if v_routine.id is null or not owns_dog(v_routine.dog_id) then
    raise exception 'Routine not found';
  end if;
  -- One day either side of UTC covers every time zone's today.
  if completion_date_value is null or abs(completion_date_value - (now() at time zone 'UTC')::date) > 1 then
    raise exception 'invalid_completion_date';
  end if;

  select owner_id into v_owner_id from dogs where id = v_routine.dog_id;
  -- The limit is per person, so routines ticked at once wait here whichever dog they are for.
  perform pg_advisory_xact_lock(hashtextextended('care_silver:' || v_owner_id::text, 0));

  select * into v_existing from dog_care_routine_completions
    where (routine_id = target_routine_id and completion_date = completion_date_value)
       or (idempotency_key = request_key and dog_id = v_routine.dog_id)
    limit 1;
  if v_existing.id is not null then
    return jsonb_build_object('completion', to_jsonb(v_existing), 'silver_earned', 0, 'already_completed', true);
  end if;

  select coalesce(sum(silver_awarded), 0) into v_paid from dog_care_routine_completions
    where owner_id = v_owner_id and completion_date = completion_date_value;
  v_silver := case when v_routine.routine_key = 'training_practice' then 0
                   else greatest(0, least(c_each, c_max_day - v_paid)) end;

  insert into dog_care_routine_completions (routine_id, dog_id, owner_id, completion_date, silver_awarded, idempotency_key)
  values (target_routine_id, v_routine.dog_id, v_owner_id, completion_date_value, v_silver, request_key)
  returning * into v_completion;

  if v_silver > 0 then
    perform apply_wallet_transaction(
      v_routine.dog_id, 'silver_coin', v_silver,
      'care_routine_completed', request_key || '-wallet',
      'dog_care_routine_completions', v_completion.id
    );
  end if;

  return jsonb_build_object('completion', to_jsonb(v_completion), 'silver_earned', v_silver, 'already_completed', false);
end;
$$;

revoke all on function public.complete_dog_care_routine(uuid, date, text) from public, anon;
grant execute on function public.complete_dog_care_routine(uuid, date, text) to authenticated;

-- ---------- Challenges ----------

update public.challenge_games
  set gold_coin_pass_reward = silver_coin_entry_cost / 10
  where gold_coin_pass_reward * 10 > silver_coin_entry_cost;
alter table public.challenge_games
  add constraint challenge_games_ten_silver_a_gold check (gold_coin_pass_reward * 10 <= silver_coin_entry_cost);

-- As in 20270401120000_daily_gold, without the daily limit: the entry fee is the limit now.
create or replace function public.approve_challenge_submission(
  target_submission_id uuid,
  verdict_value text,
  reviewer_note_value text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_submission dog_training_video_submissions;
  v_attempt challenge_game_attempts;
  v_gold integer := 0;
begin
  if verdict_value is null or verdict_value not in ('PASS', 'FAIL', 'NEEDS_REVIEW') then
    raise exception 'invalid_verdict';
  end if;

  select * into v_submission from dog_training_video_submissions where id = target_submission_id for update;
  if v_submission.id is null then raise exception 'Submission not found'; end if;

  update dog_training_video_submissions
    set status = (case verdict_value when 'PASS' then 'passed' when 'FAIL' then 'failed' else 'under_review' end)::submission_status,
        verdict = verdict_value,
        reviewer_note = reviewer_note_value
    where id = target_submission_id;

  if v_submission.challenge_attempt_id is not null then
    select * into v_attempt from challenge_game_attempts where id = v_submission.challenge_attempt_id for update;
    if v_attempt.rewarded_at is not null or v_attempt.refunded_at is not null then
      return jsonb_build_object('submissionId', target_submission_id, 'verdict', verdict_value, 'gold', 0);
    end if;

    update challenge_game_attempts
      set status = (case verdict_value when 'PASS' then 'passed' when 'FAIL' then 'failed' else 'needs_review' end)::challenge_attempt_status,
          rewarded_at = case when verdict_value = 'PASS' then timezone('utc', now()) end
      where id = v_attempt.id;

    if verdict_value = 'PASS' and v_attempt.gold_coin_pass_reward > 0 then
      v_gold := v_attempt.gold_coin_pass_reward;
      perform apply_wallet_transaction(
        v_attempt.dog_id, 'gold_coin', v_gold,
        'challenge_game_passed', 'challenge-pass-' || v_attempt.id::text,
        'challenge_game_attempts', v_attempt.id
      );
      insert into dog_training_reward_log (dog_id, owner_id, activity_id, source, gold_awarded)
      values (v_attempt.dog_id, v_attempt.owner_id, v_attempt.challenge_game_id::text, 'activity_pass', v_gold);
    end if;
  end if;

  return jsonb_build_object('submissionId', target_submission_id, 'verdict', verdict_value, 'gold', v_gold);
end;
$$;

revoke all on function public.approve_challenge_submission(uuid, text, text) from public, anon, authenticated;
grant execute on function public.approve_challenge_submission(uuid, text, text) to service_role;

-- ---------- Solo ----------

drop function public.award_solo_gold(uuid, uuid, text, text);
drop function public.daily_gold_room(uuid, integer);

alter table public.solo_gold_awards add column silver integer not null default 0 check (silver >= 0);

-- Settles a round entered for gold, after the clip is judged: the fee and the gold move together or not at all. A clip
-- that could not be judged never gets here, so there is nothing to refund. One clip settles once, for anyone.
create or replace function public.settle_solo_entry(
  p_owner_id uuid, p_dog_id uuid, p_game text, p_video_sha256 text, p_passed boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  c_fee constant integer := 50;
  c_gold constant integer := 5;
  v_existing solo_gold_awards;
  v_gold integer := case when p_passed then c_gold else 0 end;
begin
  perform 1 from dogs where id = p_dog_id and owner_id = p_owner_id for update;
  if not found then raise exception 'Dog not found'; end if;

  select * into v_existing from solo_gold_awards where video_sha256 = p_video_sha256;
  if v_existing.video_sha256 is not null then
    if v_existing.owner_id = p_owner_id and v_existing.dog_id = p_dog_id then
      return jsonb_build_object('silver', v_existing.silver, 'gold', v_existing.gold);
    end if;
    return jsonb_build_object('silver', 0, 'gold', 0);
  end if;

  -- The silver was spent elsewhere while the clip was being judged: the round counts as a free one.
  if coalesce((select silver_balance from dog_wallets where dog_id = p_dog_id for update), 0) < c_fee then
    return jsonb_build_object('silver', 0, 'gold', 0);
  end if;

  insert into solo_gold_awards (video_sha256, owner_id, dog_id, game, silver, gold)
    values (p_video_sha256, p_owner_id, p_dog_id, p_game, c_fee, v_gold)
    on conflict (video_sha256) do nothing;
  if not found then return jsonb_build_object('silver', 0, 'gold', 0); end if;

  perform apply_wallet_transaction(p_dog_id, 'silver_coin', -c_fee, 'solo_entry_fee', 'solo-entry-' || p_video_sha256, 'solo_round', null);
  if v_gold > 0 then
    perform apply_wallet_transaction(p_dog_id, 'gold_coin', v_gold, 'solo_round_verified', 'solo-gold-' || p_video_sha256, 'solo_round', null);
  end if;
  return jsonb_build_object('silver', c_fee, 'gold', v_gold);
end;
$$;

revoke all on function public.settle_solo_entry(uuid, uuid, text, text, boolean) from public, anon, authenticated;
grant execute on function public.settle_solo_entry(uuid, uuid, text, text, boolean) to service_role;
