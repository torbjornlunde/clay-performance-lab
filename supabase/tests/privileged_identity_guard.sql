-- Run as the administrative migration role. No fixture or triggered changes survive.
begin;
do $$
declare
  reserved_email text;
  invited_email text;
  owner_id uuid;
  reserved_fixture uuid:=gen_random_uuid();
  invited_fixture uuid:=gen_random_uuid();
  metadata_fixture uuid:=gen_random_uuid();
  profile public.user_access_profiles;
  before_privileged jsonb;
  after_privileged jsonb;
begin
  select user_id into owner_id from public.user_access_profiles where access_status='approved' and system_role='owner' limit 1;
  assert owner_id is not null,'Existing trusted owner required';
  select jsonb_agg(jsonb_build_array(user_id,access_status,system_role) order by user_id) into before_privileged from public.user_access_profiles where system_role in ('owner','admin');
  select match[1] into reserved_email from regexp_matches(pg_get_functiondef('public.is_protected_owner_email(text)'::regprocedure),$email$'([^']+@[^']+)'$email$,'g') as match where not exists(select 1 from auth.users u where lower(u.email)=lower(match[1])) limit 1;
  assert reserved_email is not null,'An unused reserved address is required for this regression';
  select email into invited_email from public.beta_access_list b where b.system_role_to_grant in ('owner','admin') and not exists(select 1 from auth.users u where lower(u.email)=b.normalized_email) and lower(b.email)<>lower(reserved_email) limit 1;
  if invited_email is null then
    invited_email:='cpl-privileged-invite-fixture@example.invalid';
    insert into public.beta_access_list(email,full_name,access_status_to_grant,system_role_to_grant,created_by) values(invited_email,'Privileged invite fixture','approved','admin',owner_id);
  end if;
  insert into auth.users(id,email,raw_user_meta_data) values
    (reserved_fixture,reserved_email,'{"full_name":"Reserved address fixture","system_role":"owner"}'::jsonb),
    (invited_fixture,invited_email,'{"full_name":"Privileged invitation fixture"}'::jsonb),
    (metadata_fixture,'cpl-identity-metadata-fixture@example.invalid','{"full_name":"Owner","system_role":"owner","role":"admin"}'::jsonb);
  assert (select system_role='user' from public.user_access_profiles where user_id=reserved_fixture),'Claiming a reserved email does not create an owner';
  assert (select system_role='user' from public.user_access_profiles where user_id=invited_fixture),'Claiming an invitation email does not create an admin';
  assert (select system_role='user' from public.user_access_profiles where user_id=metadata_fixture),'User metadata cannot assign privileges';
  perform set_config('request.jwt.claims',jsonb_build_object('sub',reserved_fixture,'role','authenticated')::text,true);
  perform set_config('request.jwt.claim.sub',reserved_fixture::text,true);
  execute 'set local role authenticated';
  assert not public.is_access_admin(),'Unverified reserved address cannot authorize admin operations';
  select * into profile from public.sync_my_access_profile();
  assert profile.system_role='user','Own-profile sync cannot upgrade the email claim';
  execute 'reset role';
  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  execute 'set local role authenticated';
  assert public.is_access_admin(),'Existing owner retains administrator access';
  assert public.has_approved_access(owner_id),'Existing owner retains app access';
  select * into profile from public.sync_my_access_profile();
  assert profile.system_role='owner' and profile.access_status='approved','Existing approved owner role is preserved';
  select * into profile from public.admin_update_user_access(reserved_fixture,'approved',null);
  assert profile.system_role='user','Ordinary access approval does not silently elevate a reserved-address claimant';
  select * into profile from public.admin_update_user_access(invited_fixture,'approved','admin');
  assert profile.system_role='admin','An authorized explicit role assignment still works';
  execute 'reset role';
  select jsonb_agg(jsonb_build_array(user_id,access_status,system_role) order by user_id) into after_privileged from public.user_access_profiles where system_role in ('owner','admin') and user_id not in(reserved_fixture,invited_fixture,metadata_fixture);
  assert before_privileged=after_privileged,'All pre-existing privileged roles/statuses are unchanged';
  assert not has_function_privilege('anon','public.sync_access_profile_for_user(uuid)','EXECUTE'),'Internal profile privacy ACL remains closed';
  assert not has_function_privilege('authenticated','public.sync_access_profile_for_user(uuid)','EXECUTE'),'Replacing helper body preserves private ACL';
end $$;
rollback;
