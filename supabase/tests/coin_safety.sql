-- Coin rules against real PostgreSQL, called the way a player's own session can call them: care silver has a date
-- window and a daily limit, a request key buys one thing, a challenge pays its gold once. Everything is rolled back.
begin;

do $$
declare
  u uuid := gen_random_uuid();
  other uuid := gen_random_uuid();
  d uuid;
  d2 uuid;
  g uuid;
  a uuid;
  a2 uuid;
  s uuid;
  s2 uuid;
  item1 uuid;
  item2 uuid;
  rt uuid;
  r jsonb;
  today date := (now() at time zone 'UTC')::date;
  i integer;
  function_name text;

begin
  insert into auth.users (id, email) values (u, 'coin1@test.paws'), (other, 'coin2@test.paws');
  insert into public.profiles (id) values (u), (other) on conflict do nothing;
  insert into public.dogs (owner_id, name, gender, breed, obedience_level, energy_level, dog_tag, age_years)
    values (u, 'Coin', 'female', 'Mixed', 'basic', 'moderate', 'COIN-1', 3) returning id into d;
  insert into public.dogs (owner_id, name, gender, breed, obedience_level, energy_level, dog_tag, age_years)
    values (other, 'Coin2', 'female', 'Mixed', 'basic', 'moderate', 'COIN-2', 3) returning id into d2;
  insert into public.challenge_games (category, title, subtitle, description, difficulty, silver_coin_entry_cost, gold_coin_pass_reward)
    values ('play', 'Coin test', 's', 'd', 'easy', 10, 1) returning id into g;
  perform set_config('request.jwt.claim.sub', u::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  -- Care: dates far from today are refused.
  insert into public.dog_care_routines (dog_id, owner_id, routine_key, title, description, icon_key, silver_reward)
    values (d, u, 'walk', 't', 'd', 'walk', 100) returning id into rt;
  foreach i in array array[-30, -2, 2, 30] loop
    begin
      perform public.complete_dog_care_routine(rt, today + i, 'far' || i);
      raise exception 'date % was paid', i;
    exception when others then
      if sqlerrm <> 'invalid_completion_date' then raise; end if;
    end;
  end loop;
  -- A reward set to 100 pays 10, and a repeat pays nothing.
  r := public.complete_dog_care_routine(rt, today, 'c0');
  assert (r ->> 'silver_earned')::int = 10, 'the walk pays 10';
  r := public.complete_dog_care_routine(rt, today, 'c0-again');
  assert (r ->> 'silver_earned')::int = 0, 'the same routine pays once a day';
  -- Meals bring the day to 20. Nineteen more routines pay nothing, and are still ticked off.
  for i in 1..20 loop
    insert into public.dog_care_routines (dog_id, owner_id, routine_key, title, description, icon_key, silver_reward)
      values (d, u, case when i = 1 then 'feeding' else 'r' || i end, 't', 'd', 'walk', 100) returning id into rt;
    perform public.complete_dog_care_routine(rt, today, 'c' || i);
  end loop;
  assert (select silver_balance from public.dog_wallets where dog_id = d) = 20, 'a day of care pays at most 20';
  perform public.apply_wallet_transaction(d, 'silver_coin', 30, 'test_top_up', 'top-up');
  assert (select count(*) from public.dog_care_routine_completions where dog_id = d) = 21, 'routines past the limit still count as done';

  -- Request keys: a key from care does not open a challenge, and one key does not buy two outfits.
  begin
    perform public.start_challenge_game_attempt(d, g, 'c0');
    raise exception 'a care key paid a challenge entry';
  exception when others then
    if sqlerrm <> 'idempotency_key_reused' then raise; end if;
  end;
  select id into item1 from public.avatar_catalog order by silver_cost limit 1;
  update public.avatar_catalog set silver_cost = 5 where id = item1;
  select id into item2 from public.avatar_catalog where id <> item1 limit 1;
  update public.avatar_catalog set silver_cost = 5 where id = item2;
  perform public.purchase_avatar_item(d, item1, 'buy');
  begin
    perform public.purchase_avatar_item(d, item2, 'buy');
    raise exception 'one key bought two outfits';
  exception when others then
    if sqlerrm <> 'idempotency_key_reused' then raise; end if;
  end;
  assert (select silver_balance from public.dog_wallets where dog_id = d) = 45, 'one outfit was paid for';

  -- A challenge passed: entry charged once, gold paid once however often it is approved.
  r := public.start_challenge_game_attempt(d, g, 'e1');
  a := (r -> 'attempt' ->> 'id')::uuid;
  r := public.start_challenge_game_attempt(d, g, 'e1');
  assert (r -> 'attempt' ->> 'id')::uuid = a, 'a repeated start is the same attempt';
  assert (select silver_balance from public.dog_wallets where dog_id = d) = 35, 'entry charged once';
  insert into public.dog_training_video_submissions (dog_id, user_id, activity_id, submission_hash) values (d, u, g, 'h1') returning id into s;
  insert into public.dog_training_video_submissions (dog_id, user_id, activity_id, submission_hash) values (d, u, g, 'h2') returning id into s2;
  perform public.bind_challenge_attempt(s, a);
  begin
    perform public.bind_challenge_attempt(s2, a);
    raise exception 'one attempt took two clips';
  exception when others then
    if sqlerrm <> 'attempt_not_usable' then raise; end if;
  end;
  perform public.approve_challenge_submission(s, 'PASS');
  perform public.approve_challenge_submission(s, 'PASS');
  assert (select gold_balance from public.dog_wallets where dog_id = d) = 1, 'gold paid once';
  perform public.fail_challenge_submission(s, 'late');
  assert (select silver_balance from public.dog_wallets where dog_id = d) = 35, 'a judged clip is not refunded';

  -- The check could not run: the entry comes back once.
  a2 := (public.start_challenge_game_attempt(d, g, 'e2') -> 'attempt' ->> 'id')::uuid;
  perform public.bind_challenge_attempt(s2, a2);
  perform public.fail_challenge_submission(s2, 'gemini 503');
  perform public.fail_challenge_submission(s2, 'gemini 503');
  assert (select silver_balance from public.dog_wallets where dog_id = d) = 35, 'refunded once';
  assert (select submission_hash from public.dog_training_video_submissions where id = s2) <> 'h2', 'the same clip can be sent again';

  -- Unclear: the next clip is free, the one after is not.
  a := (public.start_challenge_game_attempt(d, g, 'e3') -> 'attempt' ->> 'id')::uuid;
  insert into public.dog_training_video_submissions (dog_id, user_id, activity_id, submission_hash) values (d, u, g, 'h3') returning id into s;
  perform public.bind_challenge_attempt(s, a);
  perform public.approve_challenge_submission(s, 'NEEDS_REVIEW');
  a := (public.start_challenge_game_attempt(d, g, 'e4') -> 'attempt' ->> 'id')::uuid;
  assert (select silver_balance from public.dog_wallets where dog_id = d) = 25, 'the resubmission is free';
  insert into public.dog_training_video_submissions (dog_id, user_id, activity_id, submission_hash) values (d, u, g, 'h4') returning id into s;
  perform public.bind_challenge_attempt(s, a);
  perform public.approve_challenge_submission(s, 'NEEDS_REVIEW');
  perform public.start_challenge_game_attempt(d, g, 'e5');
  assert (select silver_balance from public.dog_wallets where dog_id = d) = 15, 'only one resubmission is free';

  -- Another player's attempt cannot be spent.
  insert into public.challenge_game_attempts (challenge_game_id, dog_id, owner_id, silver_coin_entry_cost, gold_coin_pass_reward, bonus_xp, idempotency_key)
    values (g, d2, other, 10, 1, 0, 'other') returning id into a2;
  insert into public.dog_training_video_submissions (dog_id, user_id, activity_id, submission_hash) values (d, u, g, 'h5') returning id into s;
  begin
    perform public.bind_challenge_attempt(s, a2);
    raise exception 'used another player''s attempt';
  exception when others then
    if sqlerrm <> 'attempt_not_usable' then raise; end if;
  end;

  -- Only the server can pay, judge or refund.
  foreach function_name in array array['apply_wallet_transaction', 'bind_challenge_attempt', 'approve_challenge_submission', 'fail_challenge_submission'] loop
    assert not exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = function_name
        and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))
    ), function_name || ' must not be callable by players';
  end loop;
