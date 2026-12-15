# Privileged identity guard — 2026-12-15

Production signup returned an immediate authenticated session for the controlled release QA account: email confirmation is currently disabled. An email claim therefore cannot establish ownership of a reserved address. Rolled-back SQL fixtures reproduced the previous automatic owner assignment; no owner fixture or real-data edits were retained.

Migration `20261215091824_guard_privileged_auth_identities.sql` is applied. It changes five authorization functions: approved persisted profile roles authorize admin access; email/name preapproval grants ordinary user access only; signup metadata cannot grant privileges; own-profile synchronization preserves existing approved owner/admin roles; only an authorized explicit role assignment can promote a newly registered account. Existing owner downgrade and last-owner protections remain. Replacing function bodies preserves the restricted internal helper ACL from the previous privacy migration.

The admin UI now preserves actual profile roles on ordinary approval, rather than deriving an owner role from the address. Invitation roles are labelled requested roles requiring separate assignment. No table columns, existing profile roles or shooting records were changed. The migration and full SQL are committed in the repository; no manual SQL action is required.

Verification: `supabase/tests/privileged_identity_guard.sql` passed against production in a rolled-back transaction using actual authenticated roles. It checks unused reserved-email claims, privileged invitations, forged signup metadata, own sync, existing owner access, ordinary approval, explicit promotion, preservation of all real privileged profiles, and internal helper EXECUTE denial. Client helper regression covers reserved addresses across all role/status combinations.

Email confirmation and complete recovery/lifecycle testing remain release gates. This fix does not claim that enabling confirmation alone establishes safe privilege assignment. Confirmations need legitimate Auth configuration access; no management credentials were extracted or server config bypassed. No evidence about historical misuse is asserted.

No What's new entry or social-media candidate: internal authorization/admin-only maintenance.
