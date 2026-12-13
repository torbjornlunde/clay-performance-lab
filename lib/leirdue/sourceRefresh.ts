import { parseLeirdueManualResultLink } from "@/lib/leirdue/parser";
import { extractLeirdueSourceIdentifiers, normalizeLeirdueName } from "@/lib/leirdue/normalize";
import type { LeirdueCandidate } from "@/lib/leirdue/types";

export type LeirdueSourceField = "own_score" | "winning_score" | "total_targets" | "placement" | "name" | "competition_date" | "discipline" | "shooting_ground" | "shooter_class" | "source_url" | "liste_id";
export type LeirdueSourceDiff = { field: LeirdueSourceField; label: string; currentValue: string | number | null; sourceValue: string | number | null; changed: boolean; safeToApply: boolean };
export type LeirdueSourceRefreshStatus = "no_changes" | "changed" | "could_not_match" | "fetch_failed" | "not_linked";

export type LeirdueRefreshSession = {
  id: string;
  name: string | null;
  competition_date: string | null;
  discipline: string | null;
  shooting_ground: string | null;
  own_score: number | null;
  winning_score: number | null;
  total_targets: number | null;
  leirdue_result_url: string | null;
  notes: string | null;
  import_log?: string | null;
  import_metadata?: Record<string,unknown> | null;
};

export function leirdueImportDetail(notes: string | null | undefined, key: string) {
  if (typeof notes !== "string") return null;
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = notes.match(new RegExp(`(?:^|\\. )${escapedKey}:\\s*([\\s\\S]*?)(?=\\. [a-z_]+:|$)`, "i"));
  return match?.[1]?.trim() || null;
}

function sessionSourceDetail(session:LeirdueRefreshSession,key:string) {
  const fields:Record<string,string>={shooter_name:"shooterName",shooter_class:"shooterClass",placement:"placement",liste_id:"listeId",source_url:"sourceUrl"};
  const value=session.import_metadata?.[fields[key]];
  return typeof value==="string" || typeof value==="number" ? String(value) : leirdueImportDetail(session.import_log || session.notes,key);
}
export function leirdueSourceUrlForSession(session: LeirdueRefreshSession) {
  const url = session.leirdue_result_url || sessionSourceDetail(session, "source_url");
  return url && /^https?:\/\/(www\.)?leirdue\.net\//i.test(url) ? url : null;
}

function asNumber(value: unknown) { return typeof value === "number" && Number.isFinite(value) ? value : null; }
function normText(value: string | null | undefined) { return (value || "").trim().toLowerCase(); }
function eq(a: unknown, b: unknown) { return (a ?? null) === (b ?? null); }
function hasUsableSourceValue(value: string | number | null) { return value !== null && (typeof value !== "string" || value.trim().length > 0); }
export function sourceFieldIsProtected(session: LeirdueRefreshSession, field: string) {
  const stored = Array.isArray(session.import_metadata?.correctedFields) ? session.import_metadata.correctedFields : [];
  const corrected = new Set([...stored,...(leirdueImportDetail(session.import_log || session.notes,"user_corrected_fields") || "").split(",").map(value=>value.trim())]);
  const names:Record<string,string>={own_score:"ownScore",winning_score:"winningScore",total_targets:"totalTargets",competition_date:"date",shooting_ground:"shootingGround"};
  return corrected.has(names[field] || field);
}
export function sourceFieldDiff(field: LeirdueSourceField, label: string, currentValue: string | number | null, sourceValue: string | number | null, safeToApply = true): LeirdueSourceDiff {
  return { field, label, currentValue: currentValue ?? null, sourceValue: sourceValue ?? null, changed: !eq(currentValue, sourceValue), safeToApply: safeToApply && hasUsableSourceValue(sourceValue) };
}

export function matchLeirdueSourceCandidate(session: LeirdueRefreshSession, candidates: LeirdueCandidate[]) {
  const savedShooter = sessionSourceDetail(session, "shooter_name");
  const savedClass = sessionSourceDetail(session, "shooter_class");
  const savedPlacement = Number(sessionSourceDetail(session, "placement"));
  const ids = extractLeirdueSourceIdentifiers(leirdueSourceUrlForSession(session) || "");
  const normalizedSavedShooter = normalizeLeirdueName(savedShooter || "");
  if (!normalizedSavedShooter) return null;
  let best: { candidate: LeirdueCandidate; score: number } | null = null;
  let tied = false;
  for (const candidate of candidates) {
    if (normalizeLeirdueName(candidate.shooterName || "") !== normalizedSavedShooter) continue;
    if (ids.listeId && candidate.listeId !== ids.listeId) continue;
    let score = 0;
    if (ids.listeId && candidate.listeId === ids.listeId) score += 2;
    score += 5;
    if (Number.isFinite(savedPlacement) && candidate.placement === savedPlacement) score += 2;
    if (session.own_score !== null && candidate.ownScore === session.own_score) score += 2;
    if (session.total_targets !== null && candidate.totalTargets === session.total_targets) score += 1;
    if (session.competition_date && candidate.date === session.competition_date) score += 1;
    if (session.discipline && normText(candidate.discipline) === normText(session.discipline)) score += 1;
    if (savedClass && normText(candidate.shooterClass) === normText(savedClass)) score += 1;
    if (!best || score > best.score) { best = { candidate, score }; tied = false; }
    else if (score === best.score) tied = true;
  }
  return best && best.score >= 6 && !tied ? best.candidate : null;
}

