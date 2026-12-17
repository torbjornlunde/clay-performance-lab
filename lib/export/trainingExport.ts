import { postEvidence, verifiedProgramme, whole } from "../scoreSheets/postEvidence";
export type OwnedExportRow = { id: string; owner_user_id: string; [key: string]: unknown };
export type RelatedExportRow = { score_sheet_id: string; [key: string]: unknown };
export type TrainingExportInput = {
  exportOwnerId?: string;
  practiceLogs?: OwnedExportRow[];
  scoreSheets?: OwnedExportRow[];
  sheetShooters?: RelatedExportRow[];
  sheetScores?: RelatedExportRow[];
  sheetTargets?: RelatedExportRow[];
  scorecardImports?: RelatedExportRow[];
};
type Value = string | number | boolean | null;
export type TrainingExportSheet = { name: string; rows: Record<string, Value>[]; headers: string[] };
const cell = (value: unknown): Value => typeof value === "string" || typeof value === "boolean" || typeof value === "number" && Number.isFinite(value) ? value : null;
const structured = (value: unknown) => value == null ? null : JSON.stringify(value);
function percentage(hits: unknown, targets: unknown) {
  return typeof hits === "number" && Number.isSafeInteger(hits) && typeof targets === "number" && Number.isSafeInteger(targets) && targets > 0 && hits >= 0 && hits <= targets ? hits / targets * 100 : null;
}
export function buildTrainingExport(input: TrainingExportInput) {
  const included = input.practiceLogs !== undefined || input.scoreSheets !== undefined || input.sheetShooters !== undefined || input.sheetScores !== undefined || input.sheetTargets !== undefined || input.scorecardImports !== undefined;
  if (!included) return { sheets: [] as TrainingExportSheet[], summary: [] as Record<string, Value>[] };
  if (!input.exportOwnerId) throw new Error("The training export requires an authenticated owner identity.");
  const logs = (input.practiceLogs || []).filter(row => row.owner_user_id === input.exportOwnerId);
  const parents = (input.scoreSheets || []).filter(row => row.owner_user_id === input.exportOwnerId);
  const parentIds = new Set(parents.map(row => row.id));
  const shooters = (input.sheetShooters || []).filter(row => parentIds.has(row.score_sheet_id) && typeof row.id === "string");
  const shooterParents = new Map(shooters.map(row => [row.id, row.score_sheet_id]));
  const related = (rows: RelatedExportRow[]) => rows.filter(row => parentIds.has(row.score_sheet_id) && shooterParents.get(row.shooter_id) === row.score_sheet_id);
  const scores = related(input.sheetScores || []), targets = related(input.sheetTargets || []);
  const checks = [
    ...((input.sheetScores || []).filter(row => parentIds.has(row.score_sheet_id) && shooterParents.get(row.shooter_id) !== row.score_sheet_id).map(row => ({ Table: "Sheet scores", "Record ID": cell(row.id), "Score sheet ID": row.score_sheet_id, Issue: "Shooter relation missing or outside the owned sheet. Record retained in the app; private foreign reference omitted." }))),
    ...((input.sheetTargets || []).filter(row => parentIds.has(row.score_sheet_id) && shooterParents.get(row.shooter_id) !== row.score_sheet_id).map(row => ({ Table: "Sheet targets", "Record ID": cell(row.id), "Score sheet ID": row.score_sheet_id, Issue: "Shooter relation missing or outside the owned sheet. Record retained in the app; private foreign reference omitted." }))),
  ];
  const receipts = (input.scorecardImports || []).filter(row => row.owner_user_id === input.exportOwnerId && parentIds.has(row.score_sheet_id));
  const sheets: TrainingExportSheet[] = [];
  const add = (name: string, headers: string[], rows: Record<string, Value>[]) => sheets.push({ name, headers, rows });
  add("Practice logs", ["Practice log ID","Date","Source type","Targets fired","Recorded hits","Hit %","Discipline","Location","Notes","Detailed session ID","Upgraded at","Equipment snapshot","Created at","Updated at"], logs.map(row => ({
    "Practice log ID": row.id, "Date": cell(row.date), "Source type": cell(row.source_type), "Targets fired": cell(row.targets_fired), "Recorded hits": cell(row.hits), "Hit %": percentage(row.hits,row.targets_fired), "Discipline": cell(row.discipline), "Location": cell(row.location), "Notes": cell(row.notes), "Detailed session ID": cell(row.upgraded_session_id), "Upgraded at": cell(row.upgraded_at), "Equipment snapshot": structured(row.equipment_snapshot), "Created at": cell(row.created_at), "Updated at": cell(row.updated_at),
  })));
  add("Score sheets", ["Score sheet ID","Title","Session date","Session type","Discipline","Location","Number of posts","Planned targets per post","Planned total targets","Expected targets by post","Compak scheme","Compak shooting mode","Compak rotation mode","Programme snapshot","Competition status","Finalized at","Created at","Updated at"], parents.map(row => ({
    "Score sheet ID": row.id, "Title": cell(row.title), "Session date": cell(row.session_date), "Session type": cell(row.session_type), "Discipline": cell(row.discipline), "Location": cell(row.location), "Number of posts": cell(row.number_of_posts), "Planned targets per post": cell(row.targets_per_post), "Planned total targets": cell(row.total_targets), "Expected targets by post": structured(row.expected_targets_by_post), "Compak scheme": cell(row.compak_scheme_id), "Compak shooting mode": cell(row.compak_shooting_mode), "Compak rotation mode": cell(row.compak_rotation_mode), "Programme snapshot": structured(row.programme_snapshot), "Competition status": cell(row.competition_status), "Finalized at": cell(row.competition_finalized_at), "Created at": cell(row.created_at), "Updated at": cell(row.updated_at),
  })));
  add("Sheet shooters", ["Shooter record ID","Score sheet ID","Shooter name","Display order","Stored score total","Created at","Updated at"], shooters.map(row => ({
    "Shooter record ID": cell(row.id), "Score sheet ID": row.score_sheet_id, "Shooter name": cell(row.shooter_name), "Display order": cell(row.display_order), "Stored score total": cell(row.total_score), "Created at": cell(row.created_at), "Updated at": cell(row.updated_at),
  })));
  const programmes = new Map(parents.map(sheet => [sheet.id, verifiedProgramme({
    number_of_posts:sheet.number_of_posts, total_targets:sheet.total_targets,
    targets_per_post:sheet.targets_per_post, expected_targets_by_post:sheet.expected_targets_by_post,
  })]));
  const postKey = (row: RelatedExportRow) => JSON.stringify([row.score_sheet_id,row.shooter_id,row.post_number]);
  function byPost(rows: RelatedExportRow[]) {
    const groups = new Map<string, RelatedExportRow[]>();
    for (const row of rows) {
      const key = postKey(row);
      const group = groups.get(key) || [];
      group.push(row);
      groups.set(key,group);
    }
    return groups;
  }
  const marks = byPost(targets), totals = byPost(scores);
  add("Sheet scores", ["Score record ID","Score sheet ID","Shooter record ID","Post number","Recorded score","Maximum score","Hit %","Created at","Updated at","Coverage","Recorded targets","Stored score"], scores.map(row => {
    const max = whole(row.post_number) ? programmes.get(row.score_sheet_id)?.[row.post_number-1] : undefined;
    const key = postKey(row);
    const evidence = postEvidence(max,
      (marks.get(key) || []).map(m => ({target_number:m.target_number, result:m.result})),
      (totals.get(key) || []).map(t => ({score:t.score, max_score:t.max_score})));
    const complete = evidence.status === "complete";
    return {
      "Score record ID": cell(row.id), "Score sheet ID": row.score_sheet_id, "Shooter record ID": cell(row.shooter_id),
      "Post number": cell(row.post_number), "Recorded score": complete ? evidence.hits : null,
      "Maximum score": cell(row.max_score), "Hit %": complete ? percentage(evidence.hits,max) : null,
      "Created at": cell(row.created_at), "Updated at": cell(row.updated_at),
      "Coverage": evidence.status, "Recorded targets": evidence.recorded || null, "Stored score": cell(row.score),
    };
  }));
  add("Sheet targets", ["Target record ID","Score sheet ID","Shooter record ID","Post number","Target number","Result","Created at","Updated at"], targets.map(row => ({
    "Target record ID": cell(row.id), "Score sheet ID": row.score_sheet_id, "Shooter record ID": cell(row.shooter_id), "Post number": cell(row.post_number), "Target number": cell(row.target_number), "Result": cell(row.result), "Created at": cell(row.created_at), "Updated at": cell(row.updated_at),
  })));
  add("Scorecard imports", ["Score sheet ID","Import key","Reviewed request hash","Created at"], receipts.map(row => ({
    "Score sheet ID": row.score_sheet_id, "Import key": cell(row.import_key), "Reviewed request hash": cell(row.request_hash), "Created at": cell(row.created_at),
  })));
  if (checks.length) add("Export checks",["Table","Record ID","Score sheet ID","Issue"],checks);
  return { sheets, summary: [
    { Metric: "Session summary scope", Value: "Session counts and competition metrics above use the Sessions worksheet. Separate practice logs and owned score sheets are exported below without being counted again as Session records." },
    { Metric: "Training session scope", Value: "Total training sessions counts detailed Training records in Sessions. Score-sheet programme totals are planned targets, not confirmed shots fired." },
    { Metric: "Training log records exported (all source types)", Value: logs.length },
    { Metric: "Simple practice logs not upgraded", Value: logs.filter(row => row.source_type === "simple_training" && !row.upgraded_session_id).length },
    { Metric: "Owned training score sheets (including unfinished)", Value: parents.filter(row => row.session_type === "training" || row.session_type === "shared_training").length },
    { Metric: "Other owned score sheets", Value: parents.filter(row => row.session_type !== "training" && row.session_type !== "shared_training").length },
    { Metric: "Score-sheet export scope", Value: "Owned score sheets and their recorded participant scores only. Other owners' shared sheets and private notes are not included." },
  ] as Record<string, Value>[] };
}
