"use client";

import { withDeadline } from "@/lib/analysis/withDeadline";
import { readAllRows, readSessionChildren } from "@/lib/data/readRows";
import { resultScore } from "@/lib/results/metrics";
import type { AnalysisMiss, PostTargetAnalysisRow } from "@/lib/analysis/deterministicSessionAnalysis";
import { isStatisticalSession } from "@/lib/results/provenance";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { buildPeriodCoachReport, type CoachReportPeriodSession } from "@/lib/analysis/coachReportPeriod";
import { recordAnalyticsEvent } from "@/lib/analytics";
import { supabase } from "@/lib/supabase/client";
import { currentAcceptedReflectionEvidence } from "@/lib/ai/currentReflectionEvidence";
import { LAB_INSIGHTS_AI_SECTIONS } from "@/lib/ai/labInsightsPrompt";
import { normalizeDisciplineGroup } from "@/lib/analysis/coachReportEvidence";
import { analysisMonthsRange, analysisSelectionFromQuery } from "@/lib/analysis/analysisSelection";
import { type LabInsightCard } from "@/lib/ai/labInsightsResult";
import { safeDraftStorage, saveTrainingDraft } from "@/lib/analysis/labTrainingDraft";

type MissRow = AnalysisMiss & { session_id: string };
type TargetRow = PostTargetAnalysisRow & { session_id: string };
type NoteRow = { id: string; session_id: string; note_scope: "session" | "post"; post_number?: number | null; body?: string | null; context_tags?: string[] | null; updated_at: string };
type ScorecardImportRow = { session_id: string; reviewed_total_targets: number; reviewed_hits: number; reviewed_misses: number; inserted_misses?: number | null; skipped_duplicates?: number | null; created_at?: string | null };
type LeirdueRow = { event_id?: string | null; liste_id?: string | null; normalized_name?: string | null; original_name?: string | null; club?: string | null; placement?: number | null; score?: number | null; own_score?: number | null; total_targets?: number | null; winning_score?: number | null; discipline?: string | null; event_date?: string | null; event_title?: string | null; organizer?: string | null; source_url?: string | null; validation_status?: string | null };
type EvidenceRow = { session_id: string; category: any; normalized_value: string; label: string; evidence_basis: any; confidence: any; reference?: string | null; source_note_id?: string; source_note_updated_at?: string; review_status?: "accepted" };
type AiReport = { origin?:"ai"|"deterministic"; reportText: string; sections: string[]; mainFocus?: string; cards?: LabInsightCard[] };

const AI_SECTION_TITLES = ["Coach summary", "Performance context", "Main findings", "Discipline-specific notes", "What to train next", "Data quality"];
function parseAiReportCards(text: string, titles: readonly string[]) {
  const cards = titles.map((title) => ({ title, items: [] as string[] }));
  let current = cards[0];
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    const heading = titles.find((title) => line.toLowerCase().replace(/:$/, "") === title.toLowerCase());
    if (heading) { current = cards.find((card) => card.title === heading) || current; continue; }
    current.items.push(line.replace(/^[-•*]\s*/, ""));
  }
  return cards.filter((card) => card.items.length > 0);
}

