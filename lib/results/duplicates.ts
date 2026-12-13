import { canonicalizeDiscipline } from "../disciplines";
import { isStatisticalSession } from "./provenance";

export type CompetitionIdentity = { name?: string | null; competition_date?: string | null; discipline?: string | null; data_origin?: string | null };
export type DuplicateCompetitionRow = CompetitionIdentity & { id: string; session_type?: string | null; own_score?: number | null; total_targets?: number | null };
export type PotentialCompetitionDuplicate = { id: string; name: string; reason: string };
function normalized(value: string | null | undefined) { return (value || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/ø/g,"o").replace(/æ/g,"ae").replace(/[^\p{L}\p{N}]+/gu, " ").trim(); }
/** Event metadata is a review signal, never authority to merge or overwrite results. */
export function potentialCompetitionDuplicate(candidate: CompetitionIdentity, row: DuplicateCompetitionRow): PotentialCompetitionDuplicate | null {
  if (!isStatisticalSession(candidate) || !isStatisticalSession(row) || (row.session_type && row.session_type.toLowerCase()!=="competition")) return null;
  if (!candidate.competition_date || candidate.competition_date.slice(0,10)!==row.competition_date?.slice(0,10)) return null;
  const discipline=canonicalizeDiscipline(candidate.discipline || "");
  if (!discipline || discipline!==canonicalizeDiscipline(row.discipline || "")) return null;
  const title=normalized(candidate.name), existing=normalized(row.name);
  if (!title || !existing) return null;
  const tokens=new Set(title.split(" ")), other=new Set(existing.split(" "));
  const overlap=[...tokens].filter(token=>other.has(token)).length;
  const similar=title===existing || (tokens.size>=2 && other.size>=2 && overlap/Math.max(tokens.size,other.size)>=0.8);
  return similar ? {id:row.id,name:row.name || "Existing competition",reason:"Same competition name, date and discipline. Review the existing record before adding a separate result."} : null;
}
