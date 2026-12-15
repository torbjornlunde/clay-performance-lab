import { leirdueResultSourceIdentity } from "./sourceIdentity";
import { isStatisticalSession } from "../results/provenance";
import { potentialCompetitionDuplicate } from "../results/duplicates";
import type { LeirdueCandidate, LeirdueDuplicateMatch } from "./types";
import { extractLeirdueSourceIdentifiers, namesLikelyMatch, normalizeLeirdueName } from "./normalize";

export type LeirdueDuplicateSessionRow = {
  id: string;
  name: string | null;
  discipline: string | null;
  competition_date: string | null;
  own_score: number | null;
  total_targets: number | null;
  winning_score: number | null;
  leirdue_result_url: string | null;
  notes: string | null;
  session_type?: string | null;
  data_origin?: string | null;
  result_source_provider?: string | null;
  result_source_identity?: string | null;
  import_log?: string | null;
  import_metadata?: Record<string,unknown> | null;
};

function numberOrNull(value: unknown) {
  if(value===null || value===undefined || (typeof value==="string" && !value.trim())) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function sameNumber(first: unknown, second: unknown) {
  const firstNumber = numberOrNull(first);
  const secondNumber = numberOrNull(second);
  return firstNumber !== null && secondNumber !== null && firstNumber === secondNumber;
}

function noteValue(notes: string | null | undefined, key: string) {
  const match = (notes || "").match(new RegExp(`${key}:\\s*([^\\.]+)`, "i"));
  return match?.[1]?.trim() || null;
}

export function compareLeirdueDuplicate(candidate: LeirdueCandidate, row: LeirdueDuplicateSessionRow): LeirdueDuplicateMatch | null {
  // Uniqueness applies to all saved records, including Test/Demo and reclassified sessions.
  if(row.result_source_provider==="leirdue_net" && row.result_source_identity===leirdueResultSourceIdentity(candidate)) return {id:row.id,exact:true,reason:"Already saved with the same Leirdue source identity, including records excluded from statistics."};
  const candidateIds = extractLeirdueSourceIdentifiers(candidate.leirdueUrl);
  const rowIds = extractLeirdueSourceIdentifiers(row.leirdue_result_url);
  const sameUrl = Boolean(candidate.leirdueUrl && row.leirdue_result_url && candidate.leirdueUrl === row.leirdue_result_url);
  const sameSourceIds = Boolean(candidateIds.stevneId && candidateIds.listeId && candidateIds.stevneId === rowIds.stevneId && candidateIds.listeId === rowIds.listeId);
  const storedShooter=(typeof row.import_metadata?.shooterName === "string" ? row.import_metadata.shooterName : noteValue(row.import_log || row.notes, "shooter_name")) || row.name;
  const sameShooter = namesLikelyMatch(storedShooter, candidate.shooterName || candidate.name);
  const exactShooter=Boolean(storedShooter && normalizeLeirdueName(storedShooter)===normalizeLeirdueName(candidate.shooterName || candidate.name));
  const sameOwnScore = sameNumber(row.own_score, candidate.ownScore);
  const sameTotalTargets = sameNumber(row.total_targets, candidate.totalTargets);
  const sameWinningScore = sameNumber(row.winning_score, candidate.winningScore);

  const sameDate = Boolean(candidate.date && row.competition_date === candidate.date);
  const sameDiscipline = normalizeLeirdueName(row.discipline || "") === normalizeLeirdueName(candidate.discipline || "");
  if ((sameUrl || sameSourceIds) && exactShooter && sameDate && sameDiscipline) {
    return { id: row.id, exact: true, reason: sameUrl ? "Duplicate reason: same Leirdue source URL + shooter + date + discipline." : "Duplicate reason: same source stevne_id + liste_id + shooter + date + discipline." };
  }

  if(!isStatisticalSession(row) || (row.session_type && row.session_type.toLowerCase()!=="competition")) return null;

  const sameEvent = namesLikelyMatch(row.name, candidate.name);

  if (sameDate && sameDiscipline && sameEvent && sameOwnScore && sameShooter) {
    return { id: row.id, exact: false, reason: "Possible duplicate: same date + discipline + shooter + total score." };
  }

  if (sameDate && sameDiscipline && sameOwnScore && (sameEvent || sameTotalTargets || sameWinningScore)) {
    return { id: row.id, exact: false, reason: "Possible duplicate: same date + discipline + total score with overlapping event data." };
  }

  const crossMethod=potentialCompetitionDuplicate({name:candidate.name,competition_date:candidate.date,discipline:candidate.discipline},row);
  return crossMethod ? {id:row.id,exact:false,reason:crossMethod.reason} : null;
}