function localDateInput(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
function defaultFromDate(audience: "shooter" | "coach") { if (audience === "shooter") return analysisMonthsRange(12).fromDate; const date = new Date(); date.setMonth(date.getMonth() - 1); return localDateInput(date); }
function defaultToDate() { return localDateInput(new Date()); }
function sessionDate(session: CoachReportPeriodSession) { return String(session.competition_date || session.created_at || "").slice(0, 10); }
function inRange(session: CoachReportPeriodSession, from: string, to: string) { const date = sessionDate(session); return (!from || date >= from) && (!to || date <= to); }
function scoreLabel(session: CoachReportPeriodSession, misses: MissRow[]) {
  const total = typeof session.total_targets === "number" ? session.total_targets : null;
  const score = resultScore(session);
  if (score === null && total === null) return "Score not recorded";
  if (score === null) return `Total targets ${total}`;
  return `Score ${score}${total ? ` / ${total}` : ""}`;
}
function typeLabel(session: CoachReportPeriodSession) { return String(session.session_type || "").toLowerCase() === "competition" ? "Competition" : "Training"; }

export function PeriodAnalysisPage({ audience }: { audience: "shooter" | "coach" }) {
  const shooterView = audience === "shooter";
  const router = useRouter();
  const [fromDate, setFromDate] = useState(() => defaultFromDate(audience));
  const [toDate, setToDate] = useState(defaultToDate);
  const [sessions, setSessions] = useState<CoachReportPeriodSession[]>([]);
  const [postTargets, setPostTargets] = useState<TargetRow[]>([]);
  const [misses, setMisses] = useState<MissRow[]>([]);
  const [notes, setNotes] = useState<NoteRow[]>([]);
  const [acceptedEvidence, setAcceptedEvidence] = useState<EvidenceRow[]>([]);
  const [scorecardImports, setScorecardImports] = useState<ScorecardImportRow[]>([]);
  const [leirdueRows, setLeirdueRows] = useState<LeirdueRow[]>([]);
  const [leirdueStatus, setLeirdueStatus] = useState<"idle" | "loading" | "available" | "unavailable">("idle");
  const [leirdueError, setLeirdueError] = useState("");
  const optionalContextRequest=useRef<{id:number;controller:AbortController|null}>({id:0,controller:null});
  useEffect(()=>()=>optionalContextRequest.current.controller?.abort(),[]);

  const [aiReport, setAiReport] = useState<AiReport | null>(null);
  const [aiStatus, setAiStatus] = useState("");
  const [aiError, setAiError] = useState("");
  const [generating, setGenerating] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [includeNotesContext, setIncludeNotesContext] = useState(false);
  const [copyStatus, setCopyStatus] = useState("");
  const [loading, setLoading] = useState(true);
  const [previewInput, setPreviewInput] = useState<{ fromDate: string; toDate: string; selectedIds: string[]; includeNotesContext: boolean } | null>(null);
  const [selectedDiscipline, setSelectedDiscipline] = useState("");

  useEffect(() => { void load().catch(() => { setLoadError("Your data could not be loaded. Refresh to try again."); setLoading(false); }); }, []);

  async function load() {
    setLoading(true);
    const selection = analysisSelectionFromQuery(window.location.search, { fromDate, toDate });
    setFromDate(selection.fromDate); setToDate(selection.toDate);
    const { data: authData } = await supabase.auth.getUser();
    if (!authData.user) { router.push("/login"); return; }
    const userId = authData.user.id;
    const sessionRows = await readAllRows<CoachReportPeriodSession>((from, to) => supabase
      .from("sessions")
      .select("id,name,discipline,session_type,own_score,total_targets,winning_score,created_at,competition_date,shooting_ground,user_id,leirdue_result_url,data_origin,post_count,targets_per_post,shooting_format")
      .eq("user_id", userId).order("id").range(from, to));
    const rows = sessionRows.filter(isStatisticalSession);
    const initialDiscipline = rows.some((session) => normalizeDisciplineGroup(session.discipline) === selection.discipline) ? selection.discipline : "";
    setSelectedDiscipline(initialDiscipline);
    const ids = rows.map((session) => session.id);
    const [missRows, noteRows, importRows, evidenceRows, targetRows] = await Promise.all([
      readSessionChildren<MissRow>(ids, (batch, from, to) => supabase.from("misses").select("id,session_id,course_number,target_position,target_number,missed_target,main_reason,first_main_reason,second_main_reason,is_reversed_order,where_miss,first_where_miss,second_where_miss,created_at").in("session_id", batch).order("id").range(from, to)),
      readSessionChildren<NoteRow>(ids, (batch, from, to) => supabase.from("private_session_notes").select("id,session_id,note_scope,post_number,body,context_tags,updated_at").in("session_id", batch).order("id").range(from, to)),
      readSessionChildren<ScorecardImportRow>(ids, (batch, from, to) => supabase.from("scorecard_imports").select("id,session_id,reviewed_total_targets,reviewed_hits,reviewed_misses,inserted_misses,skipped_duplicates,created_at").in("session_id", batch).order("created_at", {ascending:false}).order("id").range(from, to)),
      readSessionChildren<EvidenceRow>(ids, (batch, from, to) => supabase.from("private_reflection_evidence").select("id,session_id,category,normalized_value,label,evidence_basis,confidence,reference,source_note_id,source_note_updated_at,review_status").in("session_id", batch).eq("review_status", "accepted").order("id").range(from, to)),
      readSessionChildren<TargetRow>(ids, (batch, from, to) => supabase.from("session_post_targets").select("id,session_id,post_number,target_position,presentation_number,presentation_type,position_in_presentation,target_type,direction,angle,speed,distance,difficulty").in("session_id", batch).order("id").range(from, to)),
    ]);
    setPostTargets(targetRows);
    setSessions(rows);
    setMisses((missRows || []) as MissRow[]);
    setScorecardImports((importRows || []) as ScorecardImportRow[]);
    setAcceptedEvidence(currentAcceptedReflectionEvidence(evidenceRows || [], noteRows || []) as EvidenceRow[]);
    const privateNotes = ((noteRows || []) as NoteRow[]).filter((note) => String(note.body || "").trim() || (Array.isArray(note.context_tags) && note.context_tags.length > 0));
    setNotes(privateNotes);
    const visible = rows.filter((session) => inRange(session, selection.fromDate, selection.toDate) && (!initialDiscipline || normalizeDisciplineGroup(session.discipline) === initialDiscipline)).map((session) => session.id);
    setSelectedIds(new Set(visible));
    const hasNotes = privateNotes.some((note) => visible.includes(note.session_id));
    setIncludeNotesContext(hasNotes);
    setPreviewInput({ fromDate: selection.fromDate, toDate: selection.toDate, selectedIds: visible, includeNotesContext: hasNotes });
    setLoading(false);
  }

  const disciplineOptions = useMemo(() => [...new Set(sessions.map((session) => normalizeDisciplineGroup(session.discipline)))].sort(), [sessions]);
  const visibleSessions = useMemo(() => sessions.filter((session) => inRange(session, fromDate, toDate) && (!selectedDiscipline || normalizeDisciplineGroup(session.discipline) === selectedDiscipline)).sort((a, b) => sessionDate(b).localeCompare(sessionDate(a))), [sessions, fromDate, toDate, selectedDiscipline]);
  useEffect(() => {
    setSelectedIds(new Set(visibleSessions.map((session) => session.id)));
  }, [fromDate, toDate, selectedDiscipline, sessions.length]);
  const selectedSessions = visibleSessions.filter((session) => selectedIds.has(session.id));
  const previewSelectedIds = new Set(previewInput?.selectedIds || [...selectedIds]);
  const previewSessions = sessions.filter((session) => previewSelectedIds.has(session.id)).sort((a, b) => sessionDate(b).localeCompare(sessionDate(a)));
  const notesForSelected = notes.filter((note) => selectedIds.has(note.session_id));
  useEffect(() => { if (notesForSelected.length > 0) setIncludeNotesContext(true); }, [notesForSelected.length]);
  const missesBySession = useMemo(() => Object.fromEntries(previewSessions.map((session) => [session.id, misses.filter((miss) => miss.session_id === session.id)])), [previewSessions, misses]);
  const privateNotesBySession = useMemo(() => Object.fromEntries(previewSessions.map((session) => [session.id, notes.filter((note) => note.session_id === session.id)])), [previewSessions, notes]);
  const acceptedEvidenceBySession = useMemo(() => Object.fromEntries(previewSessions.map((session) => [session.id, acceptedEvidence.filter((item) => item.session_id === session.id)])), [previewSessions, acceptedEvidence]);
  const scorecardImportsBySession = useMemo(() => Object.fromEntries(previewSessions.map((session) => [session.id, scorecardImports.find((row) => row.session_id === session.id) || null])), [previewSessions, scorecardImports]);
  const postTargetsBySession = useMemo(() => Object.fromEntries(sessions.map(session => [session.id, postTargets.filter(target => target.session_id === session.id)])), [sessions, postTargets]);
  const report = useMemo(() => buildPeriodCoachReport({ postTargetsBySession, fromDate: previewInput?.fromDate || fromDate, toDate: previewInput?.toDate || toDate, sessions: previewSessions, missesBySession, scorecardImportsBySession, privateNotesBySession, acceptedEvidenceBySession, includeNotesContext: previewInput?.includeNotesContext ?? includeNotesContext, leirdueRows }), [postTargetsBySession, previewInput, fromDate, toDate, previewSessions, missesBySession, scorecardImportsBySession, privateNotesBySession, acceptedEvidenceBySession, includeNotesContext, leirdueRows]);
  const currentMissesBySession = useMemo(() => Object.fromEntries(selectedSessions.map((session) => [session.id, misses.filter((miss) => miss.session_id === session.id)])), [selectedSessions, misses]);
  const currentPrivateNotesBySession = useMemo(() => Object.fromEntries(selectedSessions.map((session) => [session.id, notes.filter((note) => note.session_id === session.id)])), [selectedSessions, notes]);
  const currentAcceptedEvidenceBySession = useMemo(() => Object.fromEntries(selectedSessions.map((session) => [session.id, acceptedEvidence.filter((item) => item.session_id === session.id)])), [selectedSessions, acceptedEvidence]);
  const currentScorecardImportsBySession = useMemo(() => Object.fromEntries(selectedSessions.map((session) => [session.id, scorecardImports.find((row) => row.session_id === session.id) || null])), [selectedSessions, scorecardImports]);
  const aiReportCards = aiReport ? (shooterView && aiReport.cards ? aiReport.cards : parseAiReportCards(aiReport.reportText, shooterView ? LAB_INSIGHTS_AI_SECTIONS : AI_SECTION_TITLES)) : [];
  const shooterFallbackCards = [
    { title: "What stands out", items: report.sections.find((section) => section.title === "Coach takeaway")?.items.slice(1, 3) || [] },
    { title: "What to work on", items: report.sections.find((section) => section.title === "What to test next")?.items || [] },
    { title: "How to train it", items: report.sections.find((section) => section.title === "Training plan for next 1–2 weeks")?.items || [] },
    { title: "Evidence and uncertainty", items: [...(report.sections.find((section) => section.title === "Confidence and uncertainty")?.items || []), ...(report.sections.find((section) => section.title === "Target exposure")?.items || [])] },
  ];
  const coachPreviewSections = report.sections.filter((section) => ["Coach takeaway", "Performance context", "Recurring reviewed context", "Confidence and uncertainty", "Questions for your coach", "Discipline-specific notes", "Target exposure", "What to test next", "Data quality and what to log next"].includes(section.title));
  const evidenceSummaryItems = [`Sessions used: ${report.selectedSessionCount}`, `Disciplines: ${report.evidence.disciplineGroups.map((group) => group.discipline).join(", ") || "none"}`, `Matched Leirdue events: ${report.evidence.leirdueFieldContexts.length}`, `Scorecard sessions: ${report.evidence.sessionsWithScorecardImportEvidence.length}`, `Registered missed clays: ${report.evidence.missCoverage.registeredMissedClays}`, `Reconciled miss logs: ${report.evidence.missCoverage.completeSessions}/${report.selectedSessionCount}`, `Missed clays without known cause: ${report.evidence.missCoverage.unknownReasonClays}`, `Notes context: ${report.hasNotesContext ? "yes" : "no"}`, `Data quality: ${report.dataQuality}`];
  const previewNeedsUpdate = !previewInput || previewInput.fromDate !== fromDate || previewInput.toDate !== toDate || previewInput.includeNotesContext !== includeNotesContext || previewInput.selectedIds.length !== selectedSessions.length || previewInput.selectedIds.some((id) => !selectedSessions.some((session) => session.id === id));
  function clearOptionalContext() {
    optionalContextRequest.current.controller?.abort();
    optionalContextRequest.current={id:optionalContextRequest.current.id+1,controller:null};
    setLeirdueRows([]); setLeirdueStatus("idle"); setLeirdueError("");
  }
  async function fetchLeirdueContextFor(reportSessions: CoachReportPeriodSession[]) {
    optionalContextRequest.current.controller?.abort();
    const controller=new AbortController();
    const id=optionalContextRequest.current.id+1;
    optionalContextRequest.current={id,controller};
    const competitions=reportSessions.filter(session=>typeLabel(session)==="Competition");
    const current=()=>optionalContextRequest.current.id===id && !controller.signal.aborted;
    if(!competitions.length) {setLeirdueRows([]);setLeirdueStatus("available");return [] as LeirdueRow[];}
    setLeirdueRows([]);setLeirdueStatus("loading");setLeirdueError("");
    try {
      const json=await withDeadline(async(signal)=>{
        const {data}=await supabase.auth.getSession();
        const accessToken=data.session?.access_token;
        if(!accessToken) throw new Error("Sign in again to load field context.");
        const response=await fetch("/api/coach-report/leirdue-context",{method:"POST",signal,headers:{"Content-Type":"application/json",Authorization:`Bearer ${accessToken}`},body:JSON.stringify({sessions:competitions})});
        if(!response.ok) throw new Error("Field context unavailable");
        return await response.json();
      },15000,controller.signal);
      if(!current()) return [] as LeirdueRow[];
      const rows=Array.isArray(json.rows) ? json.rows as LeirdueRow[] : [];
      setLeirdueRows(rows);setLeirdueStatus(json.status==="available" ? "available" : "unavailable");
      setLeirdueError(Array.isArray(json.errors) ? json.errors.join(" ") : "");
      return rows;
    } catch {
      if(current()) {setLeirdueRows([]);setLeirdueStatus("unavailable");setLeirdueError("Competition field context could not be loaded. Saved evidence remains available.");}
      return [] as LeirdueRow[];
    } finally {if(optionalContextRequest.current.id===id) optionalContextRequest.current.controller=null;}
  }
  async function updatePreview() {
    setCopyStatus("");setAiReport(null);setAiError("");clearOptionalContext();
    setPreviewInput({fromDate,toDate,selectedIds:[...selectedIds],includeNotesContext});
    return [] as LeirdueRow[];
  }

  useEffect(() => {
    if (loading) return;
    void recordAnalyticsEvent(supabase, shooterView ? "lab_insights_preview_opened" : "coach_report_period_preview_opened", { route: shooterView ? "/lab-insights" : "/coach-report", feature: shooterView ? "lab_insights" : "coach_report", metadata: { reportType: aiReport?.origin==="ai" ? "ai_period" : "period", selectedSessionCount: report.selectedSessionCount, trainingCount: report.trainingCount, competitionCount: report.competitionCount, hasNotesContext: report.hasNotesContext, periodDays: report.periodDays } });
  }, [loading, previewInput?.fromDate, previewInput?.toDate]);

  async function copyReport() {
    setCopyStatus("");
    try {
      const visibleSections = shooterView ? shooterFallbackCards : coachPreviewSections;
      await navigator.clipboard.writeText(aiReport?.reportText || visibleSections.map((section) => `${section.title}\n${(shooterView ? section.items : section.items.slice(0, 4)).map((item) => `- ${item}`).join("\n")}`).join("\n\n"));
      setCopyStatus("Copied");
      void recordAnalyticsEvent(supabase, shooterView ? "lab_insights_copied" : "coach_report_copied", { route: shooterView ? "/lab-insights" : "/coach-report", feature: shooterView ? "lab_insights" : "coach_report", metadata: { reportType: aiReport?.origin==="ai" ? "ai_period" : "period", selectedSessionCount: report.selectedSessionCount, trainingCount: report.trainingCount, competitionCount: report.competitionCount, hasNotesContext: report.hasNotesContext, periodDays: report.periodDays } });
    } catch {
      setCopyStatus("Copy failed. Select the report text and copy it manually.");
    }
  }

  async function generateAiReport() {
    if (generating || !fromDate || !toDate || fromDate > toDate || !selectedSessions.length) return;
    setGenerating(true);
    setAiStatus(shooterView ? "Generating Lab Insights..." : "Generating Coach brief...");
    setAiError("");
    setAiReport(null);
    try {
      const localReport=buildPeriodCoachReport({postTargetsBySession,fromDate,toDate,sessions:selectedSessions,missesBySession:currentMissesBySession,scorecardImportsBySession:currentScorecardImportsBySession,privateNotesBySession:currentPrivateNotesBySession,acceptedEvidenceBySession:currentAcceptedEvidenceBySession,includeNotesContext,leirdueRows:[]});
      const freshLeirdueRows=localReport.evidence.analysisCapabilities.canSuggestTechnicalTest ? await fetchLeirdueContextFor(selectedSessions) : [];
      if(!localReport.evidence.analysisCapabilities.canSuggestTechnicalTest) clearOptionalContext();
      setPreviewInput({ fromDate, toDate, selectedIds: [...selectedIds], includeNotesContext });
      const currentReport = buildPeriodCoachReport({ postTargetsBySession, fromDate, toDate, sessions: selectedSessions, missesBySession: currentMissesBySession, scorecardImportsBySession: currentScorecardImportsBySession, privateNotesBySession: currentPrivateNotesBySession, acceptedEvidenceBySession: currentAcceptedEvidenceBySession, includeNotesContext, leirdueRows: freshLeirdueRows });
      const safeMetadata = { reportType: "ai_period", selectedSessionCount: selectedSessions.length, trainingCount: selectedSessions.filter((session) => typeLabel(session) === "Training").length, competitionCount: selectedSessions.filter((session) => typeLabel(session) === "Competition").length, disciplineCount: new Set(selectedSessions.map((session) => session.discipline || "Unknown")).size, hasLeirdueContext: currentReport.evidence.leirdueFieldContexts.length > 0, hasNotesContext: currentReport.hasNotesContext, dataQuality: currentReport.dataQuality };
      void recordAnalyticsEvent(supabase, shooterView ? "lab_insights_ai_generate_clicked" : "coach_report_ai_generate_clicked", { route: shooterView ? "/lab-insights" : "/coach-report", feature: shooterView ? "lab_insights" : "coach_report", metadata: safeMetadata });
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) throw new Error("Sign in to generate this analysis.");
      const response = await fetch(shooterView ? "/api/lab-insights/generate" : "/api/coach-report/generate", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` }, body: JSON.stringify({ evidencePacket: currentReport.aiEvidencePacket }) });
      const json = await response.json();
      if (!response.ok) throw new Error(json?.error || (shooterView ? "Lab Insights generation failed." : "Coach brief generation failed."));
      setAiReport({ origin:json.origin, reportText: json.reportText, sections: json.sections || [], mainFocus: json.mainFocus, cards: json.cards });
      setAiStatus(shooterView ? "Lab Insights ready." : "Coach brief ready.");
      void recordAnalyticsEvent(supabase, shooterView ? "lab_insights_ai_generated" : "coach_report_ai_generated", { route: shooterView ? "/lab-insights" : "/coach-report", feature: shooterView ? "lab_insights" : "coach_report", metadata: safeMetadata });
    } catch (error: any) {
      setAiStatus("");
      setAiError(error?.message || "AI analysis failed. The evidence preview is still available.");
      void recordAnalyticsEvent(supabase, shooterView ? "lab_insights_ai_failed" : "coach_report_ai_failed", { route: shooterView ? "/lab-insights" : "/coach-report", feature: shooterView ? "lab_insights" : "coach_report" });
    } finally {
      setGenerating(false);
    }
  }

  const selectedSummary = `${selectedSessions.length} selected · ${selectedSessions.filter((session) => typeLabel(session) === "Training").length} training · ${selectedSessions.filter((session) => typeLabel(session) === "Competition").length} competition`;
  function applyRange(months: 3 | 6 | 12) { const range = analysisMonthsRange(months); setFromDate(range.fromDate); setToDate(range.toDate); }

  const coachBriefHref = `/coach-report?${new URLSearchParams({ from: fromDate, to: toDate, ...(selectedDiscipline ? { discipline: selectedDiscipline } : {}) })}`;
  async function useForTraining() {
    if (!aiReport?.mainFocus || previewNeedsUpdate) return;
    try {
    const steps = aiReport.cards?.find((card) => card.title === "How to train it")?.items || [];
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user || !saveTrainingDraft(safeDraftStorage(window), { userId: data.user.id, createdAt: Date.now(), focus: aiReport.mainFocus, steps, discipline: selectedDiscipline || (disciplineOptions.length === 1 ? disciplineOptions[0] : "") })) {
      setAiError("Could not prepare the training suggestion. Your insights are still available; try again or copy them.");
      return;
    }
    router.push("/simple-training-logs/new?from=lab-insights");
    } catch {
      setAiError("Could not prepare the training suggestion. Your insights are still available; try again or copy them.");
    }
  }

  if (loading) return <main className="coachReportPage"><section className="card">Loading {shooterView ? "Lab Insights" : "Coach brief"}...</section></main>;
  if (loadError) return <main className="coachReportPage"><section className="card" role="alert">{loadError}</section></main>;
  if (shooterView) return <main className="coachReportPage labFocusPage">
    <header className="labFocusHeader">
      <Link href="/dashboard" className="labBack">← Dashboard</Link>
      <nav className="labFocusNav" aria-label="Analysis areas"><Link href="/stats">Performance</Link><Link href="/lab-insights" aria-current="page">Lab Insights</Link><Link href="/coach-report">Coach brief</Link></nav>
      <p className="eyebrow">Your development</p><h1>Lab Insights</h1>
      <p className="muted">Find your focus. Build a way forward.</p>
    </header>
    <section className="card labFocusLead">
      <p className="eyebrow">{aiReport && !previewNeedsUpdate ? (aiReport.origin==="deterministic" ? "Saved-data next step" : "AI development direction") : "Ready to explore"}</p>
      {aiReport && !previewNeedsUpdate && <p className="small muted">Your next focus</p>}
      <h2>{aiReport && !previewNeedsUpdate ? aiReport.mainFocus || "Your next focus" : "What should you work on next?"}</h2>
      {!aiReport && <p>Explore patterns across your shooting, choose a priority and find a practical way to work on it.</p>}
      <p className="small muted">{selectedDiscipline || "All disciplines"} · {selectedSummary}<br />{fromDate} – {toDate}</p>
      <button type="button" onClick={() => void generateAiReport()} disabled={generating || !selectedSessions.length || !fromDate || !toDate || fromDate > toDate}>{generating ? "Finding your focus…" : aiReport ? "Refresh insights" : "Find my focus"}</button>
      {generating && <p role="status" className="small muted">Comparing your results and reviewed context. This can take a moment.</p>}
      {aiError && <p role="alert" className="errorInline">{aiError} Your data is still available below. You can try again.</p>}
      {leirdueStatus === "unavailable" && <p className="small muted">Competition field context is unavailable. Insights use your saved data without that comparison.</p>}
      {previewNeedsUpdate && aiReport && <p role="status" className="warningInline">Your selection changed. Refresh insights to use it.</p>}
      {!selectedSessions.length && <p className="small muted">No sessions selected. Change the dates or select sessions below.</p>}
    </section>
    {aiReport && !previewNeedsUpdate && <article className="labFocusResults" aria-label="Lab Insights">
      {aiReportCards.map((card, index) => <section key={card.title} className={`card labFocusResult ${index === 1 ? "labPriority" : ""}`}><p className="eyebrow">{String(index + 1).padStart(2, "0")}</p><h2>{card.title}</h2>{card.items.map((item, itemIndex) => <p key={itemIndex}>{item.replace(/^\d+[.)]\s*/, "")}</p>)}</section>)}
      <div className="labCopy"><button type="button" className="button secondary" onClick={() => void copyReport()}>Copy insights</button>{copyStatus && <span role="status">{copyStatus}</span>}</div>
    </article>}
    {aiReport && !previewNeedsUpdate && <section className="card labNextStep"><h2>Put it to work</h2><p className="small muted">Review a suggestion in your training log, or prepare a separate brief for your coach using this period and discipline. Nothing is saved or shared automatically.</p><div className="btns"><button type="button" onClick={() => void useForTraining()} disabled={!aiReport.mainFocus || !aiReport.cards?.some((card) => card.title === "How to train it" && card.items.length)}>Use for training</button><Link href={coachBriefHref} className="button secondary">Prepare Coach brief</Link></div></section>}
    <details className="card labFocusSettings"><summary>Analysis settings <span className="small muted">Dates, sessions & context</span></summary>
      <div className="labSettingsBody">
        <div className="labRangePresets" aria-label="Analysis period">{([3, 6, 12] as const).map((months) => <button key={months} type="button" className="button secondary" disabled={generating} onClick={() => applyRange(months)}>{months} months</button>)}<button type="button" className="button secondary" disabled={generating || !sessions.length} onClick={() => { setFromDate(sessions.map(sessionDate).filter(Boolean).sort()[0] || fromDate); setToDate(defaultToDate()); }}>All history</button></div>
        <label className="labDisciplineSelect">Discipline<select value={selectedDiscipline} disabled={generating} onChange={(event) => setSelectedDiscipline(event.target.value)}><option value="">All disciplines</option>{disciplineOptions.map((discipline) => <option key={discipline} value={discipline}>{discipline}</option>)}</select></label>
        <div className="coachReportDateGrid"><label>From date<input type="date" value={fromDate} disabled={generating} onChange={(event) => setFromDate(event.target.value)} /></label><label>To date<input type="date" value={toDate} disabled={generating} onChange={(event) => setToDate(event.target.value)} /></label></div>
        {(!fromDate || !toDate || fromDate > toDate) && <p role="alert" className="errorInline">Choose a valid date range. The start must be before the end.</p>}
        {notesForSelected.length > 0 && <label className="checkboxRow"><input type="checkbox" checked={includeNotesContext} disabled={generating} onChange={(event) => setIncludeNotesContext(event.target.checked)} /><span>Include reviewed context</span></label>}
        <p className="small muted">Only your context tags and accepted reflection suggestions are used. Raw private notes are not sent to AI. Each discipline is analysed separately.</p>
        <details className="labSessionPicker"><summary>{selectedSummary}</summary><div className="btns"><button type="button" className="button secondary" disabled={generating} onClick={() => setSelectedIds(new Set(visibleSessions.map((session) => session.id)))}>Select all</button><button type="button" className="button secondary" disabled={generating} onClick={() => setSelectedIds(new Set())}>Clear all</button></div>
          {visibleSessions.map((session) => <label key={session.id} className="coachReportSessionCard"><input type="checkbox" checked={selectedIds.has(session.id)} disabled={generating} onChange={(event) => setSelectedIds((current) => { const next = new Set(current); if (event.target.checked) next.add(session.id); else next.delete(session.id); return next; })} /><span><strong>{session.name || "Untitled session"}</strong><span className="small muted">{sessionDate(session)} · {session.discipline} · {typeLabel(session)}</span></span></label>)}
        </details>
      </div>
    </details>
    <details className="card labFocusEvidence"><summary>Your data <span className="small muted">Not an AI analysis</span></summary>
      <p>{report.selectedSessionCount} sessions · {report.trainingCount} training · {report.competitionCount} competition</p>
      <p>{report.evidence.sessionsWithOnlyResultScore.length} sessions have final scores only. Scores can show results, but cannot explain a technique fault.</p>
      {report.evidence.repeatedMissCategories[0] && <p>Most recorded repeated category: <strong>{report.evidence.repeatedMissCategories[0].label}</strong> ({report.evidence.repeatedMissCategories[0].count} misses). {report.evidence.repeatedMissCategories[0].isBroad ? "This category is too broad to choose a technical fix." : "This is a recorded pattern, not a confirmed cause."}</p>}
      <p>{report.evidence.missCoverage.registeredMissRows} miss records represent {report.evidence.missCoverage.registeredMissedClays} missed clays; {report.evidence.missCoverage.specificReasonClays} have specific reasons and {report.evidence.missCoverage.unknownReasonClays} have no known reason.</p>
      <h3>What we still need to know</h3><p>Which target presentation repeats the problem, in which discipline, and what did you observe when it happened? Log that detail or ask a coach to observe it before changing technique.</p>
      <p className="small muted">Confidence in technical conclusions: {report.evidence.confidence.level}. This is separate from whether scores are complete.</p>
      {report.evidence.confidence.reasons.map((reason) => <p key={reason} className="small muted">{reason}</p>)}
      {previewNeedsUpdate && <><p className="warningInline">These data details use your previous selection.</p><button className="button secondary" type="button" disabled={generating || !selectedSessions.length} onClick={() => void updatePreview().catch(() => setAiError("Data details could not be refreshed."))}>Refresh data details</button></>}
      {report.evidence.leirdueFieldContexts.length > 0 && <details><summary>Competition field context</summary>{report.evidence.leirdueFieldContexts.map((field) => <p key={field.sessionId}>{field.eventTitle}: {field.fieldSize} shooters · placement {field.placement ?? "?"}</p>)}</details>}
    </details>
    <p className="labDisclaimer small muted">AI suggests directions to test, not a diagnosis. For direct observation, take a <Link href={coachBriefHref}>Coach brief</Link> to your coach.</p>
  </main>;
  return <main className="coachReportPage">
    <section className="card coachReportHero">
      <p className="small muted"><Link href="/dashboard">← Back to dashboard</Link></p>
      <nav className="analysisPath" aria-label="Analysis areas"><Link href="/stats">Performance <small>Results and trends</small></Link><Link href="/lab-insights" aria-current={shooterView ? "page" : undefined}>Lab Insights <small>What to work on and how</small></Link><Link href="/coach-report" aria-current={shooterView ? undefined : "page"}>Coach brief <small>Prepare for your coach</small></Link></nav>
      <div className="coachReportHeroHeader"><div><h1>{shooterView ? "Lab Insights" : "Coach brief"}</h1><p className="muted">{fromDate} to {toDate}</p></div><button type="button" onClick={generateAiReport} disabled={selectedSessions.length === 0 || aiStatus.startsWith("Generating")}>{shooterView ? "Generate Lab Insights" : "Generate Coach brief"}</button></div>
      <p className="small muted">{shooterView ? "Explore longer-term patterns and ways to train them. The starting range is 12 months; adjust it below. AI suggestions are hypotheses to test, not diagnoses from watching you shoot." : "Prepare evidence and open questions for a coach. Review the private preview before choosing to copy and share it."}</p>
      <label className="labDisciplineSelect">Discipline<select value={selectedDiscipline} onChange={(event) => setSelectedDiscipline(event.target.value)}><option value="">All disciplines</option>{disciplineOptions.map((discipline) => <option key={discipline} value={discipline}>{discipline}</option>)}</select></label>
      <div className="coachReportDateGrid"><label>From date<input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} /></label><label>To date<input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} /></label></div>
      {notesForSelected.length > 0 && <div className="analysisPrivateNotesControl"><label className="checkboxRow"><input type="checkbox" checked={includeNotesContext} onChange={(event) => setIncludeNotesContext(event.target.checked)} /><span>Include reviewed context</span></label><p className="small muted">Only explicit context tags and current accepted reflection evidence are included. Raw private note text is not interpreted.</p></div>}
      <div className="btns"><button className="button secondary" type="button" onClick={() => void updatePreview()} disabled={generating || selectedSessions.length === 0}>Update evidence preview</button>{previewNeedsUpdate && <span className="warningInline">Evidence preview needs update</span>}</div>
      {aiStatus && <p className="successInline">{aiStatus}</p>}{aiError && <p className="errorInline">{aiError}</p>}{leirdueStatus === "unavailable" && leirdueError && <p className="warningInline">Leirdue context could not be loaded. The report can still be generated without field-strength comparison.</p>}
    </section>
    <section className="card coachReportSessionList"><button type="button" className="coachReportAccordionButton" aria-expanded={sessionsOpen} onClick={() => setSessionsOpen((open) => !open)}><span><strong>Selected sessions</strong><small>{selectedSummary}</small></span><span>{sessionsOpen ? "Hide" : "Show"}</span></button>{sessionsOpen && <div className="coachReportSessionPanel"><div className="btns"><button type="button" className="button secondary" onClick={() => setSelectedIds(new Set(visibleSessions.map((session) => session.id)))}>Select all</button><button type="button" className="button secondary" onClick={() => setSelectedIds(new Set())}>Clear all</button></div>{visibleSessions.length === 0 ? <p>No training or competition sessions found in this date range.</p> : visibleSessions.map((session) => { const sessionMisses = misses.filter((miss) => miss.session_id === session.id); return <label key={session.id} className="coachReportSessionCard"><input type="checkbox" checked={selectedIds.has(session.id)} onChange={(event) => setSelectedIds((current) => { const next = new Set(current); if (event.target.checked) next.add(session.id); else next.delete(session.id); return next; })} /><span><strong>{sessionDate(session)} — {session.name || "Untitled session"}</strong><span className="small muted">{session.discipline || "Discipline not recorded"} · {typeLabel(session)} · {scoreLabel(session, sessionMisses)}{session.shooting_ground ? ` · ${session.shooting_ground}` : ""}</span></span></label>; })}</div>}</section>
    <article className="card coachReportPreview" aria-label={shooterView ? "Lab Insights preview" : "Coach brief preview"}><div className="coachReportPreviewHeader"><div><p className="eyebrow">{shooterView ? "Private development analysis" : "Private Coach brief preview"}</p><h2>{aiReport ? (shooterView ? "Lab Insights" : aiReport.origin==="deterministic" ? "Saved-data Coach brief" : "AI Coach brief") : "Deterministic evidence preview"}</h2><p className="small muted">Copy only what is visible here. AI failures keep this evidence preview available.</p></div><div className="btns"><button type="button" onClick={copyReport} disabled={report.selectedSessionCount === 0 || previewNeedsUpdate}>Copy visible report</button>{copyStatus && <span className={copyStatus === "Copied" ? "successInline" : "errorInline"}>{copyStatus}</span>}</div></div><div className="coachReportSummaryGrid"><span>{report.selectedSessionCount} sessions</span><span>{previewInput?.fromDate || fromDate} to {previewInput?.toDate || toDate}</span><span>{report.trainingCount} training</span><span>{report.competitionCount} competition</span><span>Leirdue context: {report.evidence.leirdueFieldContexts.length ? "yes" : "no"}</span><span>Confidence: {report.evidence.confidence.level}</span></div>{aiReport ? <div className="coachReportAiCards">{aiReportCards.map((card) => <section key={card.title} className="coachReportAiCard"><h3>{card.title}</h3>{card.items.map((item) => <p key={item}>• {item}</p>)}</section>)}</div> : shooterView ? <div className="coachReportAiCards">{[{ title: "What stands out", items: report.sections.find((section) => section.title === "Coach takeaway")?.items.slice(1, 3) || [] }, { title: "What to work on", items: report.sections.find((section) => section.title === "What to test next")?.items || [] }, { title: "How to train it", items: report.sections.find((section) => section.title === "Training plan for next 1–2 weeks")?.items || [] }, { title: "Evidence and uncertainty", items: [...(report.sections.find((section) => section.title === "Confidence and uncertainty")?.items || []), ...(report.sections.find((section) => section.title === "Target exposure")?.items || [])] }].map((card) => <section key={card.title} className="coachReportAiCard"><h3>{card.title}</h3>{card.items.map((item) => <p key={item}>• {item}</p>)}</section>)}</div> : report.sections.filter((section) => ["Coach takeaway", "Performance context", "Recurring reviewed context", "Confidence and uncertainty", "Questions for your coach", "Discipline-specific notes", "Target exposure", "What to test next", "Data quality and what to log next"].includes(section.title)).map((section) => <section key={section.title} className="coachReportSection"><h2>{section.title}</h2>{section.items.slice(0, 4).map((item) => <p key={item}>• {item}</p>)}</section>)}<details><summary>Leirdue field comparison</summary>{report.evidence.leirdueFieldContexts.length ? report.evidence.leirdueFieldContexts.map((field) => <p key={field.sessionId}>{field.eventTitle}: {field.fieldSize} shooters · placement {field.placement ?? "?"} · median {field.medianScore ?? "?"} · {field.competitionLevel}</p>) : <p>No matched Leirdue field context.</p>}</details><details><summary>Evidence summary</summary>{evidenceSummaryItems.map((item) => <p key={item}>{item}</p>)}</details></article>
  </main>;
}

export default function CoachReportPeriodPage() { return <PeriodAnalysisPage audience="coach" />; }
