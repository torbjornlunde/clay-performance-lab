import { buildTrainingExport, type TrainingExportInput } from "./trainingExport";
import { isStatisticalSession } from "../results/provenance";
import { resultScore, resultQualityIssues, winnerPercentage, summarizeResults } from "../results/metrics";
import { totalMisses } from "@/lib/misses/scoring";

export type ExportSession = {
  data_origin?: string | null;
  import_log?: string | null;
  import_metadata?: Record<string,unknown> | null;
  id: string;
  name: string;
  discipline: string;
  session_type: string;
  shooting_format?: string | null;
  course_count?: number | null;
  total_targets?: number | null;
  created_at: string;
  competition_date?: string | null;
  own_score?: number | null;
  winning_score?: number | null;
  calculated_score?: number | null;
  leirdue_result_url?: string | null;
  shooting_ground?: string | null;
  notes?: string | null;
  result_source_provider?: string | null;
  result_source_url?: string | null;
  result_source_competition_id?: string | null;
  result_source_identity?: string | null;
};

export type ExportMiss = {
  session_id: string;
  course_number?: number | null;
  plate?: number | null;
  target_number?: number | null;
  target_label?: string | null;
  target_type?: string | null;
  base_presentation?: string | null;
  actual_presentation?: string | null;
  presented_pair_label?: string | null;
  shooting_order_label?: string | null;
  is_reversed_order?: boolean | null;
  missed_target?: string | null;
  where_miss?: string | null;
  main_reason?: string | null;
  target_read?: string | null;
  comment?: string | null;
  first_where_miss?: string | null;
  first_main_reason?: string | null;
  first_target_read?: string | null;
  first_comment?: string | null;
  second_where_miss?: string | null;
  second_main_reason?: string | null;
  second_target_read?: string | null;
  second_comment?: string | null;
  created_at: string;
};

export type ExportCourse = {
  session_id: string;
  course_number: number;
  fitasc_scheme?: number | null;
  compak_programme_type?: string | null;
  compak_conflict_resolution?: string | null;
  shooter_number?: number | null;
  start_plate?: number | null;
};

export type ExportTargetDefinition = {
  session_id: string;
  course_number: number;
  machine: string;
  target_type?: string | null;
  direction?: string | null;
  angle?: string | null;
  speed?: string | null;
  distance?: string | null;
  difficulty?: string | null;
  notes?: string | null;
};

export type ExportPostTarget = {
  session_id: string;
  post_number: number;
  target_position: number;
  presentation_number: number;
  presentation_type?: string | null;
  position_in_presentation: number;
  target_label?: string | null;
  target_type?: string | null;
  direction?: string | null;
  angle?: string | null;
  speed?: string | null;
  distance?: string | null;
  difficulty?: string | null;
  notes?: string | null;
};

export type ExportUserDataInput = TrainingExportInput & {
  sessions: ExportSession[];
  misses: ExportMiss[];
  courses: ExportCourse[];
  targetDefinitions: ExportTargetDefinition[];
  postTargets?: ExportPostTarget[];
  exportCreatedAt?: Date;
};

type SheetValue = string | number | boolean | null;
type SheetRow = Record<string, SheetValue>;
type WorkbookSheet = { name: string; rows: SheetRow[]; headers: string[] };
type UserDataWorkbook = { sheets: WorkbookSheet[] };

function isUsableNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function cleanExportLabel(value?: string | null) {
  return (
    value
      ?.replace(/equal pair/gi, "Report pair")
      .replace(/repeated pair/gi, "Report pair") || null
  );
}

function formatDateOnly(value?: string | null) {
  if (!value) return null;
  return value.slice(0, 10);
}

function sessionDate(session: ExportSession) {
  return formatDateOnly(session.competition_date || session.created_at);
}

function missCountFor(sessionId: string, misses: ExportMiss[]) {
  return totalMisses(misses.filter((miss) => miss.session_id === sessionId));
}

function scoreUsed(session: ExportSession, misses: ExportMiss[]) {
  return resultScore(session);
}

function performancePercentage(session: ExportSession, misses: ExportMiss[]) {
  return winnerPercentage(session);
}