export async function refreshLeirdueSource(session: LeirdueRefreshSession) {
  const sourceUrl = leirdueSourceUrlForSession(session);
  if (!sourceUrl) return { status: "not_linked" as const, sourceUrl: null, diffs: [], error: "This saved result is not linked to a Leirdue.net source URL." };
  const year = session.competition_date ? Number(session.competition_date.slice(0, 4)) : null;
  const parsed = await parseLeirdueManualResultLink({ url: sourceUrl, year, selectedDisciplines: session.discipline ? [session.discipline] : undefined });
  if (!parsed.ok) return { status: "fetch_failed" as const, sourceUrl, diffs: [], error: parsed.error || "Could not read the Leirdue.net source." };
  const candidate = matchLeirdueSourceCandidate(session, parsed.candidates);
  if (!candidate) return { status: "could_not_match" as const, sourceUrl, diffs: [], error: "Could not safely match source result." };
  const ids = extractLeirdueSourceIdentifiers(candidate.leirdueUrl || sourceUrl);
  const diffs = [
    sourceFieldDiff("own_score", "Own score", asNumber(session.own_score), asNumber(candidate.ownScore)),
    sourceFieldDiff("winning_score", "Winning score", asNumber(session.winning_score), asNumber(candidate.winningScore)),
    sourceFieldDiff("total_targets", "Total targets", asNumber(session.total_targets), asNumber(candidate.totalTargets)),
    sourceFieldDiff("placement", "Placement", Number(sessionSourceDetail(session, "placement")) || null, asNumber(candidate.placement), false),
    sourceFieldDiff("name", "Event title", session.name, candidate.name),
    sourceFieldDiff("competition_date", "Event date", session.competition_date, candidate.date ?? null),
    sourceFieldDiff("discipline", "Discipline", session.discipline, candidate.discipline),
    sourceFieldDiff("shooting_ground", "Ground / organizer", session.shooting_ground, candidate.shootingGround ?? null),
    sourceFieldDiff("shooter_class", "Class / category", sessionSourceDetail(session, "shooter_class"), candidate.shooterClass ?? null, false),
    sourceFieldDiff("source_url", "Source URL", sourceUrl, candidate.leirdueUrl, false),
    sourceFieldDiff("liste_id", "Liste id", sessionSourceDetail(session, "liste_id"), ids.listeId, false),
  ];
  for(const diff of diffs) if(sourceFieldIsProtected(session,diff.field)) diff.safeToApply=false;
  return { status: diffs.some((item) => item.changed) ? "changed" as const : "no_changes" as const, sourceUrl, diffs, error: null };
}

export function storedSourceDiffsFromSummary(summary: unknown) {
  if (!summary || typeof summary !== "object") return null;
  const status = (summary as { status?: unknown }).status;
  const diffs = (summary as { diffs?: unknown }).diffs;
  if (status !== "changed" || !Array.isArray(diffs)) return null;
  return diffs.filter((item): item is LeirdueSourceDiff => {
    if (!item || typeof item !== "object") return false;
    const diffItem = item as Partial<LeirdueSourceDiff>;
    return typeof diffItem.field === "string" && typeof diffItem.label === "string" && typeof diffItem.changed === "boolean" && typeof diffItem.safeToApply === "boolean";
  });
}

export function applyableSessionPatch(diffs: LeirdueSourceDiff[], selectedFields: string[], session?:LeirdueRefreshSession) {
  const allowed = new Set<LeirdueSourceField>(["own_score", "winning_score", "total_targets", "name", "competition_date", "discipline", "shooting_ground"]);
  const selected = new Set(selectedFields);
  const patch: Record<string, string | number | null> = {};
  for (const item of diffs) if ((!session || !sourceFieldIsProtected(session,item.field)) && item.changed && item.safeToApply && hasUsableSourceValue(item.sourceValue) && allowed.has(item.field) && selected.has(item.field)) patch[item.field] = item.sourceValue;
  return patch;
}

export function sourcePatchStillCurrent(diffs: LeirdueSourceDiff[], patch: Record<string, string | number | null>, session: LeirdueRefreshSession) {
  return diffs.filter((item) => Object.hasOwn(patch, item.field)).every((item) => eq(session[item.field as keyof LeirdueRefreshSession], item.currentValue));
}
