# Atomic Training photo import

The generic Training photo destination previously made four separate database writes and deleted the newly created sheet after some failures. A response lost after commit could lead to a second sheet on retry. It now calls one authenticated transaction for the sheet, shooter, post scores, individual target marks and a private import receipt. No existing shooting data is deleted or rewritten.

The owner-scoped source key is a deterministic SHA-256 of the uploaded-byte fingerprint and normalized candidate ID. It survives repeated requests and fresh analysis of the same bytes/row. It is a retry identity, not a credential, person identity or proof that OCR was correct. Different byte encodings/crops or reordered source rows are not promised semantic duplicate matches. Old imports without receipts are not retroactively guessed or modified.

The transaction validates complete contiguous unique bounded positions again, derives all numeric scores directly from reviewed marks and serializes simultaneous retries for the same owner/key using a transaction advisory lock. An identical replay returns the original sheet; changed reviewed values return a conflict and the existing sheet link. Later manual corrections are preserved. Receipt reads are owner-only; direct client receipt writes and anonymous RPC execution are revoked. The RPC requires approved access and accepts no caller-supplied owner.

Applied migration: `supabase/migrations/20261216185336_atomic_training_scorecard_import.sql`. Complete SQL is in that immutable file. No manual Supabase action is required. The new table is `training_scorecard_import_receipts` (owner, source key, sheet relation, request hash and timestamp); shooting tables gain no fields. It is a retry journal, not a photographic archive.

Actual database transaction tests use authenticated/anonymous roles and roll back every fixture. They cover 41/50, five post scores, 50 target marks/nine misses, identical retry, changed review conflict, manual correction protection, missing/duplicate/unbounded targets, atomic caller rollback, owner isolation, direct receipt-write denial and anonymous execution denial. Behavioral endpoint/UI tests verify stable keys, canonical ordering, one RPC, conflict handling and retained reviewed grids. Full browser/offline/reload field behavior remains a separate release gate.

What's new v19.12.26; possible future reliability roundup, no publishing. No v1 signoff.

## Actual HTTPS/RPC concurrency check

The existing isolated release QA account (ordinary approved user, `cpl_release_qa` metadata) submitted four simultaneous HTTPS RPC requests. Exactly one sheet and one receipt were created; all responses returned the same sheet and three were replays. It held post scores 10/8/9/5/9, 50 individual marks and nine misses. A controlled correction changed the first target to miss, first post to nine and shooter total to 40; replay of the original request preserved 40. A changed source review returned the existing-sheet conflict, and a real foreign Session lookup returned no rows.

Retained synthetic QA sheet: `2e824314-0b05-4d0e-8b55-91b47faebc6d`. It belongs only to the dedicated QA account and has an explicit QA title/shooter. It is retained, not deleted, and does not belong to the product owner's shooting history. This is real transaction/API evidence; production app-route and browser/reconnect verification remain separate checks.

The old scorecard source-text tests initially expected independent inserts/cleanup. They were replaced with the atomic contract and no-delete assertions; the focused endpoint test retains shooter/venue metadata checks and the actual database suite verifies the corresponding stored totals/relations. The full focused suite passes after the update.
