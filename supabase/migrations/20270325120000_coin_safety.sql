-- Coins buy real gift cards, so every way to earn them is checked here on the server.
--
--   care       only today's routines pay, at most 10 silver each and 50 a day for one dog
--   challenge  a PASS pays the gold of the one attempt it was entered with, once; a check that could not run gives the
--              entry fee back; one unclear clip can be sent again without paying twice
--   wallet     a request key used for one thing cannot be replayed to get another thing free

-- ---------- Wallet ----------

create or replace function public.apply_wallet_transaction(
  p_dog_id uuid,
  p_currency public.currency_type,
  p_amount integer,
  p_reason text,
  p_idempotency_key text,
  p_source_entity_type text default null,
  p_source_entity_id uuid default null
)
returns public.wallet_transactions
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_owner_id uuid;
  v_existing public.wallet_transactions;
  v_new public.wallet_transactions;
  v_current_silver integer;
  v_current_gold integer;
begin
  select owner_id into v_owner_id from dogs where id = p_dog_id;
  if v_owner_id is null then
    raise exception 'Dog not found';
  end if;

  insert into dog_wallets (dog_id) values (p_dog_id)
    on conflict (dog_id) do nothing;

  -- The wallet row is the lock: requests for one dog run one at a time from here.
  select silver_balance, gold_balance into v_current_silver, v_current_gold
    from dog_wallets where dog_id = p_dog_id for update;

  select * into v_existing from wallet_transactions where idempotency_key = p_idempotency_key;
  if v_existing.id is not null then
    -- A true repeat returns the first result. The same key for another dog, reason or item is refused.
    if v_existing.dog_id <> p_dog_id or v_existing.currency <> p_currency or v_existing.reason <> p_reason
       or v_existing.source_entity_id is distinct from p_source_entity_id then
      raise exception 'idempotency_key_reused';
    end if;
    return v_existing;
  end if;

  if p_currency = 'silver_coin' and v_current_silver + p_amount < 0 then
    raise exception 'insufficient_silver_balance';
  end if;
  if p_currency = 'gold_coin' and v_current_gold + p_amount < 0 then
    raise exception 'insufficient_gold_balance';
  end if;

  insert into wallet_transactions (owner_id, dog_id, currency, amount, reason, source_entity_type, source_entity_id, idempotency_key)
  values (v_owner_id, p_dog_id, p_currency, p_amount, p_reason, p_source_entity_type, p_source_entity_id, p_idempotency_key)
  returning * into v_new;

  update dog_wallets set
    silver_balance = case when p_currency = 'silver_coin' then silver_balance + p_amount else silver_balance end,
    gold_balance = case when p_currency = 'gold_coin' then gold_balance + p_amount else gold_balance end,
    updated_at = timezone('utc', now())
  where dog_id = p_dog_id;

  return v_new;
end;
$$;

