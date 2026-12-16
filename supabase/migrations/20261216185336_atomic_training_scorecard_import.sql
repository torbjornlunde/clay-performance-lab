-- New imports only. No existing shooting records are rewritten or deleted.
create table public.training_scorecard_import_receipts (
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  import_key text not null check (import_key ~ '^[a-f0-9]{64}$'),
  score_sheet_id uuid not null references public.training_score_sheets(id) on delete cascade,
  request_hash text not null,
  created_at timestamptz not null default now(),
  primary key (owner_user_id, import_key)
);
alter table public.training_scorecard_import_receipts enable row level security;
revoke all on public.training_scorecard_import_receipts from public, anon, authenticated;
grant select on public.training_scorecard_import_receipts to authenticated;
grant all on public.training_scorecard_import_receipts to service_role;
create policy training_scorecard_receipts_read_own on public.training_scorecard_import_receipts
  for select to authenticated using ((select auth.uid()) = owner_user_id);

create function public.import_reviewed_training_scorecard(p_import_key text, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_user uuid := auth.uid();
  v_grid jsonb;
  v_cell jsonb;
  v_post integer;
  v_target integer;
  v_posts integer := 0;
  v_total integer;
  v_unique integer;
  v_counts integer[] := array_fill(0, array[100]);
  v_max_targets integer[] := array_fill(0, array[100]);
  v_hits integer[] := array_fill(0, array[100]);
  v_max integer := 0;
  v_score integer := 0;
  v_expected jsonb;
  v_sheet uuid;
  v_shooter uuid;
  v_hash text;
  v_existing public.training_scorecard_import_receipts%rowtype;
begin
  if v_user is null or not public.has_approved_access(v_user) then
    raise exception using errcode='42501', message='Approved sign-in required';
  end if;
  if p_import_key is null or p_import_key !~ '^[a-f0-9]{64}$'
     or jsonb_typeof(p_payload) is distinct from 'object' then
    raise exception using errcode='22023', message='Invalid import identity or payload';
  end if;
  if coalesce(btrim(p_payload->>'discipline'),'')='' or coalesce(btrim(p_payload->>'shooterName'),'')=''
     or coalesce(p_payload->>'date','') !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception using errcode='22023', message='Missing scorecard metadata';
  end if;
  v_grid := p_payload->'grid';
  if jsonb_typeof(v_grid) is distinct from 'array' then
    raise exception using errcode='22023', message='Review targets before saving';
  end if;
  v_total := jsonb_array_length(v_grid);
  if v_total < 1 or v_total > 10000 then
    raise exception using errcode='22023', message='Invalid target count';
  end if;
  for v_cell in select value from jsonb_array_elements(v_grid) loop
    if jsonb_typeof(v_cell->'postNumber') is distinct from 'number'
       or jsonb_typeof(v_cell->'targetNumber') is distinct from 'number'
       or coalesce(v_cell->>'postNumber','') !~ '^[1-9][0-9]{0,2}$'
       or coalesce(v_cell->>'targetNumber','') !~ '^[1-9][0-9]{0,2}$'
       or coalesce(v_cell->>'result','') not in ('hit','miss') then
      raise exception using errcode='22023', message='Incomplete target review';
    end if;
    v_post := (v_cell->>'postNumber')::integer;
    v_target := (v_cell->>'targetNumber')::integer;
    if v_post > 100 or v_target > 100 then
      raise exception using errcode='22023', message='Invalid target position';
    end if;
    v_posts := greatest(v_posts, v_post);
    v_counts[v_post] := v_counts[v_post] + 1;
    v_max_targets[v_post] := greatest(v_max_targets[v_post], v_target);
    if v_cell->>'result'='hit' then v_hits[v_post] := v_hits[v_post] + 1; end if;
  end loop;
  select count(distinct ((value->>'postNumber') || ':' || (value->>'targetNumber'))) into v_unique
    from jsonb_array_elements(v_grid);
  if v_unique <> v_total then raise exception using errcode='22023', message='Duplicate target positions'; end if;
  for v_post in 1..v_posts loop
    if v_counts[v_post]=0 or v_counts[v_post]<>v_max_targets[v_post] then
      raise exception using errcode='22023', message='Missing post or target positions';
    end if;
    v_max := greatest(v_max,v_counts[v_post]);
    v_score := v_score + v_hits[v_post];
  end loop;
  select jsonb_agg(v_counts[n] order by n) into v_expected from generate_series(1,v_posts) n;
  v_hash := encode(sha256(convert_to(p_payload::text,'UTF8')),'hex');
  -- Serialize concurrent retries for this owner/source, within this transaction.
  perform pg_advisory_xact_lock(hashtextextended(v_user::text || ':' || p_import_key,0));
  select * into v_existing from public.training_scorecard_import_receipts
    where owner_user_id=v_user and import_key=p_import_key;
  if found then
    if not exists(select 1 from public.training_score_sheets where id=v_existing.score_sheet_id and owner_user_id=v_user) then
      raise exception using errcode='42501', message='Imported score sheet unavailable';
    end if;
    return jsonb_build_object('scoreSheetId',v_existing.score_sheet_id,'alreadyImported',true,
      'reviewChanged',v_existing.request_hash<>v_hash,'targetResultsInserted',0);
  end if;
  v_sheet := gen_random_uuid(); v_shooter := gen_random_uuid();
  insert into public.training_score_sheets(id,owner_user_id,title,session_date,location,discipline,session_type,number_of_posts,targets_per_post,total_targets,expected_targets_by_post)
  values(v_sheet,v_user,case when nullif(btrim(p_payload->>'location'),'') is null then 'Imported scorecard' else 'Imported scorecard · ' || btrim(p_payload->>'location') end,
    (p_payload->>'date')::date,nullif(btrim(p_payload->>'location'),''),btrim(p_payload->>'discipline'),'training',v_posts,v_max,v_total,v_expected);
  insert into public.training_score_sheet_shooters(id,score_sheet_id,shooter_name,display_order,total_score)
    values(v_shooter,v_sheet,btrim(p_payload->>'shooterName'),0,v_score);
  insert into public.training_score_sheet_scores(score_sheet_id,shooter_id,post_number,score,max_score)
    select v_sheet,v_shooter,n,v_hits[n],v_counts[n] from generate_series(1,v_posts) n;
  insert into public.training_score_sheet_target_results(score_sheet_id,shooter_id,post_number,target_number,result)
    select v_sheet,v_shooter,(value->>'postNumber')::integer,(value->>'targetNumber')::integer,value->>'result' from jsonb_array_elements(v_grid);
  insert into public.training_scorecard_import_receipts(owner_user_id,import_key,score_sheet_id,request_hash)
    values(v_user,p_import_key,v_sheet,v_hash);
  return jsonb_build_object('scoreSheetId',v_sheet,'alreadyImported',false,'reviewChanged',false,'targetResultsInserted',v_total);
end;
$$;
revoke all on function public.import_reviewed_training_scorecard(text,jsonb) from public,anon;
grant execute on function public.import_reviewed_training_scorecard(text,jsonb) to authenticated;
