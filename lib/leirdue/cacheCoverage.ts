import type { SupabaseClient } from "@supabase/supabase-js";
import { SHARED_LEIRDUE_PARSER_VERSION } from "./cacheEvidence";

export type SharedCoverageStatus = "unknown" | "not_started" | "incomplete" | "complete";
const KNOWN_STATUSES = new Set<SharedCoverageStatus>(["unknown", "not_started", "incomplete", "complete"]);

// Discovery completion does not establish the parser provenance of stored values.
export function verifiedSharedYearCoverage(status: { status?: string | null; parser_version?: string | null } | null, hasLegacyMatches = false): SharedCoverageStatus {
  const stored = status?.status as SharedCoverageStatus | undefined;
  if (!stored || !KNOWN_STATUSES.has(stored)) return "unknown";
  if (stored !== "complete") return stored;
  return status?.parser_version === SHARED_LEIRDUE_PARSER_VERSION && !hasLegacyMatches ? "complete" : "incomplete";
}

export function sharedYearParserVersion(totalRows: number | null, currentRows: number | null) {
  // Missing counts and concurrent count changes cannot establish completeness.
  return Number.isSafeInteger(totalRows) && Number.isSafeInteger(currentRows) && totalRows! >= 0 && totalRows === currentRows
    ? SHARED_LEIRDUE_PARSER_VERSION : "mixed-integrity-versions";
}

export async function countCurrentSharedYearRows(service: SupabaseClient, year: number) {
  const result = await service.from("leirdue_shared_shooter_results")
    .select("id", { count: "exact", head: true }).eq("year", year)
    .eq("parser_version", SHARED_LEIRDUE_PARSER_VERSION);
  if (result.error) throw result.error;
  return result.count;
}
