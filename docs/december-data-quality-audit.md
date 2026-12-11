# December 11 data-quality audit — work in progress

Not a v1 sign-off. No production rows have been modified, and no repair migration has been applied.

## Evidence

Original SpreadsheetML export: SHA-256 2d113ee7dcb98f05c49c8ddb5e20f2f0841f315426010631b2b3b3842bf57340.
An anonymized 65-session numeric fixture reproduces 62 competitions, 3 training sessions, annual counts 21/16/25 and the supplied mean performance percentages within 0.000001 percentage points.
A read-only production scan found 377 sessions, 372 competitions, two rows outside score bounds and seven unknown event lengths.
Public source pages were fetched for the named events. The Romjuls page explicitly states 100 skudd. The XXL page has three series summing to 72 for the shooter and 73 for the winner; 75 is inferred from the series structure, not independently certified event regulations. Do not treat all proposed lengths as confirmed.

## Implemented in this branch

- Stop using the winner as unknown event length in shared ingestion and pasted-link imports.
- Strip placement before the shooter name from parsed series; reject standalone score numbers as event-length evidence.
- Require exact series sums for length inference; preserve a contradictory final score for validation instead of choosing a smaller series.
- Propagate medium-confidence series inference through candidate classification.
- Preserve explicit zero series from ClayArena and flag completion ambiguity.
- Genuine XLSX generation, all six existing sheets, stable session relationships, numeric cells, column widths and frozen headers. Paginate owner-scoped export reads rather than silently stop at the API row cap.
- Include imported competitions in counts. Do not infer export scores from incomplete misses.
- Session analysis distinguishes final-score-derived misses, registered missed clays and complete/partial/unknown/inconsistent logging. Unknown score remains null.

## Remaining required work

- Verify all six proposed corrections against event format and correct result-list identity; distinguish finals and shoot-offs.
- Implement and test audited, idempotent repair/rollback with manual-override protection before production corrections.
- Finish the common metrics engine across all views; structured source metadata and technical/user note separation; XLSX native date and percent formatting.
- Complete Lab Insights exposure-denominator and representativeness changes across the full pipeline, not only deterministic session analysis.
- Confirm test/demo exclusion and model field relevance; complete privacy, large-dataset and RLS tests.
- Authenticated browser access succeeded after secure sign-in. Dashboard and Performance were inspected; production showed 62 results versus 61 activity records because URL-only grouping suppressed a distinct session. ID-only counting is now covered by tests. Full import/save/export interaction tests remain pending. Native Numbers/Excel/Sheets compatibility has not been tested.
- Full regression suite must be rerun after the final analysis changes. Earlier broad run exposed the expected Session ID column test change, subsequently updated.

What's new entry v1.12.26 is provisional until shipped. No social post is part of this work.
