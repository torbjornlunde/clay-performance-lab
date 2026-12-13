import { isStatisticalSession } from "./provenance";
/** Canonical score measurements. An incomplete miss log never establishes a score. */
export type ResultNumbers = { data_origin?: string | null; own_score?: number | null; calculated_score?: number | null; total_targets?: number | null; winning_score?: number | null };
function whole(value: unknown): value is number { return typeof value === "number" && Number.isFinite(value) && Number.isInteger(value) && value >= 0; }
export function resultScore(result: ResultNumbers) {
  const score = result.own_score ?? result.calculated_score;
  if (!whole(score)) return null;
  if (result.total_targets !== null && result.total_targets !== undefined && (!whole(result.total_targets) || result.total_targets <= 0 || score > result.total_targets)) return null;
  return score;
}
export function hitPercentage(result: ResultNumbers) {
  if (!isStatisticalSession(result)) return null;
  const score = resultScore(result);
  return score !== null && whole(result.total_targets) && result.total_targets > 0 ? score / result.total_targets * 100 : null;
}
export function winnerPercentage(result: ResultNumbers) {
  if (!isStatisticalSession(result)) return null;
  const score = resultScore(result);
  return score !== null && whole(result.winning_score) && result.winning_score > 0 && (result.total_targets == null || result.winning_score <= result.total_targets) ? score / result.winning_score * 100 : null;
}
export function summarizeResults(results: ResultNumbers[]) {
  const performances = results.map(winnerPercentage).filter((v): v is number => v !== null);
  const scores = results.filter(r => hitPercentage(r) !== null);
  const targets = scores.reduce((n,r)=>n+r.total_targets!,0);
  return { averageWinnerPercentage: performances.length ? performances.reduce((a,b)=>a+b,0)/performances.length : null, bestWinnerPercentage: performances.length ? Math.max(...performances) : null, winnerSampleSize: performances.length, weightedHitPercentage: targets ? scores.reduce((n,r)=>n+resultScore(r)!,0)/targets*100 : null, hitSampleSize: scores.length };
}

export function resultQualityIssues(result: ResultNumbers) {
  const issues: string[] = [];
  const score = result.own_score ?? result.calculated_score;
  if (score !== null && score !== undefined && !whole(score)) issues.push("The score must be a non-negative whole number.");
  if (result.total_targets !== null && result.total_targets !== undefined && (!whole(result.total_targets) || result.total_targets <= 0)) issues.push("The target count must be a positive whole number.");
  if (whole(score) && whole(result.total_targets) && score > result.total_targets) issues.push("The score exceeds the target count. Check the source before using hit-rate statistics.");
  if (whole(result.winning_score) && whole(result.total_targets) && result.winning_score > result.total_targets) issues.push("The winning score exceeds the target count. Check the result-list format.");
  return issues;
}

/** Recorded miss counts do not establish a final score or an actual miss rate. */
export function missLogSummary(result: ResultNumbers, registeredMissedClays: number) {
  const score=resultScore(result);
  const calculatedMisses=score!==null && whole(result.total_targets) && result.total_targets>0 ? result.total_targets-score : null;
  const coverage=calculatedMisses===null ? "unknown" : registeredMissedClays===calculatedMisses ? "complete" : registeredMissedClays<calculatedMisses ? "partial" : "inconsistent";
  return {calculatedMisses,registeredMissedClays,coverage};
}
