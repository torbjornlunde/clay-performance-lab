/** Rebuild each page query with a stable unique ordering. Never return partial data on failure. */
export async function readAllRows<T>(query: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>, pageSize = 500): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await query(from, from + pageSize - 1);
    if (error) throw error;
    if (!data) throw new Error("Missing query response");
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
}
export async function readSessionChildren<T>(ids: string[], query: (batch: string[], from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const rows: T[] = [];
  const uniqueIds = [...new Set(ids)];
  for (let i = 0; i < uniqueIds.length; i += 100) {
    const batch = uniqueIds.slice(i, i + 100);
    rows.push(...await readAllRows((from, to) => query(batch, from, to)));
  }
  return rows;
}
