-- Care silver comes from two routines: the walk pays 10 and meals pay 10, each once a day for one person whichever dog
-- it is for. Every other routine is still ticked off and pays nothing. This replaces 5 a routine in
-- 20270408120000_silver_to_gold; a day of care still pays at most 20, counting what was paid before the change.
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
  c_paying constant text[] := array['walk', 'feeding'];
  c_each constant integer := 10;
  c_max_day constant integer := 20;
  v_routine dog_care_routines;
  v_owner_id uuid;
  v_existing dog_care_routine_completions;
  v_completion dog_care_routine_completions;
  v_paid integer;
  v_paid_routine integer;
  v_silver integer := 0;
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

  if v_routine.routine_key = any (c_paying) then
    select coalesce(sum(c.silver_awarded), 0),
           coalesce(sum(c.silver_awarded) filter (where r.routine_key = v_routine.routine_key), 0)
      into v_paid, v_paid_routine
      from dog_care_routine_completions c join dog_care_routines r on r.id = c.routine_id
      where c.owner_id = v_owner_id and c.completion_date = completion_date_value;
    v_silver := greatest(0, least(c_each - v_paid_routine, c_max_day - v_paid));
  end if;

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
