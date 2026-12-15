-- Internal arbitrary-user profile synchronization is not a public RPC.
-- SECURITY DEFINER signup/admin/own-profile wrappers retain their owner privileges.
revoke execute on function public.sync_access_profile_for_user(uuid) from public, anon, authenticated;
grant execute on function public.sync_access_profile_for_user(uuid) to service_role;
