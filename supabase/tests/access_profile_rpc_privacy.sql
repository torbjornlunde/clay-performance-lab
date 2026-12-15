-- Administrative transaction; fixtures and all triggered changes are rolled back.
begin;
do $$
declare
  fixture uuid:=gen_random_uuid();
  admin_fixture uuid:=gen_random_uuid();
  profile public.user_access_profiles;
  denied boolean;
begin
  assert not has_function_privilege('anon','public.sync_access_profile_for_user(uuid)','EXECUTE'),'Anonymous role cannot invoke the internal profile helper';
  assert not has_function_privilege('authenticated','public.sync_access_profile_for_user(uuid)','EXECUTE'),'Authenticated role cannot invoke arbitrary-user profile helper';
  assert has_function_privilege('service_role','public.sync_access_profile_for_user(uuid)','EXECUTE'),'Server maintenance access remains available';
  -- Auth signup trigger must still create profiles after direct RPC access is removed.
  insert into auth.users(id,email) values(fixture,'cpl-rpc-private-user@example.invalid'),(admin_fixture,'cpl-rpc-private-admin@example.invalid');
  assert exists(select 1 from public.user_access_profiles where user_id=fixture),'Signup profile trigger still works';
  update public.user_access_profiles set access_status='approved',system_role='admin' where user_id=admin_fixture;
  perform set_config('request.jwt.claims','{}',true);
  perform set_config('request.jwt.claim.sub','',true);
  execute 'set local role anon';
  denied:=false;
  begin perform public.sync_access_profile_for_user(fixture); exception when insufficient_privilege then denied:=true; end;
  assert denied,'Anonymous direct helper call is rejected';
  execute 'reset role';
  perform set_config('request.jwt.claims',jsonb_build_object('sub',fixture,'role','authenticated')::text,true);
  perform set_config('request.jwt.claim.sub',fixture::text,true);
  execute 'set local role authenticated';
  denied:=false;
  begin perform public.sync_access_profile_for_user(admin_fixture); exception when insufficient_privilege then denied:=true; end;
  assert denied,'Signed-in user cannot obtain another profile through the internal helper';
  select * into profile from public.sync_my_access_profile();
  assert profile.user_id=fixture,'Normal own-profile sync still works';
  denied:=false;
  begin perform public.admin_update_user_access(admin_fixture,'approved','admin'); exception when raise_exception then denied:=sqlerrm='Not authorized'; end;
  assert denied,'Ordinary user cannot use the admin wrapper';
  execute 'reset role';
  perform set_config('request.jwt.claims',jsonb_build_object('sub',admin_fixture,'role','authenticated')::text,true);
  perform set_config('request.jwt.claim.sub',admin_fixture::text,true);
  execute 'set local role authenticated';
  select * into profile from public.admin_update_user_access(fixture,'approved','user');
  assert profile.user_id=fixture,'Authorized admin wrapper can still sync/update the target';
  execute 'reset role';
end $$;
rollback;
