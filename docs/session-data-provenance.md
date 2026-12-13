# Explicit session provenance

Sessions can be marked actual, test or demo through Data use in new-result, quick-score and edit forms. The existing data_origin column was added by applied migration 20261211050950; no further SQL or schema changes are required. No existing records are automatically reclassified or deleted.

Dashboard and Performance exclude marked sessions, including detailed training volume and competition activity counts. Lab Insights/Coach brief exclude them both before selection and at the evidence-engine boundary. Session analysis excludes them from historical comparisons. Histories retain labelled records. XLSX retains their scores and child records with Session ID relations and an explicit Record type, while Summary excludes their sessions, scores and missed clays and reports the excluded count. Unknown scores stay unknown; exclusion does not erase a valid raw score.

Legacy inputs without data_origin remain actual. Current database constraints permit only actual/test/demo. Reclassifying a record back to actual makes it eligible again without reconstructing data. Access still uses existing owner RLS.

What's new v3.12.26. Social: candidate for a later reliability roundup only after rollout, no post prepared. No unrelated features added. This is not a v1 sign-off; wider import metadata, duplicate and exposure analysis work remains.
