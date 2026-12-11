-- Run as migration administrator; no fixtures or journal rows survive rollback.
begin;
do $$
declare s jsonb; r jsonb; sid uuid; owner_id uuid; evidence jsonb;
begin
  select user_id into owner_id from public.sessions limit 1;
  assert owner_id is not null, 'test requires an existing account';
  insert into public.sessions(user_id,name,discipline,session_type,total_targets,own_score,winning_score)
  values(owner_id,'Repair transaction test','Compak Sporting','Competition',25,82,86) returning id into sid;
  select to_jsonb(x) into s from public.sessions x where id=sid;
  evidence:=jsonb_build_object('source_url','https://example.test/verified','source_sha256',repeat('a',64),'basis','synthetic fixture');
  r:=cpl_quality.repair_target_count(sid,'repair-test',s,100,evidence,true);
  assert r->>'status'='proposed';
  assert (select total_targets from public.sessions where id=sid)=25;
  r:=cpl_quality.repair_target_count(sid,'repair-test',s || '{"name":"stale"}',100,evidence,false);
  assert r->>'status'='changed_since_review';
  update public.sessions set notes='user_corrected_fields: totalTargets.' where id=sid;
  select to_jsonb(x) into s from public.sessions x where id=sid;
  r:=cpl_quality.repair_target_count(sid,'repair-test',s,100,evidence,false);
  assert r->>'status'='manual_override';
  update public.sessions set notes=null where id=sid;
  select to_jsonb(x) into s from public.sessions x where id=sid;
  r:=cpl_quality.repair_target_count(sid,'repair-test',s,100,evidence,false);
  assert r->>'status'='applied';
  r:=cpl_quality.repair_target_count(sid,'repair-test',s,100,evidence,false);
  assert r->>'status'='already_processed';
  update public.sessions set notes='new user correction' where id=sid;
  r:=cpl_quality.rollback_target_count(sid,'repair-test',false);
  assert r->>'status'='changed_since_repair';
  update public.sessions set notes=null where id=sid;
  r:=cpl_quality.rollback_target_count(sid,'repair-test',true);
  assert r->>'status'='rollback_proposed';
  r:=cpl_quality.rollback_target_count(sid,'repair-test',false);
  assert r->>'status'='rolled_back';
  assert (select total_targets from public.sessions where id=sid)=25;
  r:=cpl_quality.rollback_target_count(sid,'repair-test',false);
  assert r->>'status'='already_rolled_back';
  assert not has_schema_privilege('authenticated','cpl_quality','usage');
  assert not has_function_privilege('anon','cpl_quality.repair_target_count(uuid,text,jsonb,integer,jsonb,boolean)','execute');
end $$;
rollback;
