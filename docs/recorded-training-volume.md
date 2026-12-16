# Personal recorded training volume

## Confirmed defect

Performance previously converted each accessible Training score sheet's `total_targets` directly into personal targets fired. That field describes the programme, including blank drafts and other participants' sheets. Zero post-score rows are also persisted by creation/save, so their existence does not establish shooting.

## Corrected definition

- Simple practice logs retain their explicit valid `targets_fired`; unknown hits stay unknown. Invalid hits/target combinations do not contribute.
- Detailed Training Sessions require a valid recorded result and target count; Test/Demo Sessions remain excluded. An incomplete miss log cannot establish a result.
- A sheet needs one participant explicitly linked to the current user, or one exact normalized profile-name match on an owned sheet with no different linked identity. Shared-sheet name matching, sole-participant guessing, fuzzy matches and ambiguous identities do not qualify.
- Count valid distinct recorded hit/miss positions, including explicitly recorded all-miss posts. Unknown or conflicting positions do not become misses or hits. Partial target marks never fill the rest of a programme.
- Preserve the score-sheet editor's existing positive legacy post-total convention, with a validated explicit post maximum. Zero without marks remains ambiguous because blank posts are stored as zero.
- Reject contradictory programme lengths and post totals. Valid individual marks can still contribute a recorded minimum while the sheet is flagged for review.
- Present recorded targets and record counts, with complete/partial/blank/unattributed/invalid coverage. History is retained, not deleted. Partial records suppress the existing volume-based rhythm suggestions.

Reads use stable pagination and bounded parent batches for sheets, participant rows, post totals and target marks. Query/profile failures produce an error, never a partial personal total. No schema change or historical data mutation is required.

## Validation

`test:training-volume` exercises unused programmes, persisted zeros, partial grids, all misses, positive legacy totals, variable post lengths, conflicts, impossible totals, duplicate positions, linked/owned/shared/ambiguous identities, foreign relations, 101 sheet parents, 2,020 target marks, pagination, batching and failed reads against the actual reader. The actual Stats TSX load, rendered volume card, discipline change and failed-load UI are also exercised with controlled fixtures. Existing Stats presentation tests now require the recorded-data reader.

Actual phone layouts and production interaction are separate release gates; automated tests do not establish those.
