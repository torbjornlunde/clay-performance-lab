-- Run as migration role. Test account and profile updates are rolled back.
begin;
set local statement_timeout='12s';
do $$
declare
  fixture uuid:=gen_random_uuid();
  expected bigint;
  probe_id uuid;
  actual bigint;
  expected_statuses bigint;
  denied boolean;
begin
  select id into probe_id from public.leirdue_shared_shooter_results limit 1;
  assert probe_id is not null,'Existing public source row required';
  select count(*) into expected from public.leirdue_shared_shooter_results where year=2026 and normalized_name ilike 'torbjorn%lunde%' and validation_status in ('valid','needs_review','invalid','failed');
  select count(*) into expected_statuses from public.leirdue_year_ingestion_status;
  insert into auth.users(id,email,raw_user_meta_data) values(fixture,'cpl-cache-policy-'||fixture::text||'@example.invalid','{"full_name":"Cache policy fixture"}'::jsonb);
  update public.user_access_profiles set access_status='approved',system_role='user' where user_id=fixture;
  perform set_config('request.jwt.claim.sub',fixture::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',fixture,'role','authenticated')::text,true);
  execute 'set local role authenticated';
  -- Follow the actual RPC projection, outer filters and stable order.
  with pgrst_source as (
    select id,year,normalized_name,validation_status,event_date
    from public.leirdue_shared_name_prefix(2026,'torbjorn')
  )
  select count(*) into actual from (
    select id from pgrst_source where year=2026 and normalized_name ilike 'torbjorn%lunde%'
      and validation_status in ('valid','needs_review','invalid','failed')
    order by event_date,id
  ) ordered_rows;
  assert actual=expected,'Approved ordinary user sees all matched public source rows within bounded statement time';
  select count(*) into actual from public.leirdue_year_ingestion_status;
  assert actual=expected_statuses,'Approved ordinary user can read indexing status';
  execute 'reset role';
  foreach denied in array array[false,true] loop
    update public.user_access_profiles set access_status=case when denied then 'revoked' else 'pending' end where user_id=fixture;
    execute 'set local role authenticated';
    select count(*) into actual from public.leirdue_shared_shooter_results where id=probe_id;
    assert actual=0,'Unapproved/revoked account cannot read shared history';
    assert not exists (select 1 from public.leirdue_shared_name_prefix(2026,'torbjorn')), 'RPC must enforce RLS';
    select count(*) into actual from public.leirdue_year_ingestion_status;
    assert actual=0,'Unapproved/revoked account cannot read ingestion status';
    execute 'reset role';
  end loop;
  perform set_config('request.jwt.claim.sub','',true);
  perform set_config('request.jwt.claims','{}',true);
  assert not has_function_privilege('anon','public.leirdue_shared_name_prefix(integer,text)','execute');
  execute 'set local role anon';
  begin
    select count(*) into actual from public.leirdue_shared_shooter_results where id=probe_id;
    assert actual=0,'Anonymous history access remains denied';
  exception when insufficient_privilege then null;
  end;
  begin
    select count(*) into actual from public.leirdue_year_ingestion_status;
    assert actual=0,'Anonymous ingestion status access remains denied';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
end $$;
rollback;
