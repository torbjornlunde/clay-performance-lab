# Version-aware shared-cache coverage

A discovery-complete year could still contain obsolete parser rows. Ingestion also stamped the latest parser version on the year regardless of stored-row versions, making an empty shooter search appear verified.

Both ingestion status writers now count current-version rows separately from all retained rows. Complete coverage requires known equal counts and the existing discovery completion criteria. Mixed/missing/inconsistent counts keep coverage incomplete with a mixed-version marker. Read/write errors propagate. Search requires a complete current-version marker, and matching legacy rows invalidate that marker. The message no longer promises an active historical backfill; continuation and original-source refresh remain available.

Tests execute both actual status writers and the actual search reader, including mixed/current/absent markers, missing counts and failures. Search continuation and aggregate/source-series regressions remain covered.

No migration or private-data repair. Historical bulk reprocessing is not complete. Superseded numeric identities remain retained for audit and can conservatively keep a year incomplete even when a fresh snapshot exists. Per-source fresh import remains available.

What's new v15.12.26. Social candidate: future reliability roundup only; nothing published.
