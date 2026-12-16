"use client";

import type {
  ExportCourse,
  ExportMiss,
  ExportPostTarget,
  ExportSession,
  ExportTargetDefinition,
} from "@/lib/export/exportUserData";
import type { OwnedExportRow, RelatedExportRow } from "./trainingExport";
import { supabase } from "@/lib/supabase/client";

// Never silently export only the API's default first page.
async function readExportRows(query: any, orderColumn = "id") {
  const rows: any[] = [];
  for (let start = 0; start < 1000000; start += 500) {
    const { data, error } = await query.order(orderColumn).range(start, start + 499);
    if (error) return { data: null, error };
    rows.push(...(data || []));
    if (!data || data.length < 500) return { data: rows, error: null };
  }
  throw new Error("Export exceeded its safe row limit. No partial file was created.");
}

export async function exportMyDataForCurrentUser() {
  const { data: u, error: userError } = await supabase.auth.getUser();
  if (userError) throw userError;
  if (!u.user) return { authenticated: false as const };

  const { data: sessionData, error: sessionError } = await readExportRows(supabase
    .from("sessions")
    .select("*")
    .eq("user_id", u.user.id)
    .order("created_at", { ascending: false })
    .returns<ExportSession[]>());
  if (sessionError) throw sessionError;

  const exportSessions = sessionData || [];
  const sessionIds = exportSessions.map((session) => session.id);
  let exportCourses: ExportCourse[] = [];
  let exportMisses: ExportMiss[] = [];
  let exportTargetDefinitions: ExportTargetDefinition[] = [];
  let exportPostTargets: ExportPostTarget[] = [];

  for (let offset = 0; offset < sessionIds.length; offset += 100) {
    const ownedIds = sessionIds.slice(offset, offset + 100);
    const [coursesResult, missesResult, definitionsResult, postTargetsResult] =
      await Promise.all([
        readExportRows(supabase
          .from("session_courses")
          .select("session_id,course_number,fitasc_scheme,compak_programme_type,compak_conflict_resolution,shooter_number,start_plate")
          .in("session_id", ownedIds)
          .order("course_number")
          .returns<ExportCourse[]>()),
        readExportRows(supabase
          .from("misses")
          .select("session_id,course_number,plate,target_number,target_label,target_type,base_presentation,actual_presentation,presented_pair_label,shooting_order_label,is_reversed_order,missed_target,where_miss,main_reason,target_read,comment,first_where_miss,first_main_reason,first_target_read,first_comment,second_where_miss,second_main_reason,second_target_read,second_comment,created_at")
          .in("session_id", ownedIds)
          .order("created_at")
          .returns<ExportMiss[]>()),
        readExportRows(supabase
          .from("session_target_definitions")
          .select("session_id,course_number,machine,target_type,direction,angle,speed,distance,difficulty,notes")
          .in("session_id", ownedIds)
          .order("course_number")
          .returns<ExportTargetDefinition[]>()),
        readExportRows(supabase
          .from("session_post_targets")
          .select("session_id,post_number,target_position,presentation_number,presentation_type,position_in_presentation,target_label,target_type,direction,angle,speed,distance,difficulty,notes")
          .in("session_id", ownedIds)
          .order("post_number")
          .order("target_position")
          .returns<ExportPostTarget[]>()),
      ]);

    if (coursesResult.error) throw coursesResult.error;
    if (missesResult.error) throw missesResult.error;
    if (definitionsResult.error) throw definitionsResult.error;
    if (postTargetsResult.error) throw postTargetsResult.error;

    exportCourses.push(...(coursesResult.data || []));
    exportMisses.push(...(missesResult.data || []));
    exportTargetDefinitions.push(...(definitionsResult.data || []));
    exportPostTargets.push(...(postTargetsResult.data || []));
  }

  // Ownership is narrower than shared-sheet read permission: never export a
  // different owner's sheet merely because its programme is visible in the app.
  const [practiceResult, sheetsResult, importsResult] = await Promise.all([
    readExportRows(supabase.from("training_logs").select("id,owner_user_id,date,targets_fired,hits,discipline,location,notes,source_type,created_at,updated_at,upgraded_session_id,upgraded_at,equipment_snapshot").eq("owner_user_id", u.user.id)),
    readExportRows(supabase.from("training_score_sheets").select("id,owner_user_id,title,session_date,location,discipline,session_type,number_of_posts,targets_per_post,total_targets,expected_targets_by_post,compak_scheme_id,compak_shooting_mode,compak_rotation_mode,programme_snapshot,competition_status,competition_finalized_at,created_at,updated_at").eq("owner_user_id", u.user.id)),
    readExportRows(supabase.from("training_scorecard_import_receipts").select("owner_user_id,import_key,score_sheet_id,request_hash,created_at").eq("owner_user_id", u.user.id), "import_key"),
  ]);
  for (const result of [practiceResult, sheetsResult, importsResult]) if (result.error) throw result.error;
  const ownedSheets: OwnedExportRow[] = sheetsResult.data || [];
  const sheetIds = ownedSheets.map(sheet => sheet.id);
  const sheetShooters: RelatedExportRow[] = [], sheetScores: RelatedExportRow[] = [], sheetTargets: RelatedExportRow[] = [];
  for (let offset = 0; offset < sheetIds.length; offset += 100) {
    const ids = sheetIds.slice(offset, offset + 100);
    const results = await Promise.all([
      readExportRows(supabase.from("training_score_sheet_shooters").select("id,score_sheet_id,shooter_name,display_order,total_score,created_at,updated_at").in("score_sheet_id", ids)),
      readExportRows(supabase.from("training_score_sheet_scores").select("id,score_sheet_id,shooter_id,post_number,score,max_score,created_at,updated_at").in("score_sheet_id", ids)),
      readExportRows(supabase.from("training_score_sheet_target_results").select("id,score_sheet_id,shooter_id,post_number,target_number,result,created_at,updated_at").in("score_sheet_id", ids)),
    ]);
    for (const result of results) if (result.error) throw result.error;
    sheetShooters.push(...(results[0].data || [])); sheetScores.push(...(results[1].data || [])); sheetTargets.push(...(results[2].data || []));
  }

  const { exportFileName, exportUserDataToExcel } = await import("@/lib/export/exportUserData");
  await exportUserDataToExcel(
    {
      exportOwnerId: u.user.id,
      practiceLogs: practiceResult.data || [], scoreSheets: ownedSheets,
      sheetShooters, sheetScores, sheetTargets, scorecardImports: importsResult.data || [],
      sessions: exportSessions,
      courses: exportCourses,
      misses: exportMisses,
      targetDefinitions: exportTargetDefinitions,
      postTargets: exportPostTargets,
    },
    exportFileName(),
  );

  return { authenticated: true as const };
}
