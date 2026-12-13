-- PREPARED ONLY. This file has not been executed.
-- Exact fixture identities come from account-audit.json and dog-audit.json.
-- Initial smoke account was globally signed out; caller RLS blocked dog DELETE.
-- Root must review these identities against auth.users metadata before execution.
-- auth.users -> profiles -> dogs are ON DELETE CASCADE in the project schema.
begin;
do $fixture_cleanup$
begin
  if not exists (
    select 1 from auth.users
    where id = '88678612-df31-43fb-abbb-9f46c2cf65c3'::uuid
      and is_anonymous = true
      and raw_user_meta_data ->> 'paws_validation' = 'solo-gemini-2026-11-14'
      and raw_user_meta_data ->> 'paws_validation_run' = 'f0b94c95-21c4-4393-8de9-f86b16a77fdd'
  ) then
    raise exception 'Exact marked anonymous fixture account was not found; nothing deleted';
  end if;
  if exists (
    select 1 from public.dogs
    where owner_id = '88678612-df31-43fb-abbb-9f46c2cf65c3'::uuid
      and id <> '05c9457f-8d49-4626-b8be-f2c26d43eb45'::uuid
  ) or exists (
    select 1 from public.dogs
    where id = '05c9457f-8d49-4626-b8be-f2c26d43eb45'::uuid
      and (owner_id <> '88678612-df31-43fb-abbb-9f46c2cf65c3'::uuid or name <> 'PAWS validation f0b94c95')
  ) then
    raise exception 'Fixture dog ownership or scope changed; nothing deleted';
  end if;
  delete from auth.users
  where id = '88678612-df31-43fb-abbb-9f46c2cf65c3'::uuid
    and is_anonymous = true
    and raw_user_meta_data ->> 'paws_validation' = 'solo-gemini-2026-11-14'
    and raw_user_meta_data ->> 'paws_validation_run' = 'f0b94c95-21c4-4393-8de9-f86b16a77fdd';
  if not found then raise exception 'Guarded fixture deletion affected no account'; end if;
end;
$fixture_cleanup$;
commit;

select
  exists(select 1 from auth.users where id = '88678612-df31-43fb-abbb-9f46c2cf65c3'::uuid) as account_still_exists,
  exists(select 1 from public.dogs where id = '05c9457f-8d49-4626-b8be-f2c26d43eb45'::uuid) as dog_still_exists;
