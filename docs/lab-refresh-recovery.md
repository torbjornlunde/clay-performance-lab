# Lab local evidence refresh and optional field context

## Root cause

On #343, `updatePreview` awaited `fetchLeirdueContextFor` before committing the selected dates and session IDs. Refreshing already-loaded saved evidence therefore depended on authentication and an optional remote cache request. The backend processed competitions serially, queried several URL variants and fallback phases, and fetched matching event fields again. Identical lookups were repeated across selected sessions. An uncapped remote wait had no cancellation or ownership check; an old response could later restore context after the user changed selection. The route also silently restricted field enrichment to the first 50 sessions.

## Correction

Local refresh now commits the selected snapshot immediately, clears prior AI output and field context, and invalidates/cancels any pending optional request. It does not call authentication, the network or AI. Lab and Coach brief use this same path. Saved scores and miss evidence remain usable regardless of field availability.

Optional field enrichment is performed only when generating the report. Its request has an owner/generation ID, an AbortController, explicit loading/unavailable states and cancellation on supersession/unmount. Authentication plus fetch/JSON parsing have a 15-second safety boundary. Failure returns no field evidence and preserves saved evidence. A stale or cancelled response cannot publish rows or status. This boundary is additional recovery protection, not the local-refresh fix.

The backend coalesces identical in-flight table/filter lookups within each request, runs at most four session pipelines concurrently, propagates request cancellation to supported Supabase queries, uses stable page ordering and rejects excessive field paging rather than silently truncating it. Lookup promises are never shared across authenticated requests. The first-50 truncation is removed; requests exceeding 500 competitions receive an explicit unsupported response while saved-data analysis remains available.

## Verification

Executable regressions cover 65 selected sessions updating without auth/network, stalled authentication, remote failure, timeout cancellation, late old responses, successful optional context, cancelled database work and request-local memoization. For 62 repeated sessions in the fixture, source lookups remain at most eight instead of repeating per session. Existing context tests retain URL normalization, multi-page fields, invalid row filtering, ambiguous event fallback and partial-table recovery.

Production browser interaction must verify All history → Refresh data details updates 65 sessions / 62 competitions / 3 training after deployment. This check is not assumed from mocked tests. No database migration or user-data mutation is involved. What's new v8.12.26. Social: future reliability roundup only.
