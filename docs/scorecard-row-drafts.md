# Per-shooter scorecard review drafts

Post-merge #356 review identified P1 thread `PRRT_kwDOSrG5Rc7E4OuN`: switching shooter rows restored the original OCR grid and lost manual corrections. A corrected miss could become an OCR hit again and remain eligible for save.

The generic import review now keeps the current immutable grid per candidate before changing selection, and restores that draft when returning. This retains hit/miss corrections, explicit unknowns, post-count changes and target-count changes independently for each shooter. Drafts are scoped to the current analyzed photo; choosing another photo or starting fresh analysis clears them. Existing analysis generation/cancellation and complete-review save validation remain in force.

Behavioral regressions execute the actual TSX selectors and target controls: corrected miss survives away/back, unknown remains unknown and keeps save blocked, setup changes survive, and a new photo cannot inherit another image's edits. The existing 41/50 endpoint, malformed-input, stale-analysis and retry tests also execute.

No migration, existing data repair or record deletion. These are in-page review drafts, not a claim of durable offline/reload persistence. What's new v18.12.26; social candidate for a future reliability roundup only, nothing published. Resolve the review thread only after validated deployment.
