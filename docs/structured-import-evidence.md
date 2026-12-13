# Separate source evidence and user notes

New Leirdue.net and ClayArena saves write technical text to existing import_log and structured values to import_metadata. Notes is reserved for the user's own text. Existing mixed legacy notes are not rewritten, split heuristically or deleted. Readers of import details, duplicate checks, source refresh and XLSX use import_log with a legacy notes fallback. XLSX retains Notes plus separate technical log and structured metadata columns.

Leirdue source identity uses event/list, shooter, date and discipline rather than score; manual score corrections do not change that identity. The existing provider/identity unique index remains the race guard. Saved original parser values, reviewed series, corrected field names and confidence remain traceable. New-import user notes are editable independently of source evidence.

Manual edits retain prior correctedFields and add fields that differ from the saved imported values. Source refresh marks protected fields review-only; PATCH checks the current protection again, so an older stored safe flag cannot overwrite a later manual protection. Existing snapshot conflict checks and explicit selection remain in place. This does not yet complete the broader cross-provider duplicate audit.

The session overview now uses recorded totals and validated scores, rather than inferring scores from partial miss logs or substituting a default course structure for unknown totals. Calculated misses and individually logged missed clays are distinct, and coverage is complete/partial/unknown/inconsistent. This addresses the actual browser finding of a 20/25 result appearing with an unqualified Misses 0 metric.

Existing import_log/import_metadata columns from migration 20261211050950 are reused; no SQL action or migration required. No rows deleted or repaired by this change. What's new v4.12.26. Social candidate for a later reliability roundup only after rollout; no post prepared. No unrelated features added. Wider v1 analysis/exposure and duplicate work remains.
