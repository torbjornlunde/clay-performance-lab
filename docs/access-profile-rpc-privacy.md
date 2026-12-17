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

## 2026-12-17 follow-up

Review of the remaining seven anonymous EXECUTE grants found that the approval predicate accepted an arbitrary account ID. All deployed policy calls and app functions use the signed-in identity. The helper now returns false for a missing identity, a NULL target or another account. The existing admin and profile operations retain their authenticated grants and authorization checks. Signup and shooting-ground trigger functions remain internal. Public beta interest submission uses the server's existing service client.

Applied `20261217170002_restrict_access_status_helpers.sql`. The security advisor no longer reports any anonymous-executable definer functions. Authenticated operations, mutable-path warnings and the password protection setting still require assessment. No account status, session or role was changed by the migration.

Real transaction checks passed for access status privacy, internal profile RPC privacy, privileged identities, session provenance and export isolation. Role fixtures rolled back. Administrative fixture setup selects an approved subject directly before switching roles. Anonymous export denial can now be an explicit insufficient-privilege response or zero rows. The shared cache regression uses the separate prefix projection follow-up.

No user-visible release note or social announcement. This narrows internal permissions without changing normal account workflows.
