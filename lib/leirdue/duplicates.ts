import type { LeirdueCandidate, LeirdueDuplicateMatch } from "@/lib/leirdue/types";
import { extractLeirdueSourceIdentifiers, namesLikelyMatch, normalizeLeirdueName } from "@/lib/leirdue/normalize";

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
  import_log?: string | null;
  import_metadata?: Record<string,unknown> | null;
};

function numberOrNull(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function sameNumber(first: unknown, second: unknown) {
  const firstNumber = numberOrNull(first);
  const secondNumber = numberOrNull(second);
  return firstNumber !== null && secondNumber !== null && firstNumber === secondNumber;
}

function sessionHasLeirdueSource(row: LeirdueDuplicateSessionRow) {
  return Boolean(row.leirdue_result_url) || /source:\s*leirdue_net|Leirdue import/i.test(row.notes || "");
}

function noteValue(notes: string | null | undefined, key: string) {
  const match = (notes || "").match(new RegExp(`${key}:\\s*([^\\.]+)`, "i"));
  return match?.[1]?.trim() || null;
}

export function compareLeirdueDuplicate(candidate: LeirdueCandidate, row: LeirdueDuplicateSessionRow): LeirdueDuplicateMatch | null {
  const candidateIds = extractLeirdueSourceIdentifiers(candidate.leirdueUrl);
  const rowIds = extractLeirdueSourceIdentifiers(row.leirdue_result_url);
  const sameUrl = Boolean(candidate.leirdueUrl && row.leirdue_result_url && candidate.leirdueUrl === row.leirdue_result_url);
  const sameSourceIds = Boolean(candidateIds.stevneId && candidateIds.listeId && candidateIds.stevneId === rowIds.stevneId && candidateIds.listeId === rowIds.listeId);
  const sameShooter = namesLikelyMatch((typeof row.import_metadata?.shooterName === "string" ? row.import_metadata.shooterName : noteValue(row.import_log || row.notes, "shooter_name")) || row.name, candidate.shooterName || candidate.name);
  const sameOwnScore = sameNumber(row.own_score, candidate.ownScore);
  const sameTotalTargets = sameNumber(row.total_targets, candidate.totalTargets);
  const sameWinningScore = sameNumber(row.winning_score, candidate.winningScore);

  if ((sameUrl || sameSourceIds) && sameShooter && sameOwnScore && sameTotalTargets) {
    return { id: row.id, exact: true, reason: sameUrl ? "Duplicate reason: same Leirdue source URL + shooter + score." : "Duplicate reason: same source stevne_id + liste_id + shooter + score." };
  }

  const sameDate = Boolean(candidate.date && row.competition_date === candidate.date);
  const sameDiscipline = normalizeLeirdueName(row.discipline || "") === normalizeLeirdueName(candidate.discipline || "");
  const sameEvent = namesLikelyMatch(row.name, candidate.name);

  if (sameDate && sameDiscipline && sameEvent && sameOwnScore && sameShooter) {
    return { id: row.id, exact: sessionHasLeirdueSource(row) && sameTotalTargets, reason: "Possible duplicate: same date + discipline + shooter + total score." };
  }

  if (sameDate && sameDiscipline && sameOwnScore && (sameEvent || sameTotalTargets || sameWinningScore)) {
    return { id: row.id, exact: false, reason: "Possible duplicate: same date + discipline + total score with overlapping event data." };
  }

  return null;
}
