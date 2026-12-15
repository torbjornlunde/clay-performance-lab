import { sharedCacheNeedsSourceRefresh } from "../leirdue/cacheEvidence";
import { normalizeDisciplineGroup, type LeirdueResultRow } from "./coachReportEvidence";

export type CoachReportLeirdueCompetitionContext = { id: string; name?: string | null; discipline?: string | null; competition_date?: string | null; shooting_ground?: string | null; leirdue_result_url?: string | null; event_id?: string | null; liste_id?: string | null };
export type CoachReportLeirdueContextResult = { status: "available" | "unavailable"; rows: LeirdueResultRow[]; errors: string[]; message?: string };

type SupabaseLike = { from(table: string): any };
type QuerySpec = { table: "leirdue_shared_shooter_results" | "leirdue_parsed_result_cache"; filters: Record<string, string>; sessionId: string };

const PAGE_SIZE = 1000;
function clean(value: unknown) { return String(value ?? "").trim(); }
function lower(value: unknown) { return clean(value).toLowerCase(); }
function sessionDate(session: CoachReportLeirdueCompetitionContext) { return String(session.competition_date || "").slice(0, 10); }

export function normalizeLeirdueUrl(value: unknown) {
  const raw = clean(value);
  if (!raw) return "";
  try {
    const url = new URL(raw);
    url.protocol = "https:";
    url.hostname = url.hostname.replace(/^www\./i, "").toLowerCase();
    const params = [...url.searchParams.entries()].sort(([a], [b]) => a.localeCompare(b));
    url.search = "";
    for (const [key, val] of params) url.searchParams.append(key, val);
    url.hash = "";
    return url.toString().replace(/\/$/, "");
  } catch { return raw.replace(/^http:/i, "https:").replace(/\/$/, ""); }
}
export function leirdueIdsFromUrl(value: unknown) {
  try { const url = new URL(clean(value)); return { event_id: url.searchParams.get("stevne") || url.searchParams.get("event_id") || null, liste_id: url.searchParams.get("liste_id") || null }; }
  catch { return { event_id: null, liste_id: null }; }
}
function sourceUrlVariants(value: unknown) {
  const raw = clean(value); const normalized = normalizeLeirdueUrl(raw);
  return [...new Set([raw, normalized, raw.replace(/^http:/i, "https:"), raw.replace(/^https:/i, "http:")].filter(Boolean))];
}
function conservativeTextMatch(row: LeirdueResultRow, session: CoachReportLeirdueCompetitionContext) { const title = lower(row.event_title); const name = lower(session.name); const organizer = lower(row.organizer); const ground = lower(session.shooting_ground); return Boolean((title && name && (title.includes(name) || name.includes(title))) || (organizer && ground && (organizer.includes(ground) || ground.includes(organizer)))); }
function disciplineMatches(row: LeirdueResultRow, session: CoachReportLeirdueCompetitionContext) { return !row.discipline || !session.discipline || normalizeDisciplineGroup(row.discipline) === normalizeDisciplineGroup(session.discipline); }
function eventKey(row: LeirdueResultRow) { return [clean(row.event_id), clean(row.liste_id), normalizeLeirdueUrl(row.source_url), String(row.event_date || "").slice(0, 10), lower(row.event_title), normalizeDisciplineGroup(row.discipline)].join("|"); }
function conservativeEventListKey(row: LeirdueResultRow) { return [clean(row.event_id), clean(row.liste_id), normalizeLeirdueUrl(row.source_url), String(row.event_date || "").slice(0, 10), lower(row.event_title), lower(row.organizer), normalizeDisciplineGroup(row.discipline)].join("|"); }
function resultKey(row: LeirdueResultRow) { const score = typeof row.score === "number" ? row.score : row.own_score; return [eventKey(row), lower(row.normalized_name || row.original_name), score ?? "", row.placement ?? ""].join("|"); }

