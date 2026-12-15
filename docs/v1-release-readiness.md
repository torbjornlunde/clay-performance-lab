# V1 release readiness

Audit resumed: 2026-12-15. Verified starting `main` and production: `cce5304249c91d796bda34ac60f897ba5981a677` (#343). Vercel production is READY. **No v1 signoff.** Builds and mocked tests do not establish real-device, production-data or offline field readiness.

## Implemented since #337

| Area | Shipped evidence | Release status |
| --- | --- | --- |
| Import validation and audited repairs | #338–339: source-confirmed lengths, conservative missing values, private repair journal and rollback | Requires current production import E2E |
| Statistics and export | #338: common metrics, imported competitions counted, genuine XLSX with typed cells and owner-scoped paging | December fixture tests exist; fresh export and native Numbers verification pending |
| Test/demo provenance | #340: excluded from statistics, retained in history/export | Prior production check: 66 exported records, 65 statistical sessions, 62 competitions; recheck this audit |
| Source metadata and correction protection | #341: separate import log, structured metadata, manual notes and protected corrections | Recheck correction and source-refresh interaction |
| Lab evidence | #342: reconciled miss counts, reviewed exposure requirements, full paged history, per-clay causes | Remaining refresh issue below; no technical conclusions from result-only records |
| Cross-method duplicate review | #343: manual/quick/import review, source identity independent of mutable scores | P2 review finding still blocks signoff until fixed and deployed |

These entries describe shipped code and previously recorded verification, not fresh passes of every gate in this audit.

## Current blocking findings

1. #343 review thread `PRRT_kwDOSrG5Rc7Db8vX`: provenance filtering hides exact Leirdue identities in Test/Demo sessions, while database uniqueness applies to every record. Fix exact identity lookup before filtering potential matches. Test a mixed batch containing an excluded existing import and a genuinely new result. Preserve the stored identity when user-editable event fields change. Do not alter the uniqueness index or reactivate excluded records.
2. `Refresh data details` waits for optional Leirdue field context before updating the local evidence snapshot. Investigate request/state handling and sequential cache lookups; local evidence must not depend on remote enrichment, and stale optional responses must not overwrite a newer selection. A timeout alone is insufficient.

## Release gates and evidence required

| Gate | Required current verification | Status |
| --- | --- | --- |
| Signed-in Leirdue history | First and cached searches, multiple years, first import, reimport and mixed duplicate batches | Pending production-equivalent E2E |
| Other result flows | ClayArena, manual Competition, Quick score, cross-method duplicate review, corrections, rediscovery | Pending current E2E |
| Scorecard and miss logging | Five-post 41/50 case; corrected/unknown marks; partial vs complete logs; double misses | Automated coverage exists; current interaction checks pending |
| Core statistics | Performance/Stats/history/export agree; Competition/Training separate; actual history excludes Test/Demo | Pending full cross-view recheck |
| Analysis | Lab/Coach brief use corrected records, honest coverage, comparable formats and documented causes | Pending refresh fix and current E2E |
| Mobile | 320/375/390/430 widths, touch controls, sheets, stable focus, Light/Dark | Pending current layout/interaction checks |
| PWA/field recovery | Intended offline functions, interrupted writes, reload, reconnect, queue/conflict recovery | Pending; local-only state must never be called synced |
| Account lifecycle | Signup, confirmation, login, expiry, reset, logout, export, privacy controls | Pending; credential/password actions require appropriate user control |
| XLSX/privacy | Genuine OOXML, structured source fields, valid totals, large/empty/incomplete data, owner isolation | Automated coverage exists; fresh export and Numbers/Excel/Sheets field checks pending |
| Review/deployment | Critical findings resolved, final-head checks green, production revision verified | P2 open at audit start |

## Scope and release decision

Assess old issues/PRs against actual code before marking work missing or merging anything. Superseded early PRs should be closed with concrete evidence. New organizer/marketplace/payment/social/watch/camera platforms and broader Trap/Skeet expansion remain post-v1 work.

The December 11 anonymized fixtures remain the pre-correction baseline: 65 sessions, 62 competitions, 3 training, mean winner-relative performance 90.284723%, 122 miss records representing 123 missed clays. Source-confirmed corrections must be tracked separately. Three historical target counts still lack unambiguous original evidence; unknown remains unknown.

Do not change public beta/v1 messaging until the gates have documented passing evidence or an explicitly accepted non-blocking limitation. No database migration is required for this audit document or the exact-source-identity correction.
