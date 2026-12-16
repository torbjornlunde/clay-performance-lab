import { readAllRows, readSessionChildren } from "../data/readRows";
import { recordedSheetVolume, type VolumeSheet, type VolumeShooter, type VolumeScore, type VolumeTarget } from "./trainingVolume";

/** RLS applies to every query; a shared sheet contributes only an explicitly linked self row. */
export async function readTrainingSheetVolume(db: any, userId: string, today: string) {
  const [sheets, profileResult] = await Promise.all([
    readAllRows<VolumeSheet>((from,to) => db.from("training_score_sheets").select("id,owner_user_id,session_date,discipline,session_type,number_of_posts,targets_per_post,total_targets,expected_targets_by_post").in("session_type", ["training", "shared_training"]).lte("session_date",today).order("id").range(from,to)),
    db.from("shooter_profiles").select("first_name,last_name,shooter_name").eq("user_id",userId).maybeSingle(),
  ]);
  if (profileResult.error) throw profileResult.error;
  const p = profileResult.data;
  const profileName = p?.first_name?.trim() && p?.last_name?.trim() ? `${p.first_name.trim()} ${p.last_name.trim()}` : p?.shooter_name || "";
  const ids = sheets.map(sheet => sheet.id);
  const [shooters,scores,targets] = await Promise.all([
    readSessionChildren<VolumeShooter>(ids,(batch,from,to) => db.from("training_score_sheet_shooters").select("id,score_sheet_id,linked_user_id,shooter_name").in("score_sheet_id",batch).order("id").range(from,to)),
    readSessionChildren<VolumeScore>(ids,(batch,from,to) => db.from("training_score_sheet_scores").select("id,score_sheet_id,shooter_id,post_number,score,max_score").in("score_sheet_id",batch).order("id").range(from,to)),
    readSessionChildren<VolumeTarget>(ids,(batch,from,to) => db.from("training_score_sheet_target_results").select("id,score_sheet_id,shooter_id,post_number,target_number,result").in("score_sheet_id",batch).order("id").range(from,to)),
  ]);
  return recordedSheetVolume({ userId, profileName, sheets, shooters, scores, targets });
}
