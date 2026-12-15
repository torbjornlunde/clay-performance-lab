-- Keep the same approved-user predicate, evaluated once per statement.
-- Shared history is read-only for authenticated approved users; no grants change.
alter policy leirdue_shared_results_read_approved
  on public.leirdue_shared_shooter_results
  using ((select public.has_approved_access((select auth.uid()))));
alter policy leirdue_ingestion_status_read_approved
  on public.leirdue_year_ingestion_status
  using ((select public.has_approved_access((select auth.uid()))));
