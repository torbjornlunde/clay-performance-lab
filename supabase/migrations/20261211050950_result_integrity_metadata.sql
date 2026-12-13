-- Preserve existing records; classify test/demo data only by explicit choice.
alter table public.sessions add column if not exists data_origin text not null default 'actual'
  check (data_origin in ('actual','test','demo'));
alter table public.sessions add column if not exists import_log text;
alter table public.sessions add column if not exists import_metadata jsonb not null default '{}'::jsonb
  check (jsonb_typeof(import_metadata)='object');
comment on column public.sessions.data_origin is 'Explicit provenance. Test/demo sessions remain stored and exported but are excluded from statistical measurements.';
comment on column public.sessions.import_log is 'Technical import evidence, separate from user notes. Existing mixed legacy notes are preserved unchanged.';

-- Validate new/changed scores without preventing unrelated edits to legacy errors.
create function public.validate_session_result_bounds()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if TG_OP='UPDATE' and row(new.own_score,new.calculated_score,new.total_targets,new.winning_score)
      is not distinct from row(old.own_score,old.calculated_score,old.total_targets,old.winning_score) then return new; end if;
  -- Only privileged, journal-backed restoration may reintroduce a legacy value.
  if TG_OP='UPDATE' and current_user in ('postgres','service_role') then
    if exists(select 1 from cpl_quality.result_repairs r where r.session_id=new.id and r.rolled_back_at is null
      and (r.before_row->>'total_targets')::integer is not distinct from new.total_targets
      and (r.after_row->>'total_targets')::integer is not distinct from old.total_targets) then return new; end if;
  end if;
  if new.total_targets is not null and new.total_targets<=0 then raise check_violation using message='Target count must be positive.'; end if;
  if new.own_score<0 or new.calculated_score<0 or new.winning_score<0 then raise check_violation using message='Scores cannot be negative.'; end if;
  if new.own_score>new.total_targets or new.calculated_score>new.total_targets or new.winning_score>new.total_targets then
    raise check_violation using message='A score exceeds the target count. Review the source and competition format.';
  end if;
  return new;
end $$;
revoke all on function public.validate_session_result_bounds() from public,anon,authenticated;
create trigger sessions_validate_result_bounds before insert or update of own_score,calculated_score,total_targets,winning_score
  on public.sessions for each row execute function public.validate_session_result_bounds();

-- Additive columns do not invalidate original snapshots; old field edits still block rollback.
create or replace function cpl_quality.rollback_target_count(p_session_id uuid,p_rule_key text,p_dry_run boolean default true)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare current_row jsonb; journal cpl_quality.result_repairs%rowtype;
begin
  select to_jsonb(s) into current_row from public.sessions s where s.id=p_session_id for update;
  select * into journal from cpl_quality.result_repairs where session_id=p_session_id and rule_key=p_rule_key for update;
  if not found then return jsonb_build_object('status','no_journal'); end if;
  if journal.rolled_back_at is not null then return jsonb_build_object('status','already_rolled_back'); end if;
  if current_row is null or not (current_row @> journal.after_row) then return jsonb_build_object('status','changed_since_repair'); end if;
  if p_dry_run then return jsonb_build_object('status','rollback_proposed'); end if;
  update public.sessions set total_targets=(journal.before_row->>'total_targets')::integer where id=p_session_id;
  update cpl_quality.result_repairs set rolled_back_at=now() where session_id=p_session_id and rule_key=p_rule_key;
  return jsonb_build_object('status','rolled_back');
end $$;

create or replace function cpl_quality.repair_target_count(
  p_session_id uuid, p_rule_key text, p_expected_row jsonb,
  p_total integer, p_evidence jsonb, p_dry_run boolean default true
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare current_row jsonb; repaired_row jsonb;
begin
  select to_jsonb(s) into current_row from public.sessions s where s.id=p_session_id for update;
  if current_row is null then return jsonb_build_object('status','missing'); end if;
  if exists(select 1 from cpl_quality.result_repairs where session_id=p_session_id and rule_key=p_rule_key) then
    return jsonb_build_object('status','already_processed');
  end if;
  if current_row is distinct from p_expected_row then return jsonb_build_object('status','changed_since_review'); end if;
  if p_rule_key is null or length(p_rule_key)<5 or p_total is null or p_total<=0
    or p_evidence->>'source_url' is null
    or coalesce(p_evidence->>'source_sha256','') !~ '^[a-f0-9]{64}$'
    or coalesce(p_evidence->>'basis','')='' then raise exception 'Verified source evidence and a positive target count are required'; end if;
  if coalesce(current_row->'import_metadata'->'correctedFields','[]'::jsonb) ? 'totalTargets' or coalesce(current_row->>'notes','') ~* 'user_corrected_fields:[^.]*totalTargets' then
    return jsonb_build_object('status','manual_override');
  end if;
  if (current_row->>'own_score')::integer > p_total or (current_row->>'winning_score')::integer > p_total then
    return jsonb_build_object('status','conflicting_scores');
  end if;
  if (current_row->>'total_targets')::integer = p_total then return jsonb_build_object('status','no_change'); end if;
  if p_dry_run then return jsonb_build_object('status','proposed','before',current_row->'total_targets','after',p_total); end if;
  update public.sessions s set total_targets=p_total where s.id=p_session_id returning to_jsonb(s) into repaired_row;
  insert into cpl_quality.result_repairs(session_id,rule_key,before_row,after_row,evidence)
  values(p_session_id,p_rule_key,current_row,repaired_row,p_evidence);
  return jsonb_build_object('status','applied','session_id',p_session_id);
end $$;
