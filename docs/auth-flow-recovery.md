# Account setup and recovery corrections

Production signup for the controlled release account returned an immediate session; the login page nevertheless always asked for email confirmation. It now follows the actual response: confirmation-required signup remains on login with an email instruction, while immediate-session signup enters the normal dashboard/profile/access gates. No confirmation setting, privileged role rule or beta-access control is changed. Sign-in without a session is not treated as success.

Sign-in, signup, recovery-mail requests and password update now release their submitting state on both returned errors and rejected SDK promises. Mode switches cannot change the request while it is running. The startup hook recovers from rejected session reads and uses an auth revision so a late initial lookup cannot override a newer sign-in/sign-out event.

Recovery preparation terminates on explicit query/fragment errors and failed code exchange rather than falling back to an unrelated persisted session. Missing/failed session lookup leaves the form blocked with an actionable message; rejected preparation stops the loading state. Submit independently checks the established session/loading state before calling updateUser.

Behavioral tests execute the actual TSX handlers and entry hook with only React state/router and Supabase I/O substituted. They cover immediate/confirmation signup, login/reset request failures, invalid/expired query and fragment links, failed code exchange with a stored session, missing sessions, password-update rejection/success, stale auth lookup and subscription cleanup. This is component-level behavioral verification, not a native phone or delivered-email UI end-to-end claim.

No database migration, authentication configuration change or real user password change. What's new v16.12.26. Social: possible future reliability roundup, no publishing.
