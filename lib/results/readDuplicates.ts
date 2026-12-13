import type { SupabaseClient } from "@supabase/supabase-js";
import { readAllRows } from "../data/readRows";
import { potentialCompetitionDuplicate, type CompetitionIdentity, type DuplicateCompetitionRow } from "./duplicates";
export async function readCompetitionDuplicates(supabase:SupabaseClient,userId:string,candidate:CompetitionIdentity) {
  if(!candidate.competition_date || !candidate.name?.trim()) return [];
  const rows=await readAllRows<DuplicateCompetitionRow>((from,to)=>supabase.from("sessions").select("id,name,competition_date,discipline,session_type,data_origin,own_score,total_targets").eq("user_id",userId).eq("competition_date",candidate.competition_date!).eq("session_type","Competition").order("id").range(from,to));
  return rows.map(row=>potentialCompetitionDuplicate(candidate,row)).filter((row):row is NonNullable<typeof row>=>row!==null);
}