export function mapSharedLeirdueRow(row: any): LeirdueResultRow { return { event_id: row.event_id ?? null, liste_id: row.liste_id ?? null, normalized_name: row.normalized_name ?? null, original_name: row.original_name ?? null, club: row.club ?? null, placement: row.placement ?? null, score: row.score ?? null, total_targets: row.total_targets ?? null, winning_score: row.winning_score ?? null, discipline: row.discipline ?? null, event_date: row.event_date ?? null, event_title: row.event_title ?? null, organizer: row.organizer ?? null, source_url: row.source_url ?? null, validation_status: sharedCacheNeedsSourceRefresh(row) ? "needs_review" : row.validation_status ?? null }; }
export function mapParsedCacheLeirdueRow(row: any): LeirdueResultRow { return { event_id: row.event_id ?? null, liste_id: row.liste_id ?? null, normalized_name: row.shooter_name_normalized ?? null, original_name: row.shooter_name_display ?? null, club: row.club ?? null, placement: row.placement ?? null, own_score: row.own_score ?? null, total_targets: row.total_targets ?? null, winning_score: row.winning_score ?? null, discipline: row.discipline ?? null, event_date: row.event_date ?? null, event_title: row.event_title ?? null, organizer: row.organizer ?? null, source_url: row.source_url ?? null, is_importable: row.is_importable === true && !sharedCacheNeedsSourceRefresh({parser_version:typeof row.candidate_quality === "string" ? row.candidate_quality.split("/")[2] : null}) }; }

function selectFor(table: QuerySpec["table"]) { return table === "leirdue_shared_shooter_results" ? "event_id,liste_id,normalized_name,original_name,club,placement,score,total_targets,winning_score,discipline,event_date,event_title,organizer,source_url,validation_status,parser_version" : "event_id,liste_id,shooter_name_normalized,shooter_name_display,club,placement,own_score,total_targets,winning_score,discipline,event_date,event_title,organizer,source_url,is_importable,candidate_quality"; }
function mapFor(table: QuerySpec["table"], row: any) { return table === "leirdue_shared_shooter_results" ? mapSharedLeirdueRow(row) : mapParsedCacheLeirdueRow(row); }

async function fetchAllRows(supabase: SupabaseLike, spec: QuerySpec, signal?:AbortSignal) {
  const rows: LeirdueResultRow[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    if(signal?.aborted) throw new Error("Context cancelled");
    if(from>=20000) throw new Error("Context field exceeded the safe page limit");
    let query = supabase.from(spec.table).select(selectFor(spec.table)).range(from, from + PAGE_SIZE - 1);
    if(typeof query.order==="function") query=query.order("id");
    if(signal && typeof query.abortSignal==="function") query=query.abortSignal(signal);
    for (const [key, value] of Object.entries(spec.filters)) query = query.eq(key, value);
    const { data, error } = await query;
    if (error) throw new Error(`Could not load ${spec.table}.`);
    const rawPage = data || [];
    const page = rawPage.map((row: any) => mapFor(spec.table, row)).filter((row: LeirdueResultRow) => spec.table === "leirdue_shared_shooter_results" ? row.validation_status === "valid" : row.is_importable === true);
    rows.push(...page);
    if (rawPage.length < PAGE_SIZE) break;
  }
  return rows;
}


function eventSpecsForMatchedRow(row: LeirdueResultRow, sessionId: string): QuerySpec[] { const specs: QuerySpec[] = []; for (const table of ["leirdue_shared_shooter_results", "leirdue_parsed_result_cache"] as const) { if (row.event_id) specs.push({ table, sessionId, filters: row.liste_id ? { event_id: row.event_id, liste_id: row.liste_id } : { event_id: row.event_id } }); else if (row.source_url) specs.push({ table, sessionId, filters: { source_url: row.source_url } }); } return specs; }

