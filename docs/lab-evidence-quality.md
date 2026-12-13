# Lab evidence quality — December 2026

Target-type failure rates require complete, uniquely mapped target positions, known types, a reconciled miss log and a complete reviewed scorecard matching the current score. A programmed target definition alone does not establish an observed exposure. Unsupported denominators and rates remain null. Known counts remain counts, without naming a weakness from raw frequency. A pair miss expands to two clays; shot order and physical presentation position are separate. Each clay retains its own cause, including unknown causes.

Lab and Coach brief load every owned session through stable, paginated queries and child records in batches of 100 session IDs. Query errors abort report loading instead of returning partial evidence. The Lab default remains 12 months. Training/competition gaps and endpoint hit-rate trends require the same discipline, programme length and recorded format. Current manual scores take precedence over older scorecard summaries in period evidence. Broader diagnostic confidence requires representative complete logs, sufficiently documented causes and reviewed target exposure.

## Additional source-confirmed repairs

The private repair journal now contains 12 target-count repairs. No other session fields changed, no rows were deleted, and original snapshots remain available for conflict-aware rollback. Three additional rows previously had no target count: two Ranastien overall-list 57980 records now have 300, and one NM FITASC overall-list 61514 record has 150. Programme and overall-list identity were checked together, so day lists were not assigned an overall length. Missing scores remain unknown. The repeatable dry run is `scripts/december-additional-length-repairs-dry-run.sql`; the existing audited repair function handles apply/rollback and protects manual corrections.

Source programme hashes are in that script. Overall-list SHA-256 values: Ranastien `36688a1e4fb1a73bcaf1cdcf6b6811d8d883104fdc95e5632c74d68761f1bc4d`; NM FITASC `5766aa28c8aa585cdb18c1cbe7123bcd2e0670efb7ab1a729a39039b2b00dbe4`. Re-running after repair produced zero candidates.

Three sessions still lack confirmed lengths and source URLs. Titles alone do not justify assigning 200 clays. These remain unknown pending unambiguous original evidence.

## Validation

Regression cases cover unequal exposure denominators, incomplete logs, unknown characteristics, duplicate positions, pair expansion, reversed order, per-clay causes, stale reviewed scores, incomparable formats, more than 1,000 rows, batched queries and load failure. Original December fixture assertions remain in the audit suite. Production browser verification and full-suite/build results must be added before release.

This phase does not constitute version 1.0 signoff. Cross-provider/manual duplicate handling, the older standalone miss-analysis path, remaining ambiguous records and device-specific spreadsheet field testing still require review.
