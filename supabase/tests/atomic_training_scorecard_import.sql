-- Runs on the actual database with real roles; every fixture is rolled back.
begin;
do $$
declare
  u1 uuid; u2 uuid; p jsonb; changed jsonb; a jsonb; b jsonb; sid uuid;
  k text := repeat('a',64); rollback_key text := repeat('b',64);
  before_sheets integer;
begin
  select user_id into u1 from public.user_access_profiles where access_status='approved' limit 1;
  select user_id into u2 from public.user_access_profiles where access_status='approved' and user_id<>u1 limit 1;
  assert u1 is not null and u2 is not null,'Two approved fixture principals required';
  select jsonb_build_object('date','2026-12-16','discipline','Leirduesti','location','CPL transaction fixture','shooterName','Synthetic fixture',
    'grid',jsonb_agg(jsonb_build_object('postNumber',post,'targetNumber',target,'result',case when target<= (array[10,8,9,5,9])[post] then 'hit' else 'miss' end) order by post,target))
    into p from generate_series(1,5) post cross join generate_series(1,10) target;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',u1,'role','authenticated')::text,true);
  perform set_config('request.jwt.claim.sub',u1::text,true);
  execute 'set local role authenticated';
  a := public.import_reviewed_training_scorecard(k,p); sid := (a->>'scoreSheetId')::uuid;
  assert not (a->>'alreadyImported')::boolean;
  assert (select total_score=41 from public.training_score_sheet_shooters where score_sheet_id=sid);
  assert (select count(*)=5 and sum(score)=41 and sum(max_score)=50 from public.training_score_sheet_scores where score_sheet_id=sid);
  assert (select count(*)=50 and count(*) filter(where result='miss')=9 from public.training_score_sheet_target_results where score_sheet_id=sid);
  b := public.import_reviewed_training_scorecard(k,p);
  assert b->>'scoreSheetId'=sid::text and (b->>'alreadyImported')::boolean and not (b->>'reviewChanged')::boolean;
  -- A later manual correction is never reverted by retrying the source import.
  update public.training_score_sheet_scores set score=9 where score_sheet_id=sid and post_number=1;
  perform public.import_reviewed_training_scorecard(k,p);
  assert (select score=9 from public.training_score_sheet_scores where score_sheet_id=sid and post_number=1);
  changed := jsonb_set(p,'{grid,0,result}','"miss"');
  b := public.import_reviewed_training_scorecard(k,changed);
  assert (b->>'reviewChanged')::boolean and b->>'scoreSheetId'=sid::text;
  assert (select count(*)=1 from public.training_scorecard_import_receipts where import_key=k);
  begin
    perform public.import_reviewed_training_scorecard(repeat('c',64),jsonb_set(p,'{grid,0,result}','"unknown"'));
    raise exception 'invalid review unexpectedly accepted';
  exception when invalid_parameter_value then null;
  end;
  assert not exists(select 1 from public.training_scorecard_import_receipts where import_key=repeat('c',64));
  begin
    perform public.import_reviewed_training_scorecard(repeat('c',64),jsonb_set(p,'{grid,0,targetNumber}','2'));
    raise exception 'duplicate target unexpectedly accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.import_reviewed_training_scorecard(repeat('c',64),jsonb_set(p,'{grid,0,postNumber}','1000000'));
    raise exception 'unbounded post unexpectedly accepted';
  exception when invalid_parameter_value then null;
  end;
  select count(*) into before_sheets from public.training_score_sheets;
  begin
    perform public.import_reviewed_training_scorecard(rollback_key,p);
    raise exception using errcode='ZX001',message='Force caller transaction rollback';
  exception when sqlstate 'ZX001' then null;
  end;
  assert not exists(select 1 from public.training_scorecard_import_receipts where import_key=rollback_key);
  assert (select count(*)=before_sheets from public.training_score_sheets),'All writes roll back together';
  execute 'reset role';
  perform set_config('request.jwt.claims',jsonb_build_object('sub',u2,'role','authenticated')::text,true);
  perform set_config('request.jwt.claim.sub',u2::text,true);
  execute 'set local role authenticated';
  assert not exists(select 1 from public.training_scorecard_import_receipts where score_sheet_id=sid),'Foreign import receipt private';
  assert not exists(select 1 from public.training_score_sheets where id=sid),'Foreign sheet private';
  b := public.import_reviewed_training_scorecard(k,p);
  assert b->>'scoreSheetId'<>sid::text and not (b->>'alreadyImported')::boolean,'Identity is owner scoped';
  begin
    insert into public.training_scorecard_import_receipts(owner_user_id,import_key,score_sheet_id,request_hash)
      values(u2,repeat('d',64),(b->>'scoreSheetId')::uuid,'forged');
    raise exception 'receipt write unexpectedly accepted';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims','{"role":"anon"}',true);
  perform set_config('request.jwt.claim.sub','',true);
  execute 'set local role anon';
  begin
    perform public.import_reviewed_training_scorecard(k,p);
    raise exception 'anonymous import unexpectedly accepted';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
end $$;
rollback;
