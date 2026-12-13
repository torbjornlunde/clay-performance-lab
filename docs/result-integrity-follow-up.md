# Result integrity follow-up

Migration 20261211050950_result_integrity_metadata.sql is the exact SQL recovered from the applied database migration history. It is already applied; do not run it manually again. It adds explicit actual/test/demo provenance and separate import_log/import_metadata fields, plus validation of new or changed result bounds. Existing invalid legacy rows can still receive unrelated edits. Privileged journal-backed rollback remains possible, and additive columns do not invalidate earlier repair snapshots.

This change also fixes ordinary Leirduesti series inference: five ten-clay posts imply 50 possible targets, not 125. Fourteen such posts no longer imply 130. These remain medium-confidence inferences requiring review.

The wider v1 audit remains incomplete. UI support for provenance, separate import metadata, cross-method duplicate improvements and further target-exposure analysis must be restored and verified before they can be described as shipped. No new repair is made by this PR. The eight earlier source-verified corrections and PR #338 remain in place. One legacy invalid result remains under source verification.

Tests are recorded in the PR. No native Numbers compatibility claim is made. What's new v2.12.26 covers the parser and validation behavior. No social post: maintenance only. No unrelated features added.