revoke all on function public.apply_wallet_transaction(uuid, public.currency_type, integer, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.apply_wallet_transaction(uuid, public.currency_type, integer, text, text, text, uuid) to service_role;

-- ---------- Care ----------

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
  c_max_each constant integer := 10;
  c_max_day constant integer := 50;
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

  -- Locking the dog keeps two routines ticked at once from both fitting under the day's limit.
  select owner_id into v_owner_id from dogs where id = v_routine.dog_id for update;

  select * into v_existing from dog_care_routine_completions
    where (routine_id = target_routine_id and completion_date = completion_date_value)
       or (idempotency_key = request_key and dog_id = v_routine.dog_id)
    limit 1;
  if v_existing.id is not null then
    return jsonb_build_object('completion', to_jsonb(v_existing), 'silver_earned', 0, 'already_completed', true);
  end if;

  select coalesce(sum(silver_awarded), 0) into v_paid from dog_care_routine_completions
    where dog_id = v_routine.dog_id and completion_date = completion_date_value;
  v_silver := greatest(0, least(v_routine.silver_reward, c_max_each, c_max_day - v_paid));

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

-- Players create a submission and attach its video. The attempt, the verdict and the status after that belong to the server.
drop policy dog_training_video_submissions_insert_own on public.dog_training_video_submissions;
create policy dog_training_video_submissions_insert_own on public.dog_training_video_submissions for insert
  with check (
    owns_dog(dog_id) and user_id = auth.uid() and status in ('pending', 'processing')
    and verdict is null and challenge_attempt_id is null
    and (storage_path is null or split_part(storage_path, '/', 1) = auth.uid()::text)
  );

drop policy dog_training_video_submissions_update_own on public.dog_training_video_submissions;
create policy dog_training_video_submissions_update_own on public.dog_training_video_submissions for update
  using (owns_dog(dog_id) and status in ('pending', 'processing') and verdict is null and challenge_attempt_id is null)
  with check (
    owns_dog(dog_id) and user_id = auth.uid() and status in ('pending', 'processing')
    and verdict is null and challenge_attempt_id is null
    and (storage_path is null or split_part(storage_path, '/', 1) = auth.uid()::text)
  );

-- One attempt is spent on one clip.
create unique index dog_training_video_submissions_attempt_key
  on public.dog_training_video_submissions (challenge_attempt_id) where challenge_attempt_id is not null;

create or replace function public.start_challenge_game_attempt(
  target_dog_id uuid,
  target_challenge_game_id uuid,
  request_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_game challenge_games;
  v_owner_id uuid;
  v_attempt challenge_game_attempts;
  v_unclear challenge_game_attempts;
  v_cost integer;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not owns_dog(target_dog_id) then raise exception 'Dog not found'; end if;

  select owner_id into v_owner_id from dogs where id = target_dog_id for update;

  select * into v_attempt from challenge_game_attempts where idempotency_key = request_key;
  if v_attempt.id is not null then
    if v_attempt.dog_id <> target_dog_id or v_attempt.challenge_game_id <> target_challenge_game_id then
      raise exception 'idempotency_key_reused';
    end if;
  else
    select * into v_game from challenge_games where id = target_challenge_game_id and is_active;
    if v_game.id is null then raise exception 'Challenge game not found or inactive'; end if;
    v_cost := v_game.silver_coin_entry_cost;

    -- The last clip was too unclear to judge: the next one is on the same entry fee.
    select * into v_unclear from challenge_game_attempts
      where dog_id = target_dog_id and challenge_game_id = target_challenge_game_id
      order by created_at desc, id desc limit 1;
    if v_unclear.status = 'needs_review' and v_unclear.free_resubmissions_remaining > 0 then
      v_cost := 0;
      update challenge_game_attempts set free_resubmissions_remaining = 0 where id = v_unclear.id;
    end if;

    insert into challenge_game_attempts (
      challenge_game_id, dog_id, owner_id, status, silver_coin_entry_cost, gold_coin_pass_reward, bonus_xp,
      free_resubmissions_remaining, idempotency_key, created_at
    ) values (
      target_challenge_game_id, target_dog_id, v_owner_id, 'started', v_cost, v_game.gold_coin_pass_reward, v_game.bonus_xp,
      case when v_unclear.status = 'needs_review' and v_cost = 0 then 0 else 1 end, request_key, timezone('utc', clock_timestamp())
    )
    returning * into v_attempt;

    if v_cost > 0 then
      perform apply_wallet_transaction(
        target_dog_id, 'silver_coin', -v_cost,
        'challenge_game_entry_fee', request_key || '-wallet',
        'challenge_game_attempts', v_attempt.id
      );
    end if;
  end if;

  return jsonb_build_object(
    'attempt', to_jsonb(v_attempt),
    'wallet', (select jsonb_build_object('silverBalance', silver_balance, 'goldBalance', gold_balance) from get_wallet_summary(target_dog_id))
  );
end;
$$;

revoke all on function public.start_challenge_game_attempt(uuid, uuid, text) from public, anon;
grant execute on function public.start_challenge_game_attempt(uuid, uuid, text) to authenticated;

-- Spend an attempt on a clip, before it is judged. Refuses an attempt that is someone else's, for another game or used.
create or replace function public.bind_challenge_attempt(p_submission_id uuid, p_attempt_id uuid)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_submission dog_training_video_submissions;
  v_attempt challenge_game_attempts;
begin
  select * into v_submission from dog_training_video_submissions where id = p_submission_id for update;
  if v_submission.id is null then raise exception 'Submission not found'; end if;
  if v_submission.challenge_attempt_id is not null or v_submission.status not in ('pending', 'processing') then
    raise exception 'already_submitted';
  end if;
  select * into v_attempt from challenge_game_attempts where id = p_attempt_id for update;
  if v_attempt.id is null or v_attempt.dog_id <> v_submission.dog_id
     or v_attempt.challenge_game_id <> v_submission.activity_id or v_attempt.status <> 'started' then
    raise exception 'attempt_not_usable';
  end if;
  update dog_training_video_submissions set challenge_attempt_id = p_attempt_id, status = 'processing' where id = p_submission_id;
  update challenge_game_attempts set status = 'submitted' where id = p_attempt_id;
end;
$$;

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
      return jsonb_build_object('submissionId', target_submission_id, 'verdict', verdict_value);
    end if;

    update challenge_game_attempts
      set status = (case verdict_value when 'PASS' then 'passed' when 'FAIL' then 'failed' else 'needs_review' end)::challenge_attempt_status,
          rewarded_at = case when verdict_value = 'PASS' then timezone('utc', now()) end
      where id = v_attempt.id;

    if verdict_value = 'PASS' and v_attempt.gold_coin_pass_reward > 0 then
      perform apply_wallet_transaction(
        v_attempt.dog_id, 'gold_coin', v_attempt.gold_coin_pass_reward,
        'challenge_game_passed', 'challenge-pass-' || v_attempt.id::text,
        'challenge_game_attempts', v_attempt.id
      );
      insert into dog_training_reward_log (dog_id, owner_id, activity_id, source, gold_awarded)
      values (v_attempt.dog_id, v_attempt.owner_id, v_attempt.challenge_game_id::text, 'activity_pass', v_attempt.gold_coin_pass_reward);
    end if;
  end if;

  return jsonb_build_object('submissionId', target_submission_id, 'verdict', verdict_value);
end;
$$;

-- The clip could not be judged (the AI was down, the file would not open): close it and give the entry fee back, once.
create or replace function public.fail_challenge_submission(p_submission_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_submission dog_training_video_submissions;
  v_attempt challenge_game_attempts;
begin
  select * into v_submission from dog_training_video_submissions where id = p_submission_id for update;
  if v_submission.id is null or v_submission.verdict is not null or v_submission.status = 'error' then return; end if;

  -- The clip's fingerprint is released so the same video can be sent again.
  update dog_training_video_submissions
    set status = 'error', reviewer_note = left(p_note, 2000), submission_hash = 'error-' || id::text
    where id = p_submission_id;

  if v_submission.challenge_attempt_id is null then return; end if;
  select * into v_attempt from challenge_game_attempts where id = v_submission.challenge_attempt_id for update;
  if v_attempt.rewarded_at is not null or v_attempt.refunded_at is not null then return; end if;
  if v_attempt.silver_coin_entry_cost = 0 then
    -- Nothing was paid, so there is nothing to return: the free try itself comes back.
    update challenge_game_attempts set status = 'needs_review', free_resubmissions_remaining = 1 where id = v_attempt.id;
    return;
  end if;
  update challenge_game_attempts set status = 'refunded', refunded_at = timezone('utc', now()) where id = v_attempt.id;
  perform apply_wallet_transaction(
    v_attempt.dog_id, 'silver_coin', v_attempt.silver_coin_entry_cost,
    'challenge_game_refund', 'challenge-refund-' || v_attempt.id::text,
    'challenge_game_attempts', v_attempt.id
  );
end;
$$;

revoke all on function public.bind_challenge_attempt(uuid, uuid) from public, anon, authenticated;
revoke all on function public.approve_challenge_submission(uuid, text, text) from public, anon, authenticated;
revoke all on function public.fail_challenge_submission(uuid, text) from public, anon, authenticated;
grant execute on function public.bind_challenge_attempt(uuid, uuid) to service_role;
grant execute on function public.approve_challenge_submission(uuid, text, text) to service_role;
grant execute on function public.fail_challenge_submission(uuid, text) to service_role;
