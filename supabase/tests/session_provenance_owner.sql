-- Administrative transaction test. No fixture rows survive rollback.
begin;
do $$
declare owner_id uuid; foreign_owner uuid; own_session uuid; foreign_session uuid; changed integer;
begin
 select s.user_id into owner_id from public.sessions s
   join public.user_access_profiles p on p.user_id=s.user_id
   where p.access_status='approved' limit 1;
 select user_id into foreign_owner from public.sessions where user_id<>owner_id limit 1;
 assert owner_id is not null and foreign_owner is not null,'Two existing owners, one approved, required';
 insert into public.sessions(user_id,name,discipline,session_type,total_targets,own_score,data_origin)
 values(owner_id,'Provenance transaction test','Compak Sporting','Competition',25,20,'test') returning id into own_session;
 insert into public.sessions(user_id,name,discipline,session_type,total_targets,own_score,data_origin)
 values(foreign_owner,'Foreign provenance transaction test','Compak Sporting','Competition',25,20,'test') returning id into foreign_session;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 execute 'set local role authenticated';
 update public.sessions set data_origin='demo' where id=own_session;
 get diagnostics changed=row_count;
 assert changed=1,'Owner can reclassify own session';
 update public.sessions set data_origin='demo' where id=foreign_session;
 get diagnostics changed=row_count;
 assert changed=0,'Owner cannot reclassify another owner session';
 assert not exists(select 1 from public.sessions where id=foreign_session),'Foreign session cannot be read';
 update public.sessions set data_origin='actual' where id=own_session;
 assert (select own_score=20 and total_targets=25 and data_origin='actual' from public.sessions where id=own_session),'Restoring inclusion preserves score';
 execute 'reset role';
 assert (select data_origin='test' from public.sessions where id=foreign_session),'Foreign data unchanged';
end $$;
rollback;
