-- LIKE/ILIKE cannot use the trigram index below this table's RLS barrier.
-- The literal prefix operator can use SP-GiST without bypassing the policy.
set local lock_timeout = '2s';
create index if not exists leirdue_shared_results_prefix_idx
  on public.leirdue_shared_shooter_results using spgist (normalized_name);

create function public.leirdue_shared_name_prefix(p_year integer, p_prefix text)
returns setof public.leirdue_shared_shooter_results
language sql stable strict security invoker set search_path = ''
as $$
  select r.* from public.leirdue_shared_shooter_results r
  where p_prefix <> '' and r.year = p_year and r.normalized_name ^@ p_prefix
$$;
revoke all on function public.leirdue_shared_name_prefix(integer, text) from public, anon;
grant execute on function public.leirdue_shared_name_prefix(integer, text) to authenticated;
