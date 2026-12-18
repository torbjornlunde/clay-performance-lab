# V1 release readiness

Audit resumed: 2026-12-15. Verified starting `main` and production: `cce5304249c91d796bda34ac60f897ba5981a677` (#343). Vercel production is READY. **No v1 signoff.** Builds and mocked tests do not establish real-device, production-data or offline field readiness.

## Baseline at the start of this audit (superseded by the gates below)

| Area | Shipped evidence | Release status |
| --- | --- | --- |
| Import validation and audited repairs | #338–339: source-confirmed lengths, conservative missing values, private repair journal and rollback | Requires current production import E2E |
| Statistics and export | #338: common metrics, imported competitions counted, genuine XLSX with typed cells and owner-scoped paging | December fixture tests exist; fresh export and native Numbers verification pending |
| Test/demo provenance | #340: excluded from statistics, retained in history/export | Prior production check: 66 exported records, 65 statistical sessions, 62 competitions; recheck this audit |
| Source metadata and correction protection | #341: separate import log, structured metadata, manual notes and protected corrections | Recheck correction and source-refresh interaction |
| Lab evidence | #342: reconciled miss counts, reviewed exposure requirements, full paged history, per-clay causes | Remaining refresh issue below; no technical conclusions from result-only records |
| Cross-method duplicate review | #343: manual/quick/import review, source identity independent of mutable scores | P2 fixed/deployed in #344; current full import E2E remains pending |

These entries describe shipped code and previously recorded verification, not fresh passes of every gate in this audit.

## Initial blocking findings and resolutions

1. **Resolved in #344**, deployed as `03b46eed2f218ad173d34946de950d0d75854cc4` (READY verified 2026-12-15): exact Leirdue identity is checked before provenance filtering. Real comparator + batch-endpoint regressions pass for Test/Demo, corrected metadata and a mixed fresh-result batch. Original #343 review thread `PRRT_kwDOSrG5Rc7Db8vX` is resolved. No data/index changes.
2. **Fixed and deployed in #345** as `d7b5b7dce21a285b96a5a8231d29791bf77b90c5` (READY verified 2026-12-15): local evidence refresh has no auth/network dependency; stale optional requests are cancelled/ignored; repeated cache queries are coalesced. All 62 test/safety commands, typecheck and production build passed. Production browser recheck passed: All history selects 65/62/3 and Refresh data details immediately updates the saved evidence snapshot without waiting for field enrichment.
3. **Internal profile RPC exposure found and closed** during account/privacy audit: anonymous callers could obtain the fixture account profile through the arbitrary-user helper. Applied migration `20261215080722_restrict_internal_profile_rpc.sql` removes direct API access while preserving signup, own-profile and admin wrappers. Real-role transaction regression passed; details in `docs/access-profile-rpc-privacy.md`.

## Release gates as of 2026-12-17

| Gate | Required current verification | Status |
| --- | --- | --- |
| Signed-in Leirdue history | First and cached searches, multiple years, first import, reimport and mixed duplicate batches | First save, corrected Test reimport and mixed batch passed. Repeated 2024–26 previews and one explicit continuation passed. Historical completeness remains unverified. |
| Other result flows | ClayArena, manual Competition, Quick score, cross-method duplicate review, corrections, rediscovery | Live duplicate pauses verified for ClayArena, manual and Quick. Archive rediscovery verified. New-save checks still open. |
| Scorecard and miss logging | Five-post 41/50 case; corrected/unknown marks; partial vs complete logs; double misses | OCR and transactional QA save/replay tested. Final multi-row browser workflow still open. |
| Core statistics | Performance/Stats/history/export agree; Competition/Training separate; actual history excludes Test/Demo | 62 Competition in Performance and XLSX, 63 with retained Test in archive. Check Training provenance separately. |
| Analysis | Lab/Coach brief use corrected records, honest coverage, comparable formats and documented causes | Lab refresh passed in production. Coach brief counts and limited coverage verified across all three years. |
| Mobile | 320/375/390/430 widths, touch controls, sheets, stable focus, Light/Dark | Pending current layout/interaction checks |
| PWA/field recovery | Intended offline functions, interrupted writes, reload, reconnect, queue/conflict recovery | Pending; local-only state must never be called synced |
| Account lifecycle | Signup, confirmation, login, expiry, reset, logout, export, privacy controls | Service recovery, login, refresh and logout tested. Browser signup/confirmation and true expiry remain open. |
| XLSX/privacy | Genuine OOXML, structured source fields, valid totals, large/empty/incomplete data, owner isolation | Production download and ExcelJS inspection passed. Native Numbers/Excel/Sheets checks pending. |
| Review/deployment | Critical findings resolved, final-head checks green, production revision verified | Verified through #366. Check each following revision before release. |

## Scope and release decision

Assess old issues/PRs against actual code before marking work missing or merging anything. Superseded early PRs should be closed with concrete evidence. New organizer/marketplace/payment/social/watch/camera platforms and broader Trap/Skeet expansion remain post-v1 work.

The December 11 anonymized fixtures remain the pre-correction baseline: 65 sessions, 62 competitions, 3 training, mean winner-relative performance 90.284723%, 122 miss records representing 123 missed clays. Source-confirmed corrections must be tracked separately. Three historical target counts still lack unambiguous original evidence; unknown remains unknown.

Do not change public beta/v1 messaging until the gates have documented passing evidence or an explicitly accepted non-blocking limitation. No database migration is required for this audit document or the exact-source-identity correction.

## Current audit evidence (2026-12-15)

- All 62 test/safety commands passed on the #345 code: 60 test scripts plus score-sheet safety and theme regression. Typecheck and production build passed.
- Actual database: `export_owner_isolation.sql` and `session_provenance_owner.sql` passed with real authenticated/anon roles and rolled-back fixtures.
- Production browser: All time Competition shows 62 results / competitions; Training is separate and has two scored results (missing scores are not manufactured). The training-volume panel uses additional training record models and needs its terminology reconciled with session-table counts.
- Manual Competition: entering existing XXL Cup 2026 / 2026-11-29 / Compak / 72 of 75 paused before inserting and linked the existing session. Existing session opens with 72/75, winner 73, 98.6%, three calculated misses and zero logged missed clays.
- Current native Numbers, phone/PWA, full account lifecycle and first/cached year-search checks remain unverified. No v1 signoff.

## Additional live analysis finding

The full-history AI response made an unsupported exclusion of timing as a primary issue from an absence of a clear phase pattern. This is a current release blocker. The follow-up evidence-boundary change separates broad/self-reported labels from specific technical observations, withholds unsupported phase/exposure inference input, and generates a deterministic observation plan instead of technical AI when specific repeated observations are insufficient. Original fixture: 106 unknown clays, 17 broad-labelled clays, zero specific technical observations. Production generation must be rechecked after this change is deployed; see `docs/lab-evidence-boundaries.md`.

## Privileged identity correction

Production signup currently returns an immediate session without email confirmation. Applied `20261215091824_guard_privileged_auth_identities.sql` removes automatic email-derived owner/admin grants, preserves existing approved roles and requires explicit authorized promotion. The real-role, rolled-back regression passed; admin UI no longer promotes reserved-address claimants on ordinary approval. See `docs/privileged-identity-guard.md`. Email confirmation/recovery/lifecycle gates remain open.

## Supported observations follow-up

Two post-merge #347 findings were confirmed: the technical gate used reason values unavailable in normal logging, and the causal text check rejected safe uncertainty wording. The follow-up uses actual per-clay location fields in separate comparable observation groups, preserves unknown causes, and permits explicit negation while rejecting affirmative unsupported exclusions. Miss logger/edit defaults are now unknown instead of Behind/Technical/Normal. Historical values are retained and flagged as self-recorded observations potentially affected by old defaults. See `docs/lab-supported-observations.md`; production verification remains required.

## Verified follow-up deployments and export finding

- #348 merged as `effbb5f9cdcb57d5eb3946a3af0b4547c9449b85`; production READY verified. The applied privileged-identity migration and four rolled-back SQL suites passed.
- #349 merged as `ad0283aa7996569599a2da93e8d9de74eb03f7c8`; production READY verified. All 64 automated test/safety commands passed, with typecheck and production build. Both #347 review threads are resolved. Live Lab generation completed with the marked saved-data observation plan; the actual miss form shows Not sure/Unknown/Unknown defaults. No real shooting data changed during these checks.
- A controlled QA account received the password-recovery email; verifying the recovery token returned a recovery session. Full app reset/login/expiry/logout and email confirmation configuration still require verification.
- Live browser XLSX download passed ZIP integrity and six-sheet checks: 66 retained / 65 statistical sessions, 62 competitions, 3 training, 122 miss records / 123 clays. It exposed a count-as-percentage bug in the sample-size summary row, corrected in the explicit-cell-type follow-up. See `docs/xlsx-summary-cell-types.md`.
- Workspace maintenance removed ephemeral downloads/test credentials; GitHub commits and applied migration remain durable. Re-cloned main and downloaded another real export for inspection. No data loss in CPL is inferred.

No v1 signoff. Remaining actual mobile/offline/account/import/scorecard flow gates must not be replaced by automated-test claims.

## Live import audit: cache authorization and provenance

Actual year search first timed out; after applied migration `20261215220248_shared_cache_authorization_initplan.sql` it completed with 28 candidates. A legacy team-list 72/187 and winner-as-length rows remained selectable, so cache provenance is now a mandatory gate: old/unversioned candidates require original-source refresh, unknown totals/winners cannot be imported, and old field rows cannot support Lab/Coach context. No saved results were repaired from these uncertain rows. See `docs/leirdue-cache-integrity-gate.md`. Production verification of the new source-refresh link remains required.

A controlled retained test session was used for actual miss create/edit: one saved row was corrected to a reversed Report pair double miss with both causes unknown. The session remains Test; database verification still shows 65 statistical sessions / 62 Competition / 3 Training. The QA miss ID is `3e90d9af-318d-4c96-84cf-a919f0072d96`; it is not deleted.

## Live source-refresh and result-save checks

#351 is deployed READY at `6dbaf4a6ab1d2f5a02c59a0bf3857f3e44d391d0`; all 64 test/safety commands passed. Live year search now shows 32 unverified previews with unknown lengths/winners and disabled selection. XXL original-source refresh returned 72/75, winner 73 and placement 2 and retained duplicate review before save. Quick score also paused on the existing XXL record for 23+25+24 / 75; no duplicate was inserted.

A post-merge #351 P2 requires cache proof to identify the concrete original snapshot, not just a current row at the same URL/name. That binding and explicit unknown/whole-value validation for Quick score are addressed in the next result-save follow-up; see `docs/result-save-validation.md`. The older cache backfill remains a limitation: old entries require source refresh until re-ingested with current provenance.

## Contribution and canonical-series review follow-up

#352 deployed READY as `177f5c782967d0d0842f02126a9eb769f60debad` after all 65 test/safety commands passed. Fresh production XLSX is verified with six sheets, numeric sample count 62, real timestamp date, 66 unique retained session IDs, valid child relations, and unchanged statistical 65 / 62 / 3 and 122 miss rows / 123 clays. Native spreadsheet apps remain unverified.

Two post-merge #352 findings require multi-day proof to cover every contributor and current source series to retain the same representation in preview and proof. The follow-up carries/re-verifies all disjoint daily snapshots, keeps unknown overall winner/place, preserves explicit zero rounds and retains raw current-parser series (including ten Leirduesti posts). See `docs/cache-aggregate-snapshots.md`. No automatic private-data repair was performed.

## Verified production checkpoint after #353

#353 deployed READY at `8bedaea15ef369114bdea719d753287d9925f6d3` after 66 test/safety commands, typecheck and production build passed. The #351 snapshot-binding review and both #352 contribution/series threads are resolved against deployed fixes. No #353 inline finding was present at the post-deployment check.

Actual Quick score: blank hits/misses stay unknown, explicit zero misses gives 25/25 for that course while incomplete totals stay unknown, and 26 misses on 25 targets gives no derived score rather than clamping. No session saved in this check.

The coverage follow-up requires current-parser evidence in both status writers and search; see `docs/cache-version-coverage.md`. This does not bulk reparse the old cache. The original-source refresh requirement remains for unverified entries.

Outstanding gates: actual ClayArena/full import-save, scorecard upload/review, native phone/PWA offline/reconnect, full account lifecycle and native Numbers compatibility. No v1 signoff.

## December 16 checkpoint

#354 deployed READY at `23f92ff02f994f38bb55be7774e8ed25de5b6c86`; all 67 test/safety commands, typecheck and production build passed. No inline finding at the post-deployment check. Closed superseded old PRs #37, #38, #44, #45 and #46 after comparing their diffs with main; each closure records concrete replacement paths, without merging old code or deleting branches.

Account audit follow-up corrects immediate-session versus confirmation-required signup, rejected auth-request recovery, stale startup session races and explicit invalid recovery links falling back to a stored session. See `docs/auth-flow-recovery.md`. Production email/lifecycle and native device gates remain open until independently exercised.


Controlled QA production-service verification on December 16 passed fresh recovery-email delivery/link verification, exact `/reset-password` redirect, password update/login, refresh and logout refresh-token revocation. The QA account's private Sessions query returned no rows. Only the controlled QA credential changed; owner login and shooting data were untouched. This is service-level evidence, not full browser lifecycle or actual session-expiry verification. All 68 automated test/safety commands passed on the authentication follow-up, with typecheck and production build.

## Current production import interactions

#355 deployed READY at `c623f262f2d31361ba8017db5a20bf410523a104`; all 68 automated test/safety commands, typecheck and production build passed. No post-deployment inline finding at inspection.

Actual ClayArena World Championship fetch/read and duplicate pause passed with 159/200, series total 159, winner 197 and place 582; no insert. Actual synthetic scorecard chooser/upload/AI/review passed the five-post 41/50 fixture and exact nine miss positions. No Training Score Sheet was saved. A live unknown-mark heading inconsistency and deeper generic-photo state/final-score validation weaknesses require the follow-up documented in `docs/scorecard-review-integrity.md`.

## Post-merge #356 review

#356 deployed READY at `cd7a85a9d5fc15fe423a16d3eba5cad8ba98932f` with 69 passing test/safety commands, typecheck and production build. Its subsequent real-browser recheck was interrupted during upload and is not recorded as passing.

A later P1 review reproduced corrections being discarded by multi-shooter row switching. The per-candidate draft follow-up preserves edited grids and unknowns without carrying them to another photo; see `docs/scorecard-row-drafts.md`. This is a release-blocking finding until its regression and deployment are verified. Separate atomic/idempotent generic Training import work remains required for uncertain network commit/retry outcomes.

## Scorecard row correction and transaction follow-up

#357 deployed READY at `51078c4cf71d42f10299dac9903027480029a323` after actual selector/control regressions, focused scorecard tests, theme checks, typecheck and production build passed. #356 P1 thread `PRRT_kwDOSrG5Rc7E4OuN` is resolved against that deployment; no #357 finding was present at inspection.

Generic Training photo saves are being moved to one approved-owner transaction with private owner-scoped replay receipts. Applied `20261216185336_atomic_training_scorecard_import.sql`; the real-role rollback fixture passed. See `docs/atomic-training-scorecard-import.md`. Final application checks/deployment remain required before this is recorded as shipped. No old imports or real shooting records were repaired from guesses.

Four simultaneous actual HTTPS/RPC calls from the isolated ordinary QA account created exactly one synthetic Training sheet (`2e824314-0b05-4d0e-8b55-91b47faebc6d`). Original 41/50 and all marks were verified; original-request replay preserved a later controlled 40/50 correction, changed review conflicted, and a foreign private Session remained hidden. This is not an owner-history edit or a complete browser/offline pass.

## Verified atomic import deployment and export coverage finding

#358 deployed READY at `00f5e2e9270ede9fa8975e36fad7ffdeaeed4c74`; all 69 final automated test/safety commands, typecheck and production build passed. Its P2 source-test finding is resolved. Actual production app endpoint verified original replay (200/same QA sheet), changed-review conflict (409/existing sheet), unknown-target rejection (400), and preservation of the QA user's later 40/50 correction. Owner history remains 65 Session records / 62 Competition / 3 detailed Training records. The applied SQL is `20261216185336_atomic_training_scorecard_import.sql`; no manual action remains.

A live-data audit found 12 unconverted practice logs and 14 owned Training sheets omitted from the old six-sheet export. The expanded export preserves those separate records and their scores/target marks without changing the original Session regression definition. See `docs/training-export-coverage.md`. An ordinary live QA API read plus ExcelJS inspection verified the new 12-sheet structure; native Numbers and actual final production browser download remain pending.

## December 16: final browser export and live import evidence

The actual production `Export my data` download was opened with ExcelJS after #359: 12 worksheets, 66 retained Session rows (one Test/Demo excluded), summary 65 statistical Session records / 62 Competition / 3 detailed Training, mean winner-relative 90.284723%, 12 practice logs and 14 owned score sheets. Relations, additional target records and scope labels are present. This is an actual browser download, not only a helper-generated fixture. Native Numbers/Excel/Sheets applications remain unverified.

Controlled ordinary QA API checks against production also passed first Leirdue import, exact source reimport after marking the saved record Test, preservation of a manual 71/75 correction and notes over the original parsed 72/75, and a mixed duplicate/new batch. Two clearly Test-marked QA Sessions were retained under the dedicated QA account; the real owner's history was not modified. Original parsed values remain in provenance. This verifies the deployed exact-identity fix beyond unit tests without inserting synthetic results into the owner's history.

## Personal recorded Training volume follow-up

Audit found Performance counting planned scorecard programme targets as personal fired volume. The follow-up uses explicit participant attribution and recorded target/post evidence, identifies partial/blank/unattributed/invalid sheets and keeps all history available. See `docs/recorded-training-volume.md`. No automatic data repair or new schema is needed. Deployment and actual interaction still require verification; no v1 signoff.

## Recorded Training volume deployed and checked

#360 is merged at `b36e17046bbc4afc0a78984820f5feea3cb115dc`, with exact production READY deployment verified. All 71 final test/safety commands, typecheck and production build passed; remote review completed without findings. An ordinary live QA read excluded the unmatched synthetic participant instead of assuming that a sheet owner shot it. Actual owner-browser Training view showed 1,470 recorded targets / 16 records for this year, identifying 2 blank and 8 unmatched sheets. Switching to Compak Sporting produced 550 / 8, with scoped coverage. No stored results changed and these are recorded-volume measures, not asserted complete physical shooting totals.

## Canonical archive / complete history follow-up

Results archive still inferred scores from partial miss logs and omitted provenance/source fields in its read projection. It also excluded imported competitions under Competition and shared the default-page truncation risk with Dashboard/Performance. The follow-up uses canonical score definitions and a shared paged, owner-scoped history reader with explicit failure/retry UI. See `docs/canonical-history-read.md`. No data migration or source repair is involved; deployment and browser checks remain required before recording this gate as passed.


## December 17 production baseline and cache reliability

Production #361 (`86f2a311ebe28f62e0e1af7ef1be0f9f72f308aa`) was READY. In a signed-in browser Performance counted 62 all-time competition results and 100% best. Competition history retained 63 entries including one explicitly excluded Test. The ClayArena entry linked to its original results and showed 159/200 with winning score 197. Dashboard defaulted to all disciplines in its one-year window. Training volume changed from 550 targets / 8 records for Compak to 1,470 / 16 for all disciplines.

Reopened the 11 December workbook privately. All 65 rows matched the anonymous fixture on date, discipline, session type, total, own and winning scores. Recalculated 90.284723% across 62 competitions and the three annual baselines. Confirmed 122 miss rows including one double, 98 unknown identities and 106 unknown reasons. No private data added to the repository.

Repeated 2024–26 searches sometimes took about 50 seconds and returned different candidate sets. In the inspected window, four club and four variant GETs failed with HTTP 500. Year-only scans and all-or-nothing handling made this worse. The first migration indexes source URLs and adds a trigram index. The latter helps privileged pattern searches but was not selected under the app's policies. The second migration adds an invoker-only literal prefix search with SP-GiST. Both writers store normalized lowercase keys. The variant filter and identity checks remain in place.

With the approved QA role, the variant lookup returned 108, 69 and 153 raw source rows for the three years. The 2025 RPC plan returned 69 rows in 13.6 ms in one warm measurement. No anonymous execute privilege, no rows with an absent user identity, no new security advisor category. These are database checks only. A partial name read discards failed pages, keeps independent previews, strips import proof before any aggregation and allows continuation. Complete failure still falls back. Test repeated browser searches after deployment. Keep coverage unverified for older parser rows.

### Production API projection follow-up

#362 deployed READY at `ab0ad9721b985a9fcd1377a4e15e8b095031a347`. The first 2026 browser check returned only one reviewable preview. Both prefix calls failed with HTTP 400. PostgreSQL reported 42703 at the outer order on id. PostgREST projected the selected RPC columns before applying the year filter and stable sort. Include both id and year explicitly. The cache test now rejects missing projected filter/order columns. The role-level SQL test compares the actual prefix route with an independent full-table reference and checks pending/revoked/anonymous denial. The old unindexed RLS pattern scan timed out during that test, so it remains only on the privileged reference side. Repeat browser checks before closing this gate.

### December 17 continuation and access checks

The projection fix #363 deployed READY at `e8b31323e1fdd9feca7b0f29dfe00f624a0dab55`. All four prefix API requests returned 200 for the first two signed-in searches. The UI showed 32 reviewable 2026 results and 16 for 2025, then started another request on its own in both cases. A 750 ms effect submitted continuation as an explicit click and could repeat after failures. The old 20-second client timeout was also shorter than the 25-second initial crawl budget.

Year search now issues one batch per explicit action. Review stays stable while idle. Year/name/preference changes hide earlier candidates and continuation until settings are restored or a new search starts. A pasted link no longer overrides year search. The browser request ceiling accommodates crawl plus persistence. A failed or expired request does not schedule a retry. A failed save releases the controls and prompts a Results check before retrying. Recheck in production before treating the repeated-search gate as closed.

#364 deployed READY at `24463556f60309d78f79baccf72f95d195ce9c89`. Access predicates are caller-bound. Real-role transaction checks passed for access status, profile wrappers, privileged identity, export isolation, session provenance and the revised shared cache request. #365 deployed READY at `1dd1d9d6ec497c711ca19c273f7f64015aa60ea1` with post-level XLSX and Performance reconciliation. Native spreadsheet clients and physical phone testing remain open.

### December 17 production workbook and Coach brief

On #365, the Menu export opened with ExcelJS as 12 worksheets. Of 373 post rows, 197 had complete evidence with numeric hit fractions equal to recorded hits divided by expected targets. The remaining 176 had no final score or percentage. The summary matched the 65-session baseline including 62 competitions, three detailed Training sessions, 90.284723% average performance relative to winners and 100% best. This verifies workbook contents, not native spreadsheet rendering.

A deterministic Coach brief preview starting January 2024 showed 65 sessions, 62 competitions, three training sessions, 122 miss entries representing 123 clays, and limited evidence. Only two sessions qualified for target-specific rates. A broad category is not a specific technical cause. No report was sent or shared.

### Migration history reconciliation

The three 17 December SQL files use the versions assigned on application by Supabase. Each statement block matched its repository file byte for byte before renaming. No SQL was reapplied, no history rows were edited and no user records were changed by the reconciliation.

### December 17 production search after #366

Production READY at `a1fbce95e6f53596da91e4bc6851d10f63c711d8`. In six signed-in searches, each year returned the same review count and the same compared source links and winner lines on both attempts. The two searches per year returned 32 previews for 2026, 16 for 2025 and 14 for 2024. Time from click to available search control was roughly 3.3–4.7 seconds. Previous results and continuation disappeared after changing year. One explicit continuation in 2024 brought the review count to 23, reported additional lists and paused again. No results were saved. Preview counts do not establish full source coverage or eligibility for automatic import.

### December 18 score sheet and export checks

Production #372 fixed Office font ordering, timestamp display and Unicode text boundaries. The 12-sheet synthetic workbook passed three Microsoft Open XML validation profiles and an independent cell comparison. Native Windows Excel and mobile Numbers still need interactive checks.

Production #373 coalesced duplicate reads and blocked editing after incomplete loads without a usable draft. The mounted editor and isolated Chromium checks used synthetic accounts. Training and Competition passed the reconnect and retry interactions at 320, 375, 390, 430 and 1280 pixels in both themes. All 75 commands and the production build passed.

A separate loopback Chromium test then reloaded a cached document through the actual service worker, profile gate, account boundary and editor. With a mocked backend and no network, the old gate requested login. The revised gate restored the owned score with zero sheet reads on both routes. Reconnection checked access. When access was revoked after an offline edit from 4 to 7, the local 7 survived and the fixture received zero parent updates. Expired and different sessions did not open the sheet. This test used a synthetic shell and a previously controlled navigation. Real devices, app-router transitions, true session refresh and suspension are still open.

### December 18 in-app navigation and offline reload

A production build in Chromium at 375 pixels opened saved Training and Competition sheets from their actual list controls. Both transitions stayed within the app. The test used synthetic sessions and scores, disabled browser networking and rejected connections at both local servers. With the previous service worker neither route had a cached page and neither showed a score after reload. With the updated worker both restored 4 in the same tab, showed no horizontal overflow and returned to the synced state on reconnect. This covers reload after preparation finishes. It does not cover loss of connectivity during preparation, a cold launch, suspension or physical devices.