export async function fetchCoachReportLeirdueContext(supabase: SupabaseLike, sessions: CoachReportLeirdueCompetitionContext[], signal?:AbortSignal): Promise<CoachReportLeirdueContextResult> {
  const competitions = sessions.filter((session) => lower((session as any).session_type) === "competition" || session.leirdue_result_url || session.event_id || sessionDate(session));
  const matchedRows: LeirdueResultRow[] = [];
  const errors: string[] = [];
  // Coalesce identical in-flight lookups across URL variants, fallback phases and sessions.
  const lookups=new Map<string,Promise<LeirdueResultRow[]>>();
  async function fetchSpecGroup(_supabase:SupabaseLike,specs:QuerySpec[],_errors:string[]) {
    const pages=await Promise.all(specs.map(async spec=>{
      const key=JSON.stringify([spec.table,Object.entries(spec.filters).sort(([a],[b])=>a.localeCompare(b))]);
      if(!lookups.has(key)) lookups.set(key,fetchAllRows(supabase,spec,signal));
      try {return await lookups.get(key)!;} catch {_errors.push("Some Leirdue cache rows could not be loaded.");return [] as LeirdueResultRow[];}
    }));
    return pages.flat();
  }
  async function processSession(session:CoachReportLeirdueCompetitionContext) {
    if(signal?.aborted) return;

    try {
      const candidateSpecs: QuerySpec[] = [];
      const derived = leirdueIdsFromUrl(session.leirdue_result_url);
      if (session.leirdue_result_url) for (const table of ["leirdue_shared_shooter_results", "leirdue_parsed_result_cache"] as const) for (const variant of sourceUrlVariants(session.leirdue_result_url)) candidateSpecs.push({ table, sessionId: session.id, filters: { source_url: variant } });
      let candidates = (await fetchSpecGroup(supabase, candidateSpecs, errors)).filter((row) => disciplineMatches(row, session) && normalizeLeirdueUrl(row.source_url) === normalizeLeirdueUrl(session.leirdue_result_url));
      if (!candidates.length) { candidateSpecs.length = 0; const eventId = session.event_id || derived.event_id; const listeId = session.liste_id || derived.liste_id; if (eventId && listeId) for (const table of ["leirdue_shared_shooter_results", "leirdue_parsed_result_cache"] as const) candidateSpecs.push({ table, sessionId: session.id, filters: { event_id: eventId, liste_id: listeId } }); candidates = (await fetchSpecGroup(supabase, candidateSpecs, errors)).filter((row) => disciplineMatches(row, session)); }
      if (!candidates.length) { candidateSpecs.length = 0; const eventId = session.event_id || derived.event_id; if (eventId) for (const table of ["leirdue_shared_shooter_results", "leirdue_parsed_result_cache"] as const) candidateSpecs.push({ table, sessionId: session.id, filters: { event_id: eventId } }); candidates = (await fetchSpecGroup(supabase, candidateSpecs, errors)).filter((row) => disciplineMatches(row, session)); }
      if (!candidates.length && sessionDate(session)) { candidateSpecs.length = 0; for (const table of ["leirdue_shared_shooter_results", "leirdue_parsed_result_cache"] as const) candidateSpecs.push({ table, sessionId: session.id, filters: { event_date: sessionDate(session) } }); candidates = (await fetchSpecGroup(supabase, candidateSpecs, errors)).filter((row) => disciplineMatches(row, session) && conservativeTextMatch(row, session)); const matchedEventKeys = new Set(candidates.map(conservativeEventListKey)); if (matchedEventKeys.size > 1) throw new Error("Multiple Leirdue event/list combinations matched the selected session."); }
      const eventSpecs = new Map<string, QuerySpec>();
      for (const row of candidates) for (const spec of eventSpecsForMatchedRow(row, session.id)) eventSpecs.set(`${spec.table}:${JSON.stringify(spec.filters)}`, spec);
      const eventRows = (await fetchSpecGroup(supabase, [...eventSpecs.values()], errors)).filter((row) => disciplineMatches(row, session));
      matchedRows.push(...eventRows);
    } catch (error: any) { errors.push(error?.message || "Could not load Leirdue context."); }
  }
  for(let offset=0;offset<competitions.length && !signal?.aborted;offset+=4) await Promise.all(competitions.slice(offset,offset+4).map(processSession));
  const deduped = [...new Map(matchedRows.map((row) => [resultKey(row), row])).values()];
  const safeErrors = [...new Set(errors)].slice(0, 3);
  const message = deduped.length ? undefined : "Leirdue context could not be loaded. The report can still be generated without field-strength comparison.";
  return { status: deduped.length ? "available" : "unavailable", rows: deduped, errors: safeErrors, message };
}

export const __test = { eventKey, resultKey, PAGE_SIZE };
