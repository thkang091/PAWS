-- PREPARED ONLY. No DELETE has been executed by this preparation.
-- Exact IDs, ownership, anonymous status, markers and database timestamps were
-- freshly confirmed with a read-only query after attempt 4 account creation.
-- Every condition is rechecked in this transaction. Any mismatch rolls back ALL changes.
-- auth.users -> profiles -> dogs use ON DELETE CASCADE in the project schema.
begin;
do $fixture_cleanup$
declare
  fixture record;
begin
  for fixture in
    select * from (values
      ('88678612-df31-43fb-abbb-9f46c2cf65c3'::uuid, '05c9457f-8d49-4626-b8be-f2c26d43eb45'::uuid, 'f0b94c95-21c4-4393-8de9-f86b16a77fdd', 'PAWS validation f0b94c95',
       '2026-11-14 14:38:28.723692+00'::timestamptz, '2026-11-14 14:38:29.847475+00'::timestamptz),
      ('24304ede-f3e4-4ac9-96b9-957b0b714937'::uuid, 'a5fd752e-068e-41cd-95bd-eb64c974858e'::uuid, 'aaeb8aad-9ac7-4ea0-881b-b8897e1f0f06', 'PAWS validation aaeb8aad',
       '2026-11-14 15:11:03.6133+00'::timestamptz, '2026-11-14 15:11:04.726961+00'::timestamptz),
      ('8d799cb9-11dc-492a-9e75-31bce87a8704'::uuid, 'a7e331eb-d68c-46ff-8ee4-29c19aa152bc'::uuid, 'd55de737-4611-4800-a3bd-ee412fae2f8f', 'PAWS validation d55de737',
       '2026-11-14 15:17:25.086413+00'::timestamptz, '2026-11-14 15:17:25.956433+00'::timestamptz),
      ('54c7829c-5cd5-4638-8e80-1536592be2b6'::uuid, 'e213e293-989a-4018-b506-6173ba91887e'::uuid, 'dd91c089-b29c-45b1-a61f-0209a52c4d5f', 'PAWS validation dd91c089',
       '2026-11-14 15:19:09.121587+00'::timestamptz, '2026-11-14 15:19:09.83198+00'::timestamptz)
    ) as expected(user_id, dog_id, run_id, dog_name, account_created_at, dog_created_at)
  loop
    if not exists (
      select 1 from auth.users
      where id = fixture.user_id and is_anonymous = true
        and created_at = fixture.account_created_at
        and raw_user_meta_data ->> 'paws_validation' = 'solo-gemini-2026-11-14'
        and raw_user_meta_data ->> 'paws_validation_run' = fixture.run_id
    ) then
      raise exception 'Exact marked fixture account % missing or changed; nothing committed', fixture.user_id;
    end if;
    if not exists (
      select 1 from public.dogs
      where id = fixture.dog_id and owner_id = fixture.user_id
        and name = fixture.dog_name and created_at = fixture.dog_created_at
    ) or exists (
      select 1 from public.dogs where owner_id = fixture.user_id and id <> fixture.dog_id
    ) then
      raise exception 'Fixture dog or ownership scope changed for %; nothing committed', fixture.user_id;
    end if;
    delete from auth.users
    where id = fixture.user_id and is_anonymous = true
      and created_at = fixture.account_created_at
      and raw_user_meta_data ->> 'paws_validation' = 'solo-gemini-2026-11-14'
      and raw_user_meta_data ->> 'paws_validation_run' = fixture.run_id;
    if not found then raise exception 'Guarded fixture deletion affected no account'; end if;
  end loop;
end;
$fixture_cleanup$;
commit;

select
  (select count(*) from auth.users where id in (
    '88678612-df31-43fb-abbb-9f46c2cf65c3'::uuid,
    '24304ede-f3e4-4ac9-96b9-957b0b714937'::uuid,
    '8d799cb9-11dc-492a-9e75-31bce87a8704'::uuid,
    '54c7829c-5cd5-4638-8e80-1536592be2b6'::uuid)) as remaining_fixture_accounts,
  (select count(*) from public.profiles where id in (
    '88678612-df31-43fb-abbb-9f46c2cf65c3'::uuid,
    '24304ede-f3e4-4ac9-96b9-957b0b714937'::uuid,
    '8d799cb9-11dc-492a-9e75-31bce87a8704'::uuid,
    '54c7829c-5cd5-4638-8e80-1536592be2b6'::uuid)) as remaining_fixture_profiles,
  (select count(*) from public.dogs where id in (
    '05c9457f-8d49-4626-b8be-f2c26d43eb45'::uuid,
    'a5fd752e-068e-41cd-95bd-eb64c974858e'::uuid,
    'a7e331eb-d68c-46ff-8ee4-29c19aa152bc'::uuid,
    'e213e293-989a-4018-b506-6173ba91887e'::uuid)) as remaining_fixture_dogs;

