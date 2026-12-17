export const whole = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;

type Programme = { number_of_posts?: unknown; total_targets?: unknown; expected_targets_by_post?: unknown; targets_per_post?: unknown };
export function verifiedProgramme(sheet: Programme): number[] | null {
  const posts = sheet.number_of_posts;
  if (!whole(posts) || posts < 1 || posts > 1000 || !whole(sheet.total_targets) || sheet.total_targets < 1) return null;
  const expected = sheet.expected_targets_by_post == null
    ? (whole(sheet.targets_per_post) && sheet.targets_per_post > 0 ? Array(posts).fill(sheet.targets_per_post) : [])
    : sheet.expected_targets_by_post;
  if (!Array.isArray(expected) || expected.length !== posts || expected.some(n => !whole(n) || n < 1)) return null;
  return expected.reduce((a,b) => a+b,0) === sheet.total_targets ? expected : null;
}

type Mark = { target_number?: unknown; result?: unknown };
type Total = { score?: unknown; max_score?: unknown };
/** Complete post percentages require a known programme and consistent evidence.
 * On partial or conflicting posts, retain only unambiguous individual marks as minimum volume. */
export function postEvidence(max: number | undefined, marks: Mark[], totals: Total[]) {
  if (!whole(max) || max < 1) return { status: "invalid", recorded: 0, hits: 0 };
  let invalid = totals.some(t => !whole(t.score) || t.score > max || t.max_score !== max || t.score !== totals[0].score);
  const byPosition = new Map<number, Set<string>>();
  for (const mark of marks) {
    const n = mark.target_number, value = mark.result;
    if (!whole(n) || n < 1 || n > max || (value !== "hit" && value !== "miss")) {
      invalid = true;
      continue;
    }
    const values = byPosition.get(n) || new Set<string>();
    values.add(value);
    byPosition.set(n, values);
  }
  let hits = 0, recorded = 0;
  for (const values of byPosition.values()) {
    if (values.size !== 1) { invalid = true; continue; }
    recorded++;
    if (values.has("hit")) hits++;
  }
  if (recorded === max && totals.some(t => t.score !== hits)) invalid = true;
  const score = totals[0]?.score;
  // Zero is persisted for blank posts too. Only explicit marks can prove an all-miss post.
  if (!marks.length && !invalid && whole(score) && score > 0) {
    recorded = max;
    hits = score;
  }
  return { status: invalid ? "invalid" : recorded === max ? "complete" : recorded ? "partial" : "blank", recorded, hits };
}
