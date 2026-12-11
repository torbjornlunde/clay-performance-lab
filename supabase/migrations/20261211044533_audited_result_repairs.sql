-- Administrative repair journal; deliberately outside the exposed public schema.
create schema cpl_quality;
revoke all on schema cpl_quality from public, anon, authenticated;
grant usage on schema cpl_quality to service_role;
create table cpl_quality.result_repairs (
  session_id uuid not null,
  rule_key text not null,
  before_row jsonb not null,
  after_row jsonb not null,
  evidence jsonb not null,
  applied_at timestamptz not null default now(),
  rolled_back_at timestamptz,
  primary key(session_id, rule_key)
);
alter table cpl_quality.result_repairs enable row level security;
revoke all on cpl_quality.result_repairs from public, anon, authenticated;
grant select, insert, update on cpl_quality.result_repairs to service_role;

create function cpl_quality.repair_target_count(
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
  if coalesce(current_row->>'notes','') ~* 'user_corrected_fields:[^.]*totalTargets' then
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

create function cpl_quality.rollback_target_count(p_session_id uuid,p_rule_key text,p_dry_run boolean default true)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare current_row jsonb; journal cpl_quality.result_repairs%rowtype;
begin
  select to_jsonb(s) into current_row from public.sessions s where s.id=p_session_id for update;
  select * into journal from cpl_quality.result_repairs where session_id=p_session_id and rule_key=p_rule_key for update;
  if not found then return jsonb_build_object('status','no_journal'); end if;
  if journal.rolled_back_at is not null then return jsonb_build_object('status','already_rolled_back'); end if;
  if current_row is distinct from journal.after_row then return jsonb_build_object('status','changed_since_repair'); end if;
  if p_dry_run then return jsonb_build_object('status','rollback_proposed'); end if;
  update public.sessions set total_targets=(journal.before_row->>'total_targets')::integer where id=p_session_id;
  update cpl_quality.result_repairs set rolled_back_at=now() where session_id=p_session_id and rule_key=p_rule_key;
  return jsonb_build_object('status','rolled_back');
end $$;
revoke all on all functions in schema cpl_quality from public,anon,authenticated;
grant execute on all functions in schema cpl_quality to service_role;
