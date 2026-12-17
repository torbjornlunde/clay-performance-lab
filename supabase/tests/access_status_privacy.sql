-- Run in the migration console. No committed identities, profiles or sessions.
begin;
do $$
declare
  account uuid := gen_random_uuid();
  other_account uuid := gen_random_uuid();
  signature text;
  state text;
begin
  foreach signature in array array[
    'public.has_approved_access(uuid)', 'public.is_access_admin()',
    'public.sync_my_access_profile()', 'public.admin_update_user_access(uuid,text,text)',
    'public.admin_preapprove_beta_interest(uuid,text)',
    'public.handle_auth_user_access_profile()', 'public.ensure_own_user_shooting_ground()'
  ] loop
    assert not has_function_privilege('anon',signature,'execute'), signature;
    assert has_function_privilege('authenticated',signature,'execute') =
      (signature not in ('public.handle_auth_user_access_profile()','public.ensure_own_user_shooting_ground()')), signature;
  end loop;
  insert into auth.users(id,email,raw_user_meta_data)
    select id,id::text || '@example.invalid','{"full_name":"Access fixture"}'::jsonb
    from unnest(array[account,other_account]) id;
  assert (select count(*) from public.user_access_profiles where user_id in (account,other_account))=2, 'signup trigger';
  update public.user_access_profiles set access_status='approved',system_role='user'
    where user_id=other_account;
  perform set_config('request.jwt.claim.sub',account::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',account,'role','authenticated')::text,true);
  foreach state in array array['approved','pending','revoked'] loop
    update public.user_access_profiles set access_status=state,system_role='user' where user_id=account;
    execute 'set local role authenticated';
    assert public.has_approved_access(account) = (state='approved'), 'self status';
    assert not public.has_approved_access(other_account), 'foreign status';
    assert not public.has_approved_access(null), 'NULL target';
    assert not public.is_access_admin(), 'ordinary user';
    assert not exists(select 1 from public.user_access_profiles where user_id=other_account), 'foreign profile';
    execute 'reset role';
  end loop;
end $$;
rollback;
