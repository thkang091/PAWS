-- The daily gold ceiling against real PostgreSQL: per Solo game, per dog, per person, per clip, shared with challenges.
-- Everything is rolled back.
begin;
do $$
declare
  u uuid := gen_random_uuid();
  other uuid := gen_random_uuid();
  dog uuid[] := array[]::uuid[];
  od uuid;
  d uuid;
  g uuid;
  a uuid;
  s uuid;
  r jsonb;
  i integer;
  fn text;
  sha text[] := array(select encode(sha256(('clip' || n)::bytea), 'hex') from generate_series(1, 40) n);
begin
  insert into auth.users (id, email) values (u, 'gold1@test.paws'), (other, 'gold2@test.paws');
  insert into public.profiles (id) values (u), (other) on conflict do nothing;
  for i in 1..5 loop
    insert into public.dogs (owner_id, name, gender, breed, obedience_level, energy_level, dog_tag, age_years)
      values (u, 'G' || i, 'female', 'Mixed', 'basic', 'moderate', 'GOLD-' || i, 3) returning id into d;
    dog := dog || d;
  end loop;
  insert into public.dogs (owner_id, name, gender, breed, obedience_level, energy_level, dog_tag, age_years)
    values (other, 'O', 'female', 'Mixed', 'basic', 'moderate', 'GOLD-O', 3) returning id into od;

  assert public.award_solo_gold(u, dog[1], 'longest-sit', sha[1]) = 5, 'the first good round pays 5';
  assert public.award_solo_gold(u, dog[1], 'longest-sit', sha[1]) = 5, 'asking again reports the same payment';
  assert public.award_solo_gold(u, dog[1], 'longest-sit', sha[2]) = 0, 'the same game pays once a day';
  assert public.award_solo_gold(other, od, 'longest-sit', sha[1]) = 0, 'someone else cannot reuse the clip';
  assert public.award_solo_gold(u, dog[2], 'spot-sprint', sha[1]) = 0, 'nor another dog';
  assert public.award_solo_gold(u, dog[1], 'spot-sprint', sha[3]) = 5, 'a second game pays';
  assert public.award_solo_gold(u, dog[1], 'trick-combo', sha[4]) = 0, 'a third is over the limit';
  assert (select gold_balance from public.dog_wallets where dog_id = dog[1]) = 10, 'ten a day for one dog';

  begin
    perform public.award_solo_gold(other, dog[1], 'trick-combo', sha[5]);
    raise exception 'paid a dog that is not theirs';
  exception when others then if sqlerrm <> 'Dog not found' then raise; end if; end;

  -- A 7 gold challenge after one 5 gold round pays the 5 that are left.
  insert into public.challenge_games (category, title, subtitle, description, difficulty, silver_coin_entry_cost, gold_coin_pass_reward)
    values ('play', 'Gold test', 's', 'd', 'easy', 0, 7) returning id into g;
  assert public.award_solo_gold(u, dog[2], 'longest-sit', sha[6]) = 5, 'dog two, first round';
  perform set_config('request.jwt.claim.sub', u::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  a := (public.start_challenge_game_attempt(dog[2], g, 'gold-e1') -> 'attempt' ->> 'id')::uuid;
  insert into public.dog_training_video_submissions (dog_id, user_id, activity_id, submission_hash) values (dog[2], u, g, 'gold-h1') returning id into s;
  perform public.bind_challenge_attempt(s, a);
  r := public.approve_challenge_submission(s, 'PASS');
  assert (r ->> 'gold')::int = 5, 'the challenge reports what it paid';
  assert (select gold_balance from public.dog_wallets where dog_id = dog[2]) = 10, 'Solo and challenges share the limit';

  -- Five dogs do not make fifty.
  for i in 3..5 loop
    perform public.award_solo_gold(u, dog[i], 'longest-sit', sha[10 + i]);
    perform public.award_solo_gold(u, dog[i], 'spot-sprint', sha[20 + i]);
  end loop;
  assert (select sum(gold_balance) from public.dog_wallets where dog_id = any(dog)) = 30, 'thirty a day for one person';

  -- Yesterday does not count against today, and a removed dog's clip stays used.
  update public.wallet_transactions set created_at = created_at - interval '1 day' where owner_id = u;
  update public.solo_gold_awards set day = day - 1 where owner_id = u;
  assert public.award_solo_gold(u, dog[1], 'longest-sit', sha[30]) = 5, 'a new day pays again';
  delete from public.dogs where id = dog[1];
  assert public.award_solo_gold(u, dog[3], 'longest-sit', sha[30]) = 0, 'a clip outlives its dog';

  foreach fn in array array['daily_gold_room', 'award_solo_gold', 'approve_challenge_submission'] loop
    assert not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = fn
        and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))), fn || ' is server only';
  end loop;
end $$;
rollback;
