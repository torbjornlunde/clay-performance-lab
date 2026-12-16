/** Personal recorded volume, never the number of targets in an unused programme. */
export type VolumeSheet = { id: string; owner_user_id: string; session_date: string; discipline: string | null; session_type: string; number_of_posts: number; targets_per_post: number; total_targets: number; expected_targets_by_post?: number[] | null };
export type VolumeShooter = { id: string; score_sheet_id: string; linked_user_id: string | null; shooter_name: string };
export type VolumeScore = { score_sheet_id: string; shooter_id: string; post_number: number; score: number; max_score: number };
export type VolumeTarget = { score_sheet_id: string; shooter_id: string; post_number: number; target_number: number; result: string };
export type RecordedVolume = { date: string; targets_fired: number; hits: number | null; kind: "practice_log" | "training_score_sheet"; discipline: string | null; partial?: boolean };
export type SheetVolumeCoverage = { id: string; date: string; discipline: string | null; status: "complete" | "partial" | "blank" | "unattributed" | "invalid"; recordedTargets: number };
const whole = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
const nameKey = (name: string) => name.normalize("NFKC").trim().replace(/\s+/g," ").toLocaleLowerCase("en");

export function recordedSheetVolume(input: { userId: string; profileName: string; sheets: VolumeSheet[]; shooters: VolumeShooter[]; scores: VolumeScore[]; targets: VolumeTarget[] }) {
  const logs: RecordedVolume[] = [], coverage: SheetVolumeCoverage[] = [];
  for (const sheet of input.sheets) {
    if (!["training","shared_training"].includes(sheet.session_type)) continue;
    const report = (status: SheetVolumeCoverage["status"], recordedTargets = 0) => coverage.push({ id: sheet.id, date: sheet.session_date, discipline: sheet.discipline, status, recordedTargets });
    const participants = input.shooters.filter(row => row.score_sheet_id === sheet.id);
    const linked = participants.filter(row => row.linked_user_id === input.userId);
    const matched = linked.length ? linked : sheet.owner_user_id === input.userId && nameKey(input.profileName) ? participants.filter(row => !row.linked_user_id && nameKey(row.shooter_name) === nameKey(input.profileName)) : [];
    // Owning or viewing a score sheet does not establish that its owner shot it.
    if (matched.length !== 1) { report("unattributed"); continue; }
    const shooter = matched[0];
    const posts = sheet.number_of_posts;
    if (!whole(posts) || posts < 1 || posts > 1000 || !whole(sheet.total_targets) || sheet.total_targets < 1) { report("invalid"); continue; }
    const expected = sheet.expected_targets_by_post == null ? (whole(sheet.targets_per_post) && sheet.targets_per_post > 0 ? Array(posts).fill(sheet.targets_per_post) as number[] : []) : sheet.expected_targets_by_post;
    if (!Array.isArray(expected) || expected.length !== posts || expected.some(n => !whole(n) || n < 1) || expected.reduce((a,b)=>a+b,0) !== sheet.total_targets) { report("invalid"); continue; }
    const scores = input.scores.filter(row => row.score_sheet_id === sheet.id && row.shooter_id === shooter.id);
    const targets = input.targets.filter(row => row.score_sheet_id === sheet.id && row.shooter_id === shooter.id);
    let recorded = 0, hits = 0, invalid = false;
    if ([...scores,...targets].some(row => !whole(row.post_number) || row.post_number < 1 || row.post_number > posts)) invalid = true;
    for (let post = 1; post <= posts; post++) {
      const max = expected[post-1], marks = targets.filter(row => row.post_number === post), totals = scores.filter(row => row.post_number === post);
      if (marks.length) {
        const byPosition = new Map<number, Set<string>>();
        for (const mark of marks) {
          if (!whole(mark.target_number) || mark.target_number < 1 || mark.target_number > max || !["hit","miss"].includes(mark.result)) { invalid = true; continue; }
          const values = byPosition.get(mark.target_number) || new Set<string>(); values.add(mark.result); byPosition.set(mark.target_number,values);
        }
        let postHits = 0, postRecorded = 0;
        for (const values of byPosition.values()) {
          if (values.size !== 1) { invalid = true; continue; }
          postRecorded++; if (values.has("hit")) postHits++;
        }
        recorded += postRecorded; hits += postHits;
        // Individual marks are the recorded evidence. Stale aggregate totals do not fill unknown positions.
        if (postRecorded === max && totals.some(row => row.score !== postHits || row.max_score !== max)) invalid = true;
      } else if (totals.length) {
        const first = totals[0];
        if (totals.some(row => row.score !== first.score || row.max_score !== first.max_score) || !whole(first.score) || first.score > max || first.max_score !== max) { invalid = true; continue; }
        // Existing score-sheet convention: positive post totals are legacy complete posts.
        // Zero is also the persisted default for a blank post, so cannot prove an all-miss post.
        if (first.score > 0) { recorded += max; hits += first.score; }
      }
    }
    const status = invalid ? "invalid" : recorded === sheet.total_targets ? "complete" : recorded ? "partial" : "blank";
    report(status,recorded);
    if (recorded) logs.push({ date: sheet.session_date, targets_fired: recorded, hits, kind: "training_score_sheet", discipline: sheet.discipline, partial: status !== "complete" });
  }
  return { logs, coverage };
}
