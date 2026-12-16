# Scorecard review integrity — December 16

## Actual production interaction

A synthetic paper card labelled QA/not a real result was uploaded through the real file chooser and analyzed by the deployed AI endpoint. Five posts of ten targets were correctly read as 10, 8, 9, 5 and 9 (41/50), with the expected nine miss positions. Changing one hit to unknown showed an unqualified 9/10 post heading. It was restored to its original hit after inspection. No Training Score Sheet or shooting record was saved from this synthetic test.

Actual ClayArena fetch for the Italian Compak World Championship returned 159/200 with eight series summing to 159, winner 197 and place 582. Attempted import paused on existing session `bccef5a1-6ab7-47ed-88a3-a488b81d1c0c` and required explicit separate-result acknowledgement; no duplicate was inserted. Dashboard still showed 62 competitions, all disciplines as the default trend scope and 29 training records drawn from its additional training models.

## Underlying corrections

The generic photo-import destination writes final numeric Training post scores. It now requires a nonempty, complete, uniquely numbered contiguous target review, with bounded post/target positions and any explicit expected total matching the grid. Unknowns remain visible, block final-score creation and never silently reuse an old printed OCR score. Both client and server validate; the server performs no insert before validation. The post headings show confirmed hits/misses and unknown count for incomplete reviews.

The source normalizer no longer converts null, blank, boolean or fractional printed totals into zero/truncated scores, nor uses a score as missing target length. Explicit zero and existing known-length total-only normalization are preserved. The generic detailed-review destination requires resolved marks; verified total-only results can still use the existing result-entry flows without fabricating positions.

Selecting another photo clears the previous review and cancels/invalidates old analysis. Multiple detected shooter rows require an explicit choice; neither client nor server silently defaults to the first. Failed authentication, network or JSON operations release analysis/save controls. The current review remains available after failed save. A synchronous save lock prevents parallel submissions in the page; this does not establish durable idempotency after an unknown remote commit outcome.

Behavioral tests execute the actual TSX controls and save endpoint with external I/O substituted: 41/50 overrides stale printed 50/50, unknowns/malformed/duplicate/missing positions reject before writes, explicit row choice, new-file invalidation, late analysis response, analysis/save rejection and retained review. Source null/zero/noninteger tests are included.

No migration and no real shooting-data repair. Native mobile/offline, real paper/photo variation and actual save/reconnect remain distinct release gates. What's new v17.12.26. Social: possible reliability roundup only, no publishing.
