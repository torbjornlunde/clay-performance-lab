-- Real RLS execution, no persisted fixtures and no hardcoded account IDs.
begin;
do $$
declare
  owner_id uuid;
  owned_ids uuid[];
  relation_name text;
  leaked boolean;
  visible_count integer;
begin
  select s.user_id into owner_id from public.sessions s
   join public.user_access_profiles p on p.user_id=s.user_id
   where p.access_status='approved' limit 1;
  if owner_id is null then raise exception 'An approved account with a session is required for this test'; end if;
  select array_agg(id) into owned_ids from public.sessions where user_id=owner_id;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  execute 'set local role authenticated';
  select count(*) into visible_count from public.sessions;
  if visible_count <> cardinality(owned_ids) then raise exception 'Owner session visibility mismatch'; end if;
  if exists(select 1 from public.sessions where user_id<>owner_id) then raise exception 'Foreign sessions exposed'; end if;
  foreach relation_name in array array['misses','session_courses','session_target_definitions','session_post_targets'] loop
    execute format('select exists(select 1 from public.%I where not (session_id=any($1)))',relation_name) into leaked using owned_ids;
    if leaked then raise exception 'Foreign detail rows exposed in %',relation_name; end if;
  end loop;
  execute 'reset role';
  perform set_config('request.jwt.claims','{}',true);
  perform set_config('request.jwt.claim.sub','',true);
  execute 'set local role anon';
  foreach relation_name in array array['sessions','misses','session_courses','session_target_definitions','session_post_targets'] loop
    begin
      execute format('select exists(select 1 from public.%I)',relation_name) into leaked;
    exception when insufficient_privilege then
      -- An anonymous caller cannot execute authenticated policy helpers.
      continue;
    end;
    if leaked then raise exception 'Anonymous read exposed %',relation_name; end if;
  end loop;
  execute 'reset role';
end $$;
rollback;
