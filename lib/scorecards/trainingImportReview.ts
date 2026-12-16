import type { ScorecardCell } from "./scorecardAnalysis";
import { summarizeGrid } from "./scorecardAnalysis";

export function reviewedPostHeading(post: number, cells: ScorecardCell[]) {
  const s = summarizeGrid(cells);
  return s.unknowns ? `Post ${post} · ${s.hits} ${s.hits === 1 ? "hit" : "hits"} · ${s.misses} ${s.misses === 1 ? "miss" : "misses"} · ${s.unknowns} unknown` : `Post ${post} · ${s.hits}/${cells.length}`;
}

// This destination writes final numeric post scores. Partial target reviews must
// remain reviews instead of silently using an old OCR total or counting unknowns as misses.
export function validateReviewedTrainingGrid(value: unknown, expectedTotal?: unknown): { ok: true; grid: ScorecardCell[]; postCount: number } | { ok: false; error: string } {
  if (!Array.isArray(value) || value.length === 0 || value.length > 10000) return { ok: false, error: "Review the detected targets before saving." };
  const seen = new Set<string>(), posts = new Map<number, number[]>();
  for (const cell of value) {
    if (!cell || !Number.isInteger(cell.postNumber) || cell.postNumber < 1 || cell.postNumber > 100 || !Number.isInteger(cell.targetNumber) || cell.targetNumber < 1 || cell.targetNumber > 100) return { ok: false, error: "Review the post and target numbering before saving." };
    if (cell.result !== "hit" && cell.result !== "miss") return { ok: false, error: "Resolve every unknown target before saving a final score. Keep uncertain marks unknown until you can verify them." };
    const key = `${cell.postNumber}:${cell.targetNumber}`;
    if (seen.has(key)) return { ok: false, error: "The review contains duplicate target positions." };
    seen.add(key); posts.set(cell.postNumber, [...(posts.get(cell.postNumber) || []), cell.targetNumber]);
  }
  const sorted = [...posts.keys()].sort((a,b) => a-b);
  if (sorted.some((post,index) => post !== index + 1) || [...posts.values()].some(targets => targets.sort((a,b)=>a-b).some((target,index)=>target!==index+1))) return { ok: false, error: "Review missing post or target positions before saving." };
  if (expectedTotal !== null && expectedTotal !== undefined && expectedTotal !== "") {
    const expected = typeof expectedTotal === "string" && expectedTotal.trim() ? Number(expectedTotal) : expectedTotal;
    if (typeof expected !== "number" || !Number.isSafeInteger(expected) || expected <= 0 || expected !== value.length) return { ok: false, error: "The reviewed target count must match the expected total. Correct the setup or expected total before saving." };
  }
  return { ok: true, grid: value, postCount: sorted.length };
}
