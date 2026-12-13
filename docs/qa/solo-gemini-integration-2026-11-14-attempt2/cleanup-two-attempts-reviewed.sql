-- PREPARED ONLY; not executed. Only the first two explicitly identified fixtures.
-- A read-only live query confirmed these exact anonymous users, markers, run IDs,
-- dog IDs, owners and names on 2026-11-14 after attempt 2.
-- Further attempts are intentionally outside this deletion scope.
begin;
do $fixture_cleanup$
declare
  fixture record;
begin
  for fixture in
    select * from (values
      ('88678612-df31-43fb-abbb-9f46c2cf65c3'::uuid, '05c9457f-8d49-4626-b8be-f2c26d43eb45'::uuid,
       'f0b94c95-21c4-4393-8de9-f86b16a77fdd', 'PAWS validation f0b94c95'),
      ('24304ede-f3e4-4ac9-96b9-957b0b714937'::uuid, 'a5fd752e-068e-41cd-95bd-eb64c974858e'::uuid,
       'aaeb8aad-9ac7-4ea0-881b-b8897e1f0f06', 'PAWS validation aaeb8aad')
    ) as expected(user_id, dog_id, run_id, dog_name)
  loop
    if not exists (
      select 1 from auth.users
      where id = fixture.user_id and is_anonymous = true
        and raw_user_meta_data ->> 'paws_validation' = 'solo-gemini-2026-11-14'
        and raw_user_meta_data ->> 'paws_validation_run' = fixture.run_id
    ) then
      raise exception 'Exact marked fixture % missing or changed; transaction rolled back', fixture.user_id;
    end if;
    if exists (
      select 1 from public.dogs where owner_id = fixture.user_id and id <> fixture.dog_id
    ) or exists (
      select 1 from public.dogs where id = fixture.dog_id
        and (owner_id <> fixture.user_id or name <> fixture.dog_name)
    ) then
      raise exception 'Fixture dog scope changed for %; transaction rolled back', fixture.user_id;
    end if;
    -- Existing FK cascade removes only this fixture's profile and dependent dog data.
    delete from auth.users
    where id = fixture.user_id and is_anonymous = true
      and raw_user_meta_data ->> 'paws_validation' = 'solo-gemini-2026-11-14'
      and raw_user_meta_data ->> 'paws_validation_run' = fixture.run_id;
    if not found then raise exception 'Guarded fixture deletion affected no account'; end if;
  end loop;
end;
$fixture_cleanup$;
commit;

select
  (select count(*) from auth.users where id in ('88678612-df31-43fb-abbb-9f46c2cf65c3'::uuid,
    '24304ede-f3e4-4ac9-96b9-957b0b714937'::uuid)) as remaining_fixture_accounts,
  (select count(*) from public.dogs where id in ('05c9457f-8d49-4626-b8be-f2c26d43eb45'::uuid,
    'a5fd752e-068e-41cd-95bd-eb64c974858e'::uuid)) as remaining_fixture_dogs;