// Older imports store named metadata in a combined notes field. Extract only
// explicitly named fields and retain the complete original text for traceability.
function importMetadata(session: ExportSession) {
  const notes = session.import_log || session.notes || "";
  const field = (name: string) => notes.match(new RegExp(`(?:^|\\. |\\n)${name}: ([^\\n]*?)(?=\\. [a-z_]+: |\\. Leirdue import: |$)`, "i"))?.[1]?.trim() || null;
  const numeric = (name: string) => { const value = field(name); return value && /^\d+$/.test(value) ? Number(value) : null; };
  const series = field("series_scores")?.split(",").map(value => /^\d+$/.test(value.trim()) ? Number(value.trim()) : null) || [];
  return { source: session.result_source_provider || field("source"), sourceUrl: session.result_source_url || session.leirdue_result_url || field("source_url"), placement: numeric("placement"), shooterClass: field("shooter_class"), confidence: field("confidence"), importedAt: field("imported_at"), correctedFields: field("user_corrected_fields"), series, shootOff: numeric("shoot_off") };
}

function isResultOnly(session: ExportSession, misses: ExportMiss[]) {
  return Boolean(
    isUsableNumber(session.own_score) &&
    isUsableNumber(session.winning_score) &&
    missCountFor(session.id, misses) === 0 &&
    !session.course_count,
  );
}

function addSheet(
  workbook: UserDataWorkbook,
  name: string,
  rows: SheetRow[],
  headers: string[],
) {
  workbook.sheets.push({ name, rows, headers });
}

