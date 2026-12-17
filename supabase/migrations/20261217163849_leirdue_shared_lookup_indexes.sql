-- Fail fast if ingestion is active. Only the public results cache is indexed.
set local lock_timeout = '2s';
create extension if not exists pg_trgm with schema extensions;
create index if not exists leirdue_shared_results_name_trgm_idx
  on public.leirdue_shared_shooter_results using gin (normalized_name extensions.gin_trgm_ops);
create index if not exists leirdue_shared_results_source_idx
  on public.leirdue_shared_shooter_results (source_url);
