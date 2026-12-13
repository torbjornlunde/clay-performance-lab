export type DataOrigin = "actual" | "test" | "demo";
/** Legacy rows predate this field; only explicit test/demo marking excludes data. */
export function isStatisticalSession(row: { data_origin?: string | null }) {
  return row.data_origin == null || row.data_origin === "actual";
}
