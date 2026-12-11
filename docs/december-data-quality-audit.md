# December 11 data-quality audit

This is an audit record, not a v1 sign-off. The wider release audit continues.

## Original regression data

Original SpreadsheetML SHA-256: `2d113ee7dcb98f05c49c8ddb5e20f2f0841f315426010631b2b3b3842bf57340`.
Anonymized fixtures contain 65 sessions and 122 miss rows representing 123 missed clays. They omit names, user IDs, grounds, free text and source identities.
The immutable original fixture reproduces 62 competitions, 3 training sessions, mean winner-relative performance 90.284723%, best 100%, and annual counts/means 21/90.577690%, 16/89.405218%, 25/90.601515% for 2024–2026 (tolerance 0.000001 percentage points).
The corrected fixture is constructed separately using only the six verified target-count changes. Own and winning scores do not change, so these winner-relative references remain unchanged. Invalid original hit-rate rows are excluded by canonical score validation until corrected.

## Source verification and production repair

Programme/info pages were fetched directly, alongside the particular result lists. Proposed totals were not accepted from the winning scores.

| Event ID | Verified targets | Programme evidence | Source SHA-256 |
|---|---:|---|---|
| 13394, XXL Cup | 75 | 75 clays over 3 courses | `7a511b034cfe00cfbe708007767338e9de68bee3ad132136228c015464352115` |
| 13208, NM FITASC | 150 | 150 clays, 75 each day | `068297ed0318786c3015e5f91304ccabef4a938f9607bbff6a2f48a12528b0bc` |
| 12450, Romjuls Compak | 100 | Title states 100 skudd; overall list has four series | `84bc643fc3d4f07ba5a77524938e877adbdae157177879bc244eb8bff504a20b` |
| 11362, Compak | 200 | 200 clays over two days | `132c8e617af9d734176a4a5740be00b78c97890b6f2f086ca9f4814cbb337870` |
| 10184, Leirduesti initial list 49444 | 50 | 50 initial clays; five 10-clay posts | `e79ddae7f143f08117e1605c6130fa0b43e78bc1f8540cfb05690430eb760f9f` |
| 12487, English Sporting | 120 | 120 clays over 16 posts | `f029cb456248161526db64a6b4fa6308221805a8cd0a278531ec1b600050cddf` |

Programme URL pattern: `https://www.leirdue.net/?stevne=EVENT_ID&meny=info`.
List IDs and source-backed repair rules are in `scripts/december-result-repair-dry-run.sql`.
The separate Leirduesti final (list 49498, 93/100) was deliberately excluded from the 50-target rule.

Migration `20261211044533_audited_result_repairs.sql` was applied. It creates private `cpl_quality.result_repairs` with full before/after snapshots, evidence and rollback markers. Only service_role can use repair/rollback functions. Dry run is the default; current rows must match the reviewed snapshot; manual totalTargets overrides are skipped. Changed rows are journaled atomically and rollback refuses later edits. No user data is deleted.

Production: 8 confirmed corrections across all matching users: XXL 1, FITASC 1, Romjuls 1, Compak 3, Leirduesti 1, English Sporting 1. Rerunning produced zero candidates. Snapshot comparison confirmed zero changes to fields other than total_targets.
A transaction test exercised dry run, stale snapshot rejection, manual override protection, apply, idempotency, rollback conflict, rollback, repeated rollback and role grants. It rolled back all temporary test rows. Full SQL: `supabase/tests/audited_result_repairs.sql`.

One remaining invalid legacy result is 95/25 for an XXL Cup in Førde, with no source URL. It was not guessed or changed. Unknown lengths decreased from seven to six. A source is still needed for that invalid result.

## Code changes

- Imports no longer substitute winning score for event length, treat placement as a series, or use standalone scores as length evidence. Exact series sums are required; series inference is review-only. Cached imports no longer round unknown lengths to a nearby conventional programme. Changed inferred lengths require review. ClayArena preserves explicit zero series and identifies completion ambiguity.
- Canonical score validation and separate hit/winner-relative measurements are used in Dashboard, Stats, performance summaries and exports. Unknown competition winner scores no longer fall back to hit rate. Mixed training/competition metrics have no combined best or average. Activity counts use canonical session IDs, because shared list URLs do not prove duplication.
- Session analysis distinguishes registered missed clays, calculated misses and complete/partial/unknown/inconsistent logging. Coach evidence uses reconciled coverage for confidence; local target numbers do not masquerade as whole-event positions; double misses count two clays; missing reasons are not inferred from miss location or pair position. Mixed disciplines suppress score trend and training/competition gap conclusions.
- Genuine XLSX replaces the old SpreadsheetML writer. All six sheets remain, with stable session relations, native date/percentage cells, Unicode, source/class/placement/shoot-off and numeric series columns, quality status and accurate competition counts. Owner-scoped export reads paginate and batch child IDs; orphan/foreign child rows are discarded. Original combined legacy Notes are preserved verbatim: historical technical/user text cannot yet be reliably separated.
- Invalid legacy results show a review notice on their session page and are excluded from calculated percentages.

## Verification and remaining release gates

The broad run exercised 57 test scripts. An outdated simple-training test expected score reconstruction from partial misses; its assertion was corrected and rerun. Final changed-area tests and production build are recorded in the PR.
XLSX tests load generated bytes with ExcelJS, verify ZIP signature, six sheets, relationships, empty input, 2,200 rows, Unicode, structured import fields, typed dates, percentage formats and foreign-child rejection.

Authenticated production browser inspection covered Dashboard and Performance before deployment, revealing the 62-versus-61 URL grouping error. End-to-end testing of the final deployed build, imports/save/download, mobile layouts and Basic/Performance remains required. Native Apple Numbers, Excel and Google Sheets have not been exercised directly.
RLS was also tested under actual authenticated and anonymous database roles across all five export tables: the owner sees exactly their sessions and no foreign details; anonymous reads return zero rows. See `supabase/tests/export_owner_isolation.sql`; the test transaction was rolled back.

The original 10 missing grounds span 8 competitions and 2 training sessions. All 50 missing shooting formats belong to competitions (18 Compak, 12 Kompakt leirduesti, 11 Leirduesti, 5 FITASC, 3 Sporting, 1 English Sporting). These blanks do not establish an unknown discipline or an invalid score; import-only sessions often lack detailed setup. No format or venue was invented.

Further release work remains: all Lab Insights paths and exposure denominators; full manual/ClayArena duplicate integration; separate technical import metadata for new writes; explicit test/demo exclusion and model relevance; wider role-based privacy scenarios; resolution of source-less suspicious records. Do not label CPL v1-ready from this PR alone.

What's new v1.12.26 describes the user-visible release. Social candidate after verified rollout: a later reliability/export roundup; no post is prepared or published.
