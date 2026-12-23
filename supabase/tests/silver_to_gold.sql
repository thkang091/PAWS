-- Silver from Train and Care, spent as an entry fee, becomes gold at ten to one. Called the way the app and its server
-- functions call it, on real PostgreSQL. Everything is rolled back.
begin;
do $$
declare
  u uuid := gen_random_uuid();
  other uuid := gen_random_uuid();
  d1 uuid;
  d2 uuid;
  od uuid;
  sk uuid;
  sk2 uuid;
  g uuid;
  a uuid;
  s uuid;
  rt uuid;
  ctx jsonb;
  first_ctx jsonb;
  r jsonb;
  i integer;
  fn text;
  today date := (now() at time zone 'UTC')::date;
  sha text[] := array(select encode(sha256(('clip' || n)::bytea), 'hex') from generate_series(1, 20) n);
begin
  insert into auth.users (id, email) values (u, 'silver1@test.paws'), (other, 'silver2@test.paws');
  insert into public.profiles (id) values (u), (other) on conflict do nothing;
  insert into public.dogs (owner_id, name, gender, breed, obedience_level, energy_level, dog_tag, age_years)
    values (u, 'S1', 'female', 'Mixed', 'basic', 'moderate', 'SILV-1', 3) returning id into d1;
  insert into public.dogs (owner_id, name, gender, breed, obedience_level, energy_level, dog_tag, age_years)
    values (u, 'S2', 'female', 'Mixed', 'basic', 'moderate', 'SILV-2', 3) returning id into d2;
  insert into public.dogs (owner_id, name, gender, breed, obedience_level, energy_level, dog_tag, age_years)
    values (other, 'O', 'female', 'Mixed', 'basic', 'moderate', 'SILV-O', 3) returning id into od;
  perform set_config('request.jwt.claim.sub', u::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  select skill_id into sk from public.training_levels where stage_type = 'level' group by skill_id having count(*) = 5 order by skill_id limit 1;
  select skill_id into sk2 from public.training_levels where stage_type = 'level' and skill_id <> sk group by skill_id having count(*) = 5 order by skill_id limit 1;

  -- Train: only finishing the round pays, and it pays 30.
  ctx := public.training_round_action(d1, sk, 'start', today, '{"key":"sg-1"}');
  assert (ctx ->> 'silverEarned')::int = 0, 'starting pays nothing';
  i := 0;
  while ctx -> 'round' ->> 'status' = 'active' loop
    i := i + 1;
    assert i < 10 and (ctx ->> 'silverEarned')::int = 0, 'an unfinished round pays nothing';
    first_ctx := ctx;
    ctx := public.training_round_action(d1, sk, 'continue', today,
      jsonb_build_object('roundId', ctx -> 'round' ->> 'id', 'sessionId', ctx -> 'session' ->> 'id'));
  end loop;
  assert (ctx ->> 'silverEarned')::int = 30, 'the first training of the day pays 30';
  assert (select silver_balance from public.dog_wallets where dog_id = d1) = 30, 'and it is in the wallet';

  -- A finished round sent again, later or for another day, pays nothing more.
  update public.training_rounds set completed_at = completed_at - interval '1 minute' where dog_id = d1;
  ctx := public.training_round_action(d1, sk, 'continue', today + 1,
    jsonb_build_object('roundId', first_ctx -> 'round' ->> 'id', 'sessionId', first_ctx -> 'session' ->> 'id'));
  assert (ctx ->> 'silverEarned')::int = 30, 'a lost answer is repeated';
  assert (select silver_balance from public.dog_wallets where dog_id = d1) = 30, 'a finished round is not paid for another day';

  -- More training the same day, on this dog or another, pays nothing.
  ctx := public.training_round_action(d2, sk2, 'start', today, '{"key":"sg-2"}');
  while ctx -> 'round' ->> 'status' = 'active' loop
    ctx := public.training_round_action(d2, sk2, 'continue', today,
      jsonb_build_object('roundId', ctx -> 'round' ->> 'id', 'sessionId', ctx -> 'session' ->> 'id'));
  end loop;
  assert ctx -> 'round' ->> 'status' = 'completed' and (ctx ->> 'silverEarned')::int = 0, 'one paid training a day for one person';

  -- A lesson that is not finished cannot be reviewed for silver; a finished one can, once a day.
  begin
    perform public.complete_training_review(d1, sk, today + 1);
    raise exception 'an unfinished lesson paid';
  exception when others then if sqlerrm <> 'Lesson not completed' then raise; end if; end;
  update public.dog_training_skill_progress set level5_completed_at = now() where dog_id = d1 and skill_id = sk;
  assert (public.complete_training_review(d1, sk, today) ->> 'silverEarned')::int = 0, 'today is already paid';
  assert (public.complete_training_review(d1, sk, today + 1) ->> 'silverEarned')::int = 30, 'a review is the next day''s training';
  assert (public.complete_training_review(d1, sk, today + 1) ->> 'silverEarned')::int = 0, 'once';
  begin
    perform public.complete_training_review(d1, sk, today + 2);
    raise exception 'a far date paid';
  exception when others then if sqlerrm <> 'Invalid local date' then raise; end if; end;
  begin
    perform public.complete_training_review(od, sk, today);
    raise exception 'someone else''s dog paid';
  exception when others then if sqlerrm <> 'Dog not found' then raise; end if; end;

  -- Care: the walk and meals pay 10 each, once a day over both dogs. Every other routine is ticked and pays nothing.
  delete from public.wallet_transactions where owner_id = u;
  update public.dog_wallets set silver_balance = 0 where dog_id in (d1, d2);
  insert into public.dog_care_routines (dog_id, owner_id, routine_key, title, description, icon_key, silver_reward)
    values (d1, u, 'walk', 't', 'd', 'walk', 0), (d2, u, 'walk', 't', 'd', 'walk', 10),
           (d1, u, 'feeding', 't', 'd', 'bowl-mix', 0), (d2, u, 'feeding', 't', 'd', 'bowl-mix', 10),
           (d1, u, 'water', 't', 'd', 'water', 10), (d1, u, 'mental_stimulation', 't', 'd', 'brain', 10),
           (d1, u, 'training_practice', 't', 'd', 'star', 10), (d1, u, 'custom-x', 't', 'd', 'walk', 10);
  for rt, fn, i in
    select c.id, c.routine_key, case when (c.dog_id, c.routine_key) in ((d1, 'walk'), (d2, 'feeding')) then 10 else 0 end
      from public.dog_care_routines c where c.dog_id in (d1, d2)
      -- d1's walk and d2's meals come before the same routine on the other dog.
      order by (c.dog_id, c.routine_key) in ((d1, 'walk'), (d2, 'feeding')) desc
  loop
    r := public.complete_dog_care_routine(rt, today, 'sg-care-' || rt);
    assert (r ->> 'silver_earned')::int = i and not (r ->> 'already_completed')::boolean, fn || ' should pay ' || i;
  end loop;
  assert (select sum(silver_balance) from public.dog_wallets where dog_id in (d1, d2)) = 20, 'twenty a day for one person';

  -- Silver paid at 5 a routine before the change counts: nobody passes 20, or 10 for one routine.
  update public.dog_care_routine_completions set completion_date = today + 1, silver_awarded = 5
    where dog_id = d1 and routine_id in (select id from public.dog_care_routines where routine_key in ('walk', 'water', 'mental_stimulation'));
  select id into rt from public.dog_care_routines where dog_id = d2 and routine_key = 'walk';
  assert (public.complete_dog_care_routine(rt, today + 1, 'sg-old-1') ->> 'silver_earned')::int = 5, 'a walk paid 5 is topped up to 10';
  select id into rt from public.dog_care_routines where dog_id = d1 and routine_key = 'feeding';
  assert (public.complete_dog_care_routine(rt, today + 1, 'sg-old-2') ->> 'silver_earned')::int = 0, 'the old silver already filled the day';
  delete from public.dog_care_routine_completions where dog_id in (d1, d2);
  delete from public.wallet_transactions where owner_id = u;
  update public.dog_wallets set silver_balance = 0 where dog_id in (d1, d2);

  -- Solo: no silver, no entry. With it, the fee is taken whether or not the round passes, and a pass pays 5.
  r := public.settle_solo_entry(u, d1, 'longest-sit', sha[1], true);
  assert r = '{"silver":0,"gold":0}', 'too little silver is a free round';
  perform public.apply_wallet_transaction(d1, 'silver_coin', 120, 'test_top_up', 'sg-top');
  r := public.settle_solo_entry(u, d1, 'longest-sit', sha[1], true);
  assert r = '{"silver":50,"gold":5}', 'a pass turns 50 silver into 5 gold';
  assert public.settle_solo_entry(u, d1, 'longest-sit', sha[1], true) = r, 'the same clip settles once';
  assert public.settle_solo_entry(other, od, 'longest-sit', sha[1], true) = '{"silver":0,"gold":0}', 'nor for anyone else';
  assert public.settle_solo_entry(u, d1, 'longest-sit', sha[2], false) = '{"silver":50,"gold":0}', 'a miss costs the fee';
  assert public.settle_solo_entry(u, d1, 'longest-sit', sha[3], true) = '{"silver":0,"gold":0}', '20 silver is not enough';
  assert (select (silver_balance, gold_balance) = (20, 5) from public.dog_wallets where dog_id = d1), 'the wallet agrees';
  assert (select sum(amount) filter (where currency = 'silver_coin') = 20 and sum(amount) filter (where currency = 'gold_coin') = 5
          from public.wallet_transactions where dog_id = d1), 'and so does its history';
  begin
    perform public.settle_solo_entry(other, d1, 'longest-sit', sha[4], true);
    raise exception 'settled a dog that is not theirs';
  exception when others then if sqlerrm <> 'Dog not found' then raise; end if; end;

  -- Challenges: a better rate than ten to one cannot be stored, and a pass pays in full with no daily limit.
  begin
    insert into public.challenge_games (category, title, subtitle, description, difficulty, silver_coin_entry_cost, gold_coin_pass_reward)
      values ('play', 'Too good', 's', 'd', 'easy', 10, 2);
    raise exception 'a 5 to 1 challenge was stored';
  exception when check_violation then null; end;
  insert into public.challenge_games (category, title, subtitle, description, difficulty, silver_coin_entry_cost, gold_coin_pass_reward)
    values ('play', 'Ten to one', 's', 'd', 'featured', 200, 20) returning id into g;
  perform public.apply_wallet_transaction(d1, 'silver_coin', 180, 'test_top_up', 'sg-top2');
  a := (public.start_challenge_game_attempt(d1, g, 'sg-e1') -> 'attempt' ->> 'id')::uuid;
  insert into public.dog_training_video_submissions (dog_id, user_id, activity_id, submission_hash) values (d1, u, g, 'sg-h1') returning id into s;
  perform public.bind_challenge_attempt(s, a);
  assert (public.approve_challenge_submission(s, 'PASS') ->> 'gold')::int = 20, 'no daily limit on what was paid for';
  assert (select (silver_balance, gold_balance) = (0, 25) from public.dog_wallets where dog_id = d1), '200 silver became 20 gold';

  foreach fn in array array['public.settle_solo_entry', 'public.approve_challenge_submission', 'training_private.award_train_silver'] loop
    assert (select count(*) = 1 and not bool_or(has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname || '.' || p.proname = fn), fn || ' is server only';
  end loop;
  assert not has_function_privilege('anon', 'public.training_round_action(uuid,uuid,text,date,jsonb)', 'execute')
    and not has_function_privilege('anon', 'public.complete_training_review(uuid,uuid,date)', 'execute'), 'training needs a signed-in player';
end $$;
rollback;
