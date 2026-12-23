-- Gold for play, with a ceiling. 100 gold is one dollar of gift card, so the ceiling is the budget.
--
--   one dog     at most 10 gold a day from Solo rounds and challenges together
--   one person  at most 30 a day over all their dogs, so adding dogs does not add money
--   Solo        5 gold for the first good round of each game each day; a video can only ever pay once, for anyone
--
-- Days are UTC, like the training and arena days. Weekly arena prizes are separate and not counted here.

create table public.solo_gold_awards (
  -- The clip's fingerprint outlives the dog and the account, so deleting either does not make an old video new again.
  video_sha256 text primary key check (video_sha256 ~ '^[a-f0-9]{64}$'),
  owner_id uuid references public.profiles(id) on delete set null,
  dog_id uuid references public.dogs(id) on delete set null,
  game text not null check (game in ('longest-sit', 'spot-sprint', 'trick-combo', 'red-light-green-light')),
  day date not null default (now() at time zone 'UTC')::date,
  gold integer not null check (gold >= 0),
  created_at timestamptz not null default timezone('utc', now())
);
create index solo_gold_awards_dog_day_idx on public.solo_gold_awards (dog_id, day);
create index solo_gold_awards_owner_idx on public.solo_gold_awards (owner_id);
create index wallet_transactions_owner_day_idx on public.wallet_transactions (owner_id, created_at desc);

alter table public.solo_gold_awards enable row level security;
create policy solo_gold_awards_select_own on public.solo_gold_awards for select using (owner_id = auth.uid());

-- How much of p_wanted still fits under today's limits. Locks the owner, so two payouts at once cannot both fit.
create or replace function public.daily_gold_room(p_dog_id uuid, p_wanted integer)
returns integer
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  c_dog_day constant integer := 10;
  c_owner_day constant integer := 30;
  v_owner uuid;
  v_since timestamptz := date_trunc('day', timezone('utc', now()));
  v_dog integer;
  v_all integer;
begin
  select owner_id into v_owner from dogs where id = p_dog_id;
  if v_owner is null then raise exception 'Dog not found'; end if;
  perform pg_advisory_xact_lock(hashtextextended('daily_gold:' || v_owner::text, 0));
  select coalesce(sum(amount) filter (where dog_id = p_dog_id), 0), coalesce(sum(amount), 0) into v_dog, v_all
    from wallet_transactions
    where owner_id = v_owner and currency = 'gold_coin' and created_at >= v_since
      and reason in ('solo_round_verified', 'challenge_game_passed');
  return greatest(0, least(p_wanted, c_dog_day - v_dog, c_owner_day - v_all));
end;
$$;

-- Pay a Solo round the server has just judged good. Returns the gold paid for this clip; asking again returns the same.
create or replace function public.award_solo_gold(p_owner_id uuid, p_dog_id uuid, p_game text, p_video_sha256 text)
returns integer
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  c_round constant integer := 5;
  v_existing solo_gold_awards;
  v_gold integer;
begin
  if not exists (select 1 from dogs where id = p_dog_id and owner_id = p_owner_id) then raise exception 'Dog not found'; end if;
  v_gold := daily_gold_room(p_dog_id, c_round);

  select * into v_existing from solo_gold_awards where video_sha256 = p_video_sha256;
  if v_existing.video_sha256 is not null then
    return case when v_existing.owner_id = p_owner_id and v_existing.dog_id = p_dog_id then v_existing.gold else 0 end;
  end if;

  if exists (select 1 from solo_gold_awards where dog_id = p_dog_id and game = p_game
             and day = (now() at time zone 'UTC')::date and gold > 0) then
    v_gold := 0;
  end if;

  insert into solo_gold_awards (video_sha256, owner_id, dog_id, game, gold)
    values (p_video_sha256, p_owner_id, p_dog_id, p_game, v_gold)
    on conflict (video_sha256) do nothing;
  if not found then return 0; end if;

  if v_gold > 0 then
    perform apply_wallet_transaction(p_dog_id, 'gold_coin', v_gold, 'solo_round_verified', 'solo-gold-' || p_video_sha256, 'solo_round', null);
  end if;
  return v_gold;
end;
$$;

-- As in 20270325120000_coin_safety, now under the daily limit and reporting what was really paid.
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
      v_gold := daily_gold_room(v_attempt.dog_id, v_attempt.gold_coin_pass_reward);
      if v_gold > 0 then
        perform apply_wallet_transaction(
          v_attempt.dog_id, 'gold_coin', v_gold,
          'challenge_game_passed', 'challenge-pass-' || v_attempt.id::text,
          'challenge_game_attempts', v_attempt.id
        );
      end if;
      insert into dog_training_reward_log (dog_id, owner_id, activity_id, source, gold_awarded)
      values (v_attempt.dog_id, v_attempt.owner_id, v_attempt.challenge_game_id::text, 'activity_pass', v_gold);
    end if;
  end if;

  return jsonb_build_object('submissionId', target_submission_id, 'verdict', verdict_value, 'gold', v_gold);
end;
$$;

revoke all on function public.daily_gold_room(uuid, integer) from public, anon, authenticated;
revoke all on function public.award_solo_gold(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.approve_challenge_submission(uuid, text, text) from public, anon, authenticated;
grant execute on function public.award_solo_gold(uuid, uuid, text, text) to service_role;
grant execute on function public.approve_challenge_submission(uuid, text, text) to service_role;
