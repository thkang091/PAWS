-- PREPARED ONLY. Pending root/user approval; no DELETE was executed.
-- This scope is ONLY the new montage test fixture, not earlier integration attempts.
-- Exact identity, owner, marker, run ID and database timestamps were confirmed by SELECT.
begin;
do $fixture_cleanup$
begin
  if not exists (
    select 1 from auth.users
    where id = '1edb4286-00c4-4682-af94-f81c86a51bd1'::uuid and is_anonymous = true
      and created_at = '2026-11-14 17:18:03.781609+00'::timestamptz
      and raw_user_meta_data ->> 'paws_validation' = 'solo-gemini-2026-11-14'
      and raw_user_meta_data ->> 'paws_validation_run' = '0743b4a5-4ac2-42c6-9275-23947102acb1'
  ) then raise exception 'Exact montage validation account missing or changed; nothing deleted'; end if;
  if not exists (
    select 1 from public.dogs
    where id = '4bf20bbd-b0ac-4dac-bb90-c9f81ecf0f86'::uuid and owner_id = '1edb4286-00c4-4682-af94-f81c86a51bd1'::uuid
      and name = 'PAWS validation 0743b4a5' and created_at = '2026-11-14 17:18:04.899675+00'::timestamptz
  ) or exists (
    select 1 from public.dogs where owner_id = '1edb4286-00c4-4682-af94-f81c86a51bd1'::uuid and id <> '4bf20bbd-b0ac-4dac-bb90-c9f81ecf0f86'::uuid
  ) then raise exception 'Montage fixture dog scope changed; nothing deleted'; end if;
  -- Existing FK cascade removes this exact fixture's profile and dog.
  delete from auth.users
  where id = '1edb4286-00c4-4682-af94-f81c86a51bd1'::uuid and is_anonymous = true
    and created_at = '2026-11-14 17:18:03.781609+00'::timestamptz
    and raw_user_meta_data ->> 'paws_validation' = 'solo-gemini-2026-11-14'
    and raw_user_meta_data ->> 'paws_validation_run' = '0743b4a5-4ac2-42c6-9275-23947102acb1';
  if not found then raise exception 'Guarded fixture deletion affected no account'; end if;
end;
$fixture_cleanup$;
commit;
select
  exists(select 1 from auth.users where id = '1edb4286-00c4-4682-af94-f81c86a51bd1'::uuid) as account_still_exists,
  exists(select 1 from public.profiles where id = '1edb4286-00c4-4682-af94-f81c86a51bd1'::uuid) as profile_still_exists,
  exists(select 1 from public.dogs where id = '4bf20bbd-b0ac-4dac-bb90-c9f81ecf0f86'::uuid) as dog_still_exists;