export function createUserDataWorkbook(input: ExportUserDataInput) {
  const allowedIds = new Set(input.sessions.map(session=>session.id));
  input = {...input, misses: input.misses.filter(row=>allowedIds.has(row.session_id)), courses: input.courses.filter(row=>allowedIds.has(row.session_id)), targetDefinitions: input.targetDefinitions.filter(row=>allowedIds.has(row.session_id)), postTargets: (input.postTargets || []).filter(row=>allowedIds.has(row.session_id))};
  const exportCreatedAt = input.exportCreatedAt || new Date();
  const workbook: UserDataWorkbook = { sheets: [] };
  const sessionsById = new Map(
    input.sessions.map((session) => [session.id, session]),
  );
  const sortedSessions = input.sessions
    .slice()
    .sort((a, b) =>
      String(sessionDate(b)).localeCompare(String(sessionDate(a))),
    );
  const maximumSeries = sortedSessions.reduce((maximum,session)=>Math.max(maximum,importMetadata(session).series.length),0);
  const seriesHeaders = Array.from({length: maximumSeries}, (_,index)=>`Series ${index + 1}`);
  const statisticsSessions = sortedSessions.filter(isStatisticalSession);
  const statisticIds = new Set(statisticsSessions.map(session=>session.id));
  const statisticsMisses = input.misses.filter(miss=>statisticIds.has(miss.session_id));
  const performanceValues = statisticsSessions
    .filter((session) => session.session_type === "Competition")
    .map((session) => performancePercentage(session, input.misses))
    .filter((value): value is number => value !== null);

  addSheet(
    workbook,
    "Sessions",
    sortedSessions.map((session) => ({
      "Session ID": session.id,
      "Record type": session.data_origin || "actual",
      "Technical import log": session.import_log || null,
      "Structured import metadata": Object.keys(session.import_metadata || {}).length ? JSON.stringify(session.import_metadata) : null,
      "Data quality": resultQualityIssues(session).join(" ") || (session.total_targets == null ? "Target count unknown" : null),
      Date: sessionDate(session),
      Name: session.name,
      Discipline: session.discipline,
      "Shooting ground": session.shooting_ground || null,
      "Session type": session.session_type,
      "Shooting format": session.shooting_format || null,
      "Total targets": session.total_targets ?? null,
      "Own score": session.own_score ?? null,
      "Calculated score": session.calculated_score ?? null,
      "Validated score used": scoreUsed(session,input.misses),
      "Winning score": session.winning_score ?? null,
      "Performance %": performancePercentage(session, input.misses),
      "Leirdue URL": session.leirdue_result_url || null,
      "Source provider": importMetadata(session).source,
      "Source URL": importMetadata(session).sourceUrl,
      "Source competition ID": session.result_source_competition_id || null,
      "Source identity": session.result_source_identity || null,
      Placement: importMetadata(session).placement,
      Class: importMetadata(session).shooterClass,
      "Import confidence": importMetadata(session).confidence,
      "Imported at": importMetadata(session).importedAt,
      "User corrected fields": importMetadata(session).correctedFields,
      "Shoot-off score": importMetadata(session).shootOff,
      ...Object.fromEntries(seriesHeaders.map((header,index)=>[header,importMetadata(session).series[index] ?? null])),
      Notes: session.notes || null,
      "Created at": session.created_at,
    })),
    [
      "Session ID", "Record type", "Technical import log", "Structured import metadata",
      "Data quality",
      "Date",
      "Name",
      "Discipline",
      "Shooting ground",
      "Session type",
      "Shooting format",
      "Total targets",
      "Own score", "Calculated score", "Validated score used",
      "Winning score",
      "Performance %",
      "Leirdue URL",
      "Source provider", "Source URL", "Source competition ID", "Source identity",
      "Placement", "Class", "Import confidence", "Imported at", "User corrected fields", "Shoot-off score",
      ...seriesHeaders,
      "Notes",
      "Created at",
    ],
  );

  addSheet(
    workbook,
    "Misses",
    input.misses.map((miss) => {
      const session = sessionsById.get(miss.session_id);
      return {
        "Session ID": miss.session_id,
        "Session name": session?.name || null,
        "Session date": session ? sessionDate(session) : null,
        Discipline: session?.discipline || null,
        "Shooting ground": session?.shooting_ground || null,
        "Course/Post": miss.course_number ?? null,
        "Plate/Stand": miss.plate ?? null,
        "Target number / round if available": miss.target_number ?? null,
        "Target label": miss.target_label || null,
        "Target type": cleanExportLabel(miss.target_type),
        "Base presentation": cleanExportLabel(miss.base_presentation),
        "Actual presentation": cleanExportLabel(
          miss.actual_presentation || miss.target_type,
        ),
        "Presented pair": miss.presented_pair_label || null,
        "Shooting order": miss.shooting_order_label || null,
        "Reversed order": miss.is_reversed_order ? "Yes" : "No",
        "Missed target": cleanExportLabel(miss.missed_target),
        "Where miss": miss.where_miss || null,
        "Main reason": miss.main_reason || null,
        "Target read": miss.target_read || null,
        Comment: miss.comment || null,
        "First target where miss": miss.first_where_miss || null,
        "First target reason": miss.first_main_reason || null,
        "First target read": miss.first_target_read || null,
        "First target comment": miss.first_comment || null,
        "Second target where miss": miss.second_where_miss || null,
        "Second target reason": miss.second_main_reason || null,
        "Second target read": miss.second_target_read || null,
        "Second target comment": miss.second_comment || null,
        "Created at": miss.created_at,
      };
    }),
    [
      "Session ID",
      "Session name",
      "Session date",
      "Discipline",
      "Shooting ground",
      "Course/Post",
      "Plate/Stand",
      "Target number / round if available",
      "Target label",
      "Target type",
      "Base presentation",
      "Actual presentation",
      "Presented pair",
      "Shooting order",
      "Reversed order",
      "Missed target",
      "Where miss",
      "Main reason",
      "Target read",
      "Comment",
      "First target where miss",
      "First target reason",
      "First target read",
      "First target comment",
      "Second target where miss",
      "Second target reason",
      "Second target read",
      "Second target comment",
      "Created at",
    ],
  );

  addSheet(
    workbook,
    "Courses",
    input.courses.map((course) => ({
      "Session ID": course.session_id,
        "Session name": sessionsById.get(course.session_id)?.name || null,
      "Shooting ground":
        sessionsById.get(course.session_id)?.shooting_ground || null,
      "Course number": course.course_number,
      "FITASC scheme": course.fitasc_scheme ?? null,
      "Compak programme type": course.compak_programme_type ?? null,
      "Compak discrepancy choice": course.compak_conflict_resolution ?? null,
      "Shooter number": course.shooter_number ?? null,
      "Start plate": course.start_plate ?? null,
    })),
    [
      "Session ID",
      "Session name",
      "Shooting ground",
      "Course number",
      "FITASC scheme",
      "Compak programme type",
      "Compak discrepancy choice",
      "Shooter number",
      "Start plate",
    ],
  );

  addSheet(
    workbook,
    "Target definitions",
    input.targetDefinitions.map((definition) => ({
      "Session ID": definition.session_id,
        "Session name": sessionsById.get(definition.session_id)?.name || null,
      "Shooting ground":
        sessionsById.get(definition.session_id)?.shooting_ground || null,
      "Course number": definition.course_number,
      Machine: definition.machine,
      "Target type": cleanExportLabel(definition.target_type),
      Direction: definition.direction || null,
      Angle: definition.angle || null,
      Speed: definition.speed || null,
      Distance: definition.distance || null,
      Difficulty: definition.difficulty || null,
      Notes: definition.notes || null,
    })),
    [
      "Session ID",
      "Session name",
      "Shooting ground",
      "Course number",
      "Machine",
      "Target type",
      "Direction",
      "Angle",
      "Speed",
      "Distance",
      "Difficulty",
      "Notes",
    ],
  );

  addSheet(
    workbook,
    "Post targets",
    (input.postTargets || []).map((target) => ({
      "Session ID": target.session_id,
        "Session name": sessionsById.get(target.session_id)?.name || null,
      "Shooting ground":
        sessionsById.get(target.session_id)?.shooting_ground || null,
      "Post/Stand number": target.post_number,
      "Target position": target.target_position,
      "Presentation number": target.presentation_number,
      "Presentation type": cleanExportLabel(target.presentation_type),
      "Position in presentation": target.position_in_presentation,
      "Target label": target.target_label || null,
      "Target type": cleanExportLabel(target.target_type),
      Direction: target.direction || null,
      Angle: target.angle || null,
      Speed: target.speed || null,
      Distance: target.distance || null,
      Difficulty: target.difficulty || null,
      Notes: target.notes || null,
    })),
    [
      "Session ID",
      "Session name",
      "Shooting ground",
      "Post/Stand number",
      "Target position",
      "Presentation number",
      "Presentation type",
      "Position in presentation",
      "Target label",
      "Target type",
      "Direction",
      "Angle",
      "Speed",
      "Distance",
      "Difficulty",
      "Notes",
    ],
  );

  addSheet(
    workbook,
    "Summary",
    [
      { Metric: "Excluded test/demo sessions", Value: sortedSessions.length-statisticsSessions.length },
      { Metric: "Total sessions", Value: statisticsSessions.length },
      {
        Metric: "Total competitions",
        Value: statisticsSessions.filter(
          (session) =>
            session.session_type === "Competition",
        ).length,
      },
      {
        Metric: "Total training sessions",
        Value: statisticsSessions.filter(
          (session) =>
            session.session_type === "Training",
        ).length,
      },
      {
        Metric: "Total result-only entries if detectable",
        Value: statisticsSessions.filter((session) =>
          isResultOnly(session, input.misses),
        ).length,
      },
      { Metric: "Total miss registrations", Value: statisticsMisses.length },
      { Metric: "Total misses", Value: totalMisses(statisticsMisses) },
      { Metric: "Sessions with detailed miss registrations", Value: new Set(statisticsMisses.map(miss => miss.session_id)).size },
      { Metric: "Weighted hit % from valid recorded scores", "Value type": "percentage", Value: summarizeResults(statisticsSessions).weightedHitPercentage },
      { Metric: "Scores included in weighted hit %", Value: summarizeResults(statisticsSessions).hitSampleSize },
      { Metric: "Results included in winner-relative average", Value: performanceValues.length },
      {
        Metric: "Average performance % where winning score exists",
        "Value type": "percentage",
        Value: performanceValues.length
          ? performanceValues.reduce((sum, value) => sum + value, 0) /
            performanceValues.length
          : null,
      },
      {
        Metric: "Best performance %",
        "Value type": "percentage",
        Value: performanceValues.length ? performanceValues.reduce((best,value)=>Math.max(best,value), -Infinity) : null,
      },
      { Metric: "Export created at", "Value type": "datetime", Value: exportCreatedAt.toISOString() },
    ],
    ["Metric", "Value"],
  );

  const training = buildTrainingExport(input);
  workbook.sheets.push(...training.sheets);
  const summarySheet = workbook.sheets.find(sheet => sheet.name === "Summary");
  if (summarySheet) summarySheet.rows.push(...training.summary);
  // Excel cells have a text-size limit. Keep oversized notes/snapshots intact
  // in linked chunks rather than producing a workbook that requires repair.
  const longText: SheetRow[] = [];
  for (const sheet of workbook.sheets) for (const [index, row] of sheet.rows.entries()) for (const header of sheet.headers) {
    const value = row[header];
    if (typeof value !== "string" || value.length <= 30000) continue;
    const chunks: string[] = [];
    for (let start = 0; start < value.length;) {
      let end = Math.min(start + 30000, value.length);
      const last = value.charCodeAt(end - 1);
      if (end < value.length && last >= 0xd800 && last <= 0xdbff) end -= 1;
      chunks.push(value.slice(start,end)); start = end;
    }
    chunks.forEach((text, part) => longText.push({ Worksheet: sheet.name, Row: index + 2, Column: header, Part: part + 1, Parts: chunks.length, Text: text }));
    row[header] = `See Long text: ${sheet.name}, row ${index + 2}, column ${header} (${chunks.length} parts).`;
  }
  if (longText.length) addSheet(workbook,"Long text",longText,["Worksheet","Row","Column","Part","Parts","Text"]);
  return workbook;
}

