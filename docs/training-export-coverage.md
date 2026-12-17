# Training data coverage in XLSX

The real owner history contained 12 unconverted simple practice logs, 14 owned Training score sheets and three detailed Training Session records. The previous export included only the last group. This explains the apparent 3-versus-29 difference; the original 65 Session / 62 Competition / 3 Training regression fixture remains valid for its own table scope.

The actual export now appends six structured worksheets: Practice logs, Score sheets, Sheet shooters, Sheet scores, Sheet targets and Scorecard imports. Stable sheet/shooter/record IDs preserve relations; practice upgrades retain their linked detailed Session IDs. Typed dates, numeric zero, unknown-score blanks, percentages, programme/equipment snapshots, source types and user notes are retained. Summary scope rows distinguish Session statistics, simple logs and owned score-sheet records without adding one event twice to the core Session counts. Planned programme target totals are explicitly labelled planned; they are not asserted as shots fired.

The authenticated export reader selects practice logs, sheet parents and import receipts by explicit owner ID, pages every table and batches child queries by at most 100 owned parents. Shared read permission alone does not export someone else's sheet or private notes. Only owned-sheet children with a matching shooter-to-parent relation reach the file. Incomplete own child relations are listed in Export checks without revealing a foreign shooter reference. Failure aborts before emitting any partial file.

Very long notes/snapshots are preserved in Long text parts linked by worksheet, row and column. Parts stay below the cell-size boundary without splitting UTF-16 surrogate pairs; no text is silently truncated. The original six-sheet builder input remains supported for baseline fixtures; the app's expanded export always supplies all six additional datasets, including empty arrays.

Tests cover actual workbook cell values/types, unknown vs zero, international text, long-text reconstruction, foreign/orphan filtering, 501-row pagination, 101-parent batching, ownership predicates and failed/unauthenticated exports. A live ordinary QA API export read the retained isolated sheet and produced 12 valid XLSX sheets with five post scores, 50 target marks, one receipt and the current corrected total 40; no foreign Session data was included.

No migration or existing-data changes. This remains a shooting/training export with explicitly owned score sheets; it does not claim a full private-notes/equipment account backup or native Apple Numbers field verification. What's new v20.12.26. Social: future reliability roundup candidate only, no publishing.

## Post-level evidence (v24.12.26)

A production aggregate check found 176 of 378 score rows had zero and no individual marks. Zero is also used to initialize a post. The previous percentage formula reported 0% for all of them, and treated a partially filled post as finished.

Performance volume and export now use the same programme and post evidence checks. On Sheet scores, Stored score retains the raw value. Coverage identifies complete, blank, partial and invalid posts. Recorded targets reports a known minimum when present. Recorded score and Hit % are filled only for a consistent complete post, including an explicitly recorded all-miss post. Valid positive legacy totals with matching programme lengths remain supported. A stale total never fills gaps in individual marks. No underlying scores were changed.

ExcelJS round-trip coverage includes all-miss, blank, positive legacy, partial, contradictory and missing-programme cases. Existing foreign-relation filtering precedes any per-post grouping. The change is suitable for a future data-quality roundup after production verification.
