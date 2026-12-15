# Internal profile RPC privacy correction

Audit date: 2026-12-15. The security-advisor review identified `sync_access_profile_for_user(uuid)` as executable by anonymous and authenticated API roles. Its SECURITY DEFINER body accepts an arbitrary account ID and returns a private `user_access_profiles` record. It is an internal helper, not an authorized user lookup endpoint. A rolled-back fixture account reproduced the anonymous return path without reading or changing a real account's profile.

## Applied correction

`20261215080722_restrict_internal_profile_rpc.sql` revokes direct EXECUTE from PUBLIC, anon and authenticated, and explicitly preserves service_role access. The deployed signup trigger, own-profile sync and admin wrapper remain SECURITY DEFINER functions whose owner can call the internal helper. Application code calls the own-profile wrapper and does not call the arbitrary-user helper directly. No tables, rows or profile values are changed by this migration.

The migration was applied to CPL and its filename aligned with the database migration history version. No manual Supabase action is required.

```sql
revoke execute on function public.sync_access_profile_for_user(uuid) from public, anon, authenticated;
grant execute on function public.sync_access_profile_for_user(uuid) to service_role;
```

## Executed database verification

`supabase/tests/access_profile_rpc_privacy.sql` ran successfully against the actual database. All fixtures and trigger side effects were rolled back. It verifies:

- anonymous and authenticated direct calls are denied;
- service-role maintenance access remains;
- inserting an Auth account still creates its access profile through the signup trigger;
- an authenticated account can sync only its own profile through the supported wrapper;
- an ordinary user cannot invoke the admin operation;
- an authorized admin can still sync/update a target account through the admin wrapper.

The export-owner and session-provenance tests also executed successfully earlier in this audit under real authenticated/anonymous roles, with no persisted fixtures. These tests establish database access-control behavior; they do not replace real email confirmation, password reset or login-browser tests.

The security advisor no longer lists this helper as executable by anon/authenticated. Other notices remain: mutable paths on 27 non-definer functions, seven anonymous-executable definer functions (admin/own-profile wrappers have authorization checks; trigger functions cannot be invoked as ordinary RPC), authenticated definer operations and disabled leaked-password protection. These require separate assessment; counts alone are not a vulnerability finding. No claim about historical access or misuse is made.

No What's new entry: internal permission hardening changes no normal shooter workflow. No promotional announcement is appropriate.
