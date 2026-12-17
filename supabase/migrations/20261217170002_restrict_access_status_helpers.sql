-- Existing policies pass auth.uid(). A caller cannot inspect anyone else.
create or replace function public.has_approved_access(target_user_id uuid)
returns boolean language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null or target_user_id is distinct from auth.uid() then
    return false;
  end if;
  return exists (select 1 from public.user_access_profiles p
    where p.user_id = target_user_id and p.access_status = 'approved');
end;
$$;

revoke execute on function public.has_approved_access(uuid),
  public.is_access_admin(), public.sync_my_access_profile(),
  public.admin_update_user_access(uuid,text,text),
  public.admin_preapprove_beta_interest(uuid,text)
  from public, anon;
revoke execute on function public.handle_auth_user_access_profile(),
  public.ensure_own_user_shooting_ground()
  from public, anon, authenticated;
grant execute on function public.has_approved_access(uuid),
  public.is_access_admin(), public.sync_my_access_profile(),
  public.admin_update_user_access(uuid,text,text),
  public.admin_preapprove_beta_interest(uuid,text)
  to authenticated, service_role;