end $$;

-- Row rules, as the player's own database role.
grant usage on schema public, auth to authenticated;
grant select, insert, update on public.dog_training_video_submissions to authenticated;
grant select on public.dogs, public.challenge_games, public.challenge_game_attempts to authenticated;
set local role authenticated;
do $$
declare
  d uuid := (select id from public.dogs where dog_tag = 'COIN-1');
  u uuid := auth.uid();
  g uuid := (select id from public.challenge_games where title = 'Coin test');
  a uuid := (select id from public.challenge_game_attempts where idempotency_key = 'e5');
  s uuid;
  n integer;
begin
  begin
    insert into public.dog_training_video_submissions (dog_id, user_id, activity_id, challenge_attempt_id, submission_hash) values (d, u, g, a, 'x1');
    raise exception 'a player linked an attempt';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.dog_training_video_submissions (dog_id, user_id, activity_id, status, verdict, submission_hash) values (d, u, g, 'passed', 'PASS', 'x2');
    raise exception 'a player wrote a verdict';
  exception when insufficient_privilege then null; end;
  insert into public.dog_training_video_submissions (dog_id, user_id, activity_id, submission_hash) values (d, u, g, 'x3') returning id into s;
  update public.dog_training_video_submissions set storage_path = u || '/clip.mp4', status = 'processing' where id = s;
  get diagnostics n = row_count;
  assert n = 1, 'the app can attach its video';
  begin
    update public.dog_training_video_submissions set storage_path = gen_random_uuid() || '/clip.mp4' where id = s;
    raise exception 'a player pointed at someone else''s video';
  exception when insufficient_privilege then null; end;
  update public.dog_training_video_submissions set status = 'pending', verdict = null, challenge_attempt_id = null where submission_hash = 'h1';
  get diagnostics n = row_count;
  assert n = 0, 'a judged clip cannot be reopened';
end $$;

rollback;
