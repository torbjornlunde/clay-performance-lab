# Complete history reads and canonical archive scores

## Confirmed defects

The Results archive still calculated a final score as planned targets minus individually registered misses. Partial miss logging therefore produced a fabricated result even though Performance, Lab and export correctly withheld it. It also omitted `calculated_score`, source metadata and `data_origin` from its projection, hid imported competitions under the Competition filter, and labelled ordinary manual entries `Test/manual`.

Dashboard, Performance and Results also used unpaged history queries and could treat failed reads as empty or incomplete history. This could disagree with paged Lab/export data for experienced users.

## Changes

- Reuse canonical `resultScore` for archive score, completeness and status. Preserve explicit zero and valid calculated results. Unknown/impossible results stay unknown; miss rows never establish a final score.
- Read structured provider metadata and source URLs separately from personal notes, with legacy import-log support. ClayArena and Leirdue imports are identified. Imported Competition records are included by the Competition filter.
- Retain Test/Demo rows in the archive with their explicit exclusion badge. Real manual entries are labelled Manual entry.
- Shared `readOwnSessionHistory` explicitly selects the authenticated user's Sessions with stable 500-row pages. Miss/course children are read only for those parent IDs, in batches of at most 100, with their own stable pages. All three views use it.
- Simple practice history is paged, owner-scoped, and excludes upgraded logs from double counting. Dashboard training sheets are paged without changing shared-sheet permissions. Performance only uses valid practice results.
- Required read failures clear partial state, show an error and offer Retry. They do not render a successful empty history. Dashboard menu, routes and normal actions remain intact.
- Competition activity treats fractional, zero, negative and invalid target lengths as unknown. Dashboard practice percentages use the canonical validated percentage helper.

No migration, repair, deletion or change to existing shooting data is needed.

## Verification

`test:result-history` exercises 1,501 Sessions with child rows and 1,101 practice logs, owner isolation, parent batching, later-page/child failures, source provenance, explicit zero, impossible scores, partial misses, imported Competition filtering and actual Results/Dashboard/Performance TSX error-to-Retry interactions. The existing interactive Dashboard trend test is now included in package scripts and the full release suite. Training volume interaction fixtures use explicit owner IDs for the real shared reader.

Production/browser verification follows deployment. Phone widths, native Numbers and real offline/reconnect remain separate release gates.