export async function exportUserDataToExcel(
  input: ExportUserDataInput,
  filename: string,
) {
  const bytes = await createUserDataXlsx(input);
  const blob = new Blob([new Uint8Array(bytes)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

const timestampHeaders = new Set(["Created at", "Imported at", "Updated at", "Upgraded at", "Finalized at"]);
const dateHeaders = new Set(["Date", "Session date"]);

// JSZip can split a UTF-16 surrogate pair when ExcelJS streams shared
// strings in 16 KiB blocks. Protect non-BMP characters (and the escape
// character itself) until the complete XML can be encoded as UTF-8.
const escapeMarker = "\uE000";
function protectText(value: string) {
  return value.replace(/[\uE000\u{10000}-\u{10FFFF}]/gu, char =>
    escapeMarker + char.codePointAt(0)!.toString(16) + ".");
}

// ExcelJS 4.4 emits its default Calibri font out of sequence for the
// Office Open XML validator. Only change that exact generated font.
// JSZip reuses the compressed worksheet entries without parsing their data.
async function finalizeExcelPackage(bytes: ArrayBuffer, restoreText: boolean) {
  const { default: JSZip } = await import("jszip");
  const zip = await JSZip.loadAsync(bytes);
  const styles = zip.file("xl/styles.xml");
  const xml = await styles?.async("string");
  const original = '<font><color theme="1"/><family val="2"/><scheme val="minor"/><sz val="11"/><name val="Calibri"/></font>';
  const ordered = '<font><sz val="11"/><color theme="1"/><name val="Calibri"/><family val="2"/><scheme val="minor"/></font>';
  if (xml?.includes(original)) zip.file("xl/styles.xml", xml.replace(original, ordered));
  if (restoreText) {
    const strings = zip.file("xl/sharedStrings.xml");
    if (!strings) throw new Error("Missing Excel shared strings.");
    const text = new TextDecoder().decode(await strings.async("uint8array"));
    const restored = text.replace(/\uE000([0-9a-f]{4,6})\./g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)));
    zip.file("xl/sharedStrings.xml", new TextEncoder().encode(restored));
  }
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

export async function createUserDataXlsx(input: ExportUserDataInput) {
  const { default: ExcelJS } = await import("exceljs");
  const data = createUserDataWorkbook(input);
  const workbook = new ExcelJS.Workbook();
  let restoreText = false;
  for (const sheet of data.sheets) {
    const worksheet = workbook.addWorksheet(sheet.name);
    worksheet.columns = sheet.headers.map((header) => {
      const minimum = timestampHeaders.has(header) ? 24 : 16;
      const width = sheet.name === "Summary" ? (header === "Metric" ? 56 : 62) : Math.min(48, Math.max(minimum, header.length + 3));
      return { header, key: header, width };
    });
    for (const row of sheet.rows) {
      const added = worksheet.addRow(sheet.headers.map((header) => {
        const value = row[header] ?? null;
        if ((dateHeaders.has(header) || timestampHeaders.has(header)) && typeof value === "string" && /^\d{4}-\d{2}-\d{2}(?:T|$)/.test(value)) {
          const date = new Date(value); if (Number.isFinite(date.getTime())) return date;
        }
        if (typeof value === "string") {
          const safe = protectText(value);
          if (safe !== value) restoreText = true;
          return safe;
        }
        return ["Performance %", "Hit %"].includes(header) && typeof value === "number" ? value / 100 : value;
      }));
      if (sheet.name === "Summary") {
        added.getCell(1).alignment = { wrapText: true, vertical: "top" };
        added.getCell(2).alignment = { wrapText: true, vertical: "top" };
      }
      if (sheet.name === "Summary" && row["Value type"] === "percentage" && typeof row.Value === "number") {
        added.getCell(2).value = row.Value / 100; added.getCell(2).numFmt = "0.00%";
      } else if (sheet.name === "Summary" && row["Value type"] === "datetime" && typeof row.Value === "string") {
        const date = new Date(row.Value);
        if (Number.isFinite(date.getTime())) { added.getCell(2).value = date; added.getCell(2).numFmt = "yyyy-mm-dd hh:mm:ss"; }
      }
    }
    sheet.headers.forEach((header,index) => {
      if (["Performance %", "Hit %"].includes(header)) worksheet.getColumn(index+1).numFmt = "0.00%";
      if (dateHeaders.has(header) || timestampHeaders.has(header)) worksheet.getColumn(index+1).numFmt = timestampHeaders.has(header) ? "yyyy-mm-dd hh:mm:ss" : "yyyy-mm-dd";
    });
    worksheet.views = [{ state: "frozen", ySplit: 1 }];
    worksheet.getRow(1).font = { bold: true };
  }
  return finalizeExcelPackage(await workbook.xlsx.writeBuffer(), restoreText);
}

export function exportFileName(date = new Date()) {
  return `clay-performance-lab-export-${date.toISOString().slice(0, 10)}.xlsx`;
}
