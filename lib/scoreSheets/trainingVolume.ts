import { postEvidence, verifiedProgramme, whole } from "./postEvidence";
/** Personal recorded volume, never the number of targets in an unused programme. */
export type VolumeSheet = { id: string; owner_user_id: string; session_date: string; discipline: string | null; session_type: string; number_of_posts: number; targets_per_post: number; total_targets: number; expected_targets_by_post?: number[] | null };
export type VolumeShooter = { id: string; score_sheet_id: string; linked_user_id: string | null; shooter_name: string };
export type VolumeScore = { score_sheet_id: string; shooter_id: string; post_number: number; score: number; max_score: number };
export type VolumeTarget = { score_sheet_id: string; shooter_id: string; post_number: number; target_number: number; result: string };
export type RecordedVolume = { date: string; targets_fired: number; hits: number | null; kind: "practice_log" | "training_score_sheet"; discipline: string | null; partial?: boolean };
export type SheetVolumeCoverage = { id: string; date: string; discipline: string | null; status: "complete" | "partial" | "blank" | "unattributed" | "invalid"; recordedTargets: number };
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
    const expected = verifiedProgramme(sheet);
    if (!expected) { report("invalid"); continue; }
    const posts = expected.length;
    const scores = input.scores.filter(row => row.score_sheet_id === sheet.id && row.shooter_id === shooter.id);
    const targets = input.targets.filter(row => row.score_sheet_id === sheet.id && row.shooter_id === shooter.id);
    let recorded = 0, hits = 0, invalid = false;
    if ([...scores,...targets].some(row => !whole(row.post_number) || row.post_number < 1 || row.post_number > posts)) invalid = true;
    for (let post = 1; post <= posts; post++) {
      const max = expected[post-1], marks = targets.filter(row => row.post_number === post), totals = scores.filter(row => row.post_number === post);
      const evidence = postEvidence(max, marks, totals);
      recorded += evidence.recorded;
      hits += evidence.hits;
      if (evidence.status === "invalid") invalid = true;
    }
    const status = invalid ? "invalid" : recorded === sheet.total_targets ? "complete" : recorded ? "partial" : "blank";
    report(status,recorded);
    if (recorded) logs.push({ date: sheet.session_date, targets_fired: recorded, hits, kind: "training_score_sheet", discipline: sheet.discipline, partial: status !== "complete" });
  }
  return { logs, coverage };
}
