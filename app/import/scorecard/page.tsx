"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { reviewedPostHeading, validateReviewedTrainingGrid } from "@/lib/scorecards/trainingImportReview";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import { AppBackButton } from "@/app/components/navigation/AppBackButton";
import { applyUserCorrection, summarizeGrid, type NormalizedScorecardAnalysis, type ScorecardCell, type ScorecardOutcome } from "@/lib/scorecards/scorecardAnalysis";

async function fingerprint(file: File) {
  const hash = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(hash)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export default function ImportScorecardPage() {
  const router = useRouter();
  const camera = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);
  const [sessionType, setSessionType] = useState<"Training" | "Competition">("Training");
  const [discipline, setDiscipline] = useState("");
  const [totalTargets, setTotalTargets] = useState("");
  const [shootingGround, setShootingGround] = useState("");
  const [shooterName, setShooterName] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [file, setFile] = useState<File | null>(null);
  const [analysis, setAnalysis] = useState<NormalizedScorecardAnalysis | null>(null);
  const [grid, setGrid] = useState<ScorecardCell[]>([]);
  const [status, setStatus] = useState("");
  const [working, setWorking] = useState<"analyzing" | "saving" | null>(null);
  const [selectedCandidateId, setSelectedCandidateId] = useState("");
  const [imageFingerprint, setImageFingerprint] = useState("");
  const [existingSheetId, setExistingSheetId] = useState<string | null>(null);
  const operation = useRef(0);
  const reviewedDrafts = useRef(new Map<string, ScorecardCell[]>());
  const controller = useRef<AbortController | null>(null);
  const saving = useRef(false);
  useEffect(() => () => { operation.current += 1; controller.current?.abort(); }, []);
  const [error, setError] = useState("");
  const review = validateReviewedTrainingGrid(grid, totalTargets);
  const canSaveTraining = working === null && review.ok && sessionType === "Training" && Boolean(analysis) && grid.length > 0 && discipline.trim().length > 0 && date.trim().length > 0;
  const summary = useMemo(() => summarizeGrid(grid), [grid]);
  const postCount = grid.length ? Math.min(100, Math.max(0, ...grid.map((cell) => Number.isInteger(cell.postNumber) && cell.postNumber > 0 ? cell.postNumber : 0))) : 0;

  function choose(event: React.ChangeEvent<HTMLInputElement>) {
    if (saving.current) return;
    setError("");
    const selected = event.target.files?.[0] || null;
    if (selected) {
      operation.current += 1; controller.current?.abort(); reviewedDrafts.current.clear(); setWorking(null);
      setFile(selected); setImageFingerprint(""); setExistingSheetId(null); setAnalysis(null); setGrid([]); setSelectedCandidateId(""); setStatus("");
    }
    event.target.value = "";
  }
  async function analyze() {
    if (!file || saving.current) return;
    const generation = ++operation.current;
    controller.current?.abort();
    const abort = new AbortController(); controller.current = abort;
    setWorking("analyzing"); setStatus("Analyzing scorecard..."); setError("");
    setAnalysis(null); setGrid([]); setSelectedCandidateId(""); setImageFingerprint(""); setExistingSheetId(null); reviewedDrafts.current.clear();
    try {
      const { data: auth } = await supabase.auth.getSession();
      const form = new FormData();
      const sourceFingerprint = await fingerprint(file);
      form.set("image", file); form.set("imageFingerprint", sourceFingerprint); form.set("totalTargets", totalTargets);
      if (generation !== operation.current) return;
      const response = await fetch("/api/scorecard/analyze", { method: "POST", signal: abort.signal, headers: auth.session?.access_token ? { Authorization: `Bearer ${auth.session.access_token}` } : {}, body: form });
      const json = await response.json();
      if (generation !== operation.current) return;
      if (!response.ok) throw new Error(json.error?.message || "Analysis failed.");
      if (!Array.isArray(json.result?.shooterRows) || !json.result.shooterRows.length) throw new Error("No shooter row could be read safely. Try another photo.");
      const only = json.result.shooterRows.length === 1 ? json.result.shooterRows[0] : null;
      setImageFingerprint(sourceFingerprint); setAnalysis(json.result); setSelectedCandidateId(only?.candidateId || ""); setGrid(only?.grid || []);
      setStatus("Review the detected scorecard before saving.");
    } catch (cause) {
      if (generation === operation.current) { setError(cause instanceof Error ? cause.message : "Analysis could not be completed. Check your connection and try again."); setStatus(""); }
    } finally {
      if (generation === operation.current) setWorking(null);
    }
  }
  function setCell(cell: ScorecardCell, result: ScorecardOutcome) { setGrid((current) => applyUserCorrection(current, cell.postNumber, cell.targetNumber, result)); }
  function editPostCount(value: number) {
    const count = Math.max(1, Math.min(100, Math.trunc(value || 1)));
    setGrid((current) => {
      const next = current.filter((cell) => cell.postNumber <= count);
      const maxPost = next.length ? Math.max(...next.map((cell) => cell.postNumber)) : 0;
      for (let post = maxPost + 1; post <= count; post++) next.push({ postNumber: post, targetNumber: 1, result: "unknown", cellState: "active_blank", rawMark: null, observedMarkCategory: "blank", confidence: "low", warning: "Added during review setup correction." });
      return next.sort((a, b) => a.postNumber - b.postNumber || a.targetNumber - b.targetNumber);
    });
  }
  function editTargets(postNumber: number, value: number) {
    const count = Math.max(1, Math.min(100, Math.trunc(value || 1)));
    setGrid((current) => {
      if (current.some((cell) => cell.postNumber === postNumber && cell.targetNumber > count && (cell.result === "hit" || cell.result === "miss")) && !confirm(`Changing Post ${postNumber} to ${count} targets will remove interpreted cells beyond that target count. Continue?`)) return current;
      const kept = current.filter((cell) => cell.postNumber === postNumber && cell.targetNumber <= count);
      const present = new Set(kept.map((cell) => cell.targetNumber));
      const additions = Array.from({ length: count }, (_, index) => index + 1).filter((target) => !present.has(target)).map((targetNumber) => ({ postNumber, targetNumber, result: "unknown" as ScorecardOutcome, cellState: "active_blank" as const, rawMark: null, observedMarkCategory: "blank" as const, confidence: "low" as const, warning: "Added during review setup correction." }));
      return [...current.filter((cell) => cell.postNumber !== postNumber), ...kept, ...additions].sort((a, b) => a.postNumber - b.postNumber || a.targetNumber - b.targetNumber);
    });
  }
  async function saveTraining() {
    if (!analysis || saving.current || working !== null) return;
    if (!review.ok) { setError(review.error); return; }
    if (!discipline.trim()) { setError("Select a discipline before creating the Training Score Sheet."); return; }
    if (!date.trim()) { setError("Choose a date before creating the Training Score Sheet."); return; }
    saving.current = true; setWorking("saving"); setStatus("Saving Training Score Sheet..."); setError("");
    try {
      const { data: auth } = await supabase.auth.getSession();
      const response = await fetch("/api/scorecard/training/apply", { method: "POST", headers: { "Content-Type": "application/json", ...(auth.session?.access_token ? { Authorization: `Bearer ${auth.session.access_token}` } : {}) }, body: JSON.stringify({ sessionType, discipline, totalTargets, shootingGround, shooterName, date, analysis, grid, imageFingerprint, selectedShooterCandidateId: selectedCandidateId }) });
      const json = await response.json();
      if (!response.ok) { if (json.scoreSheetId) setExistingSheetId(json.scoreSheetId); throw new Error(json.error?.message || "Save failed."); }
      router.push(`/training-score-sheets/${json.scoreSheetId}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Save could not be completed. Check your history before retrying."); setStatus("");
    } finally {
      saving.current = false; setWorking(null);
    }
  }

  return <main>
    <div className="card">
      <AppBackButton fallback="/results" />
      <p className="eyebrow">Import scorecard</p>
      <h2>Import scorecard photo</h2>
      <p className="muted">Start with minimal Training metadata, upload a paper scorecard, review the detected structure and targets, then confirm before saving.</p>
      <label>Session type<select disabled={working !== null} value={sessionType} onChange={(event) => setSessionType(event.target.value as "Training" | "Competition")}><option>Training</option><option>Competition</option></select></label>
      <label>Discipline<input disabled={working === "saving"} value={discipline} onChange={(event) => setDiscipline(event.target.value)} placeholder="Required before saving" /></label>
      <label>Expected total targets<input disabled={working === "saving"} type="number" min={1} value={totalTargets} onChange={(event) => setTotalTargets(event.target.value)} placeholder="Optional" /></label>
      <label>Shooting ground<input disabled={working === "saving"} value={shootingGround} onChange={(event) => setShootingGround(event.target.value)} placeholder="Optional" /></label>
      <label>Shooter name<input disabled={working === "saving"} value={shooterName} onChange={(event) => setShooterName(event.target.value)} placeholder="Optional" /></label>
      <label>Date<input disabled={working === "saving"} type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
      <div className="btns"><button className="button" type="button" disabled={working === "saving"} onClick={() => camera.current?.click()}>Take photo</button><button className="button secondary" type="button" disabled={working === "saving"} onClick={() => library.current?.click()}>Choose from library</button></div>
      <input disabled={working === "saving"} ref={camera} hidden type="file" accept="image/*" capture="environment" onChange={choose} /><input disabled={working === "saving"} ref={library} hidden type="file" accept="image/*" onChange={choose} />
      {file && <p className="small muted">Selected: {file.name}</p>}
      <button className="button" type="button" disabled={!file || working !== null} onClick={analyze}>Analyze</button>
      {status && <p className="notice small">{status}</p>}{error && <div className="error">{error}</div>}{existingSheetId && <a className="button secondary" href={`/training-score-sheets/${existingSheetId}`}>Open existing score sheet</a>}
    </div>
    {analysis && analysis.shooterRows.length > 1 && <div className="card"><label>Choose your shooter row<select value={selectedCandidateId} disabled={working !== null} onChange={(event) => { const id = event.target.value; if (selectedCandidateId) reviewedDrafts.current.set(selectedCandidateId, grid); setSelectedCandidateId(id); setExistingSheetId(null); setGrid(reviewedDrafts.current.get(id) ?? analysis.shooterRows.find((row) => row.candidateId === id)?.grid ?? []); setError(""); }}><option value="">Select a shooter before reviewing</option>{analysis.shooterRows.map((row, index) => <option key={row.candidateId} value={row.candidateId}>{row.displayName || `Shooter row ${index + 1}`}</option>)}</select></label></div>}
    {grid.length > 0 && <div className="card">
      <h3>Detected scorecard</h3>{!review.ok && <p className="notice">{review.error}</p>}<p className="small muted">{postCount} posts · {summary.totalTargets} targets. Review setup and scores before saving.</p>
      <label className="small">Posts<input disabled={working === "saving"} type="number" min={1} max={100} value={postCount} onChange={(event) => editPostCount(Number(event.target.value))} /></label>
      <div className="compactSummary">{Array.from({ length: postCount }, (_, index) => { const post = index + 1; const count = grid.filter((cell) => cell.postNumber === post).length || 1; return <label className="small" key={post}>P{post}<input disabled={working === "saving"} type="number" min={1} max={100} value={count} onChange={(event) => editTargets(post, Number(event.target.value))} /></label>; })}</div>
      {Array.from({ length: postCount }, (_, index) => { const post = index + 1; const cells = grid.filter((cell) => cell.postNumber === post); return <div className="subcard" key={post}><h4>{reviewedPostHeading(post, cells)}</h4><div className="scorecardGrid">{cells.map((cell) => <div key={`${cell.postNumber}:${cell.targetNumber}`} className={`scorecardCell ${cell.result}`}><strong>Target {cell.targetNumber}</strong><span>{cell.result === "unknown" ? "Unknown" : cell.result === "hit" ? "Hit" : "Miss"}</span><div className="scorecardCellChoices" aria-label={`Set target ${cell.targetNumber}`}>{(["hit", "miss", "unknown"] as ScorecardOutcome[]).map((choice) => <button type="button" disabled={working === "saving"} key={choice} className={`scorecardCellChoice ${cell.result === choice ? "selected" : ""}`} aria-pressed={cell.result === choice} onClick={() => setCell(cell, choice)}>{choice === "unknown" ? "?" : choice === "hit" ? "Hit" : "Miss"}</button>)}</div></div>)}</div></div>; })}
      {sessionType === "Training" ? <><button className="button" type="button" disabled={!canSaveTraining} onClick={saveTraining}>Confirm and create Training Score Sheet</button>{!discipline.trim() && <p className="error small">Select a discipline before creating the Training Score Sheet.</p>}{!date.trim() && <p className="error small">Choose a date before creating the Training Score Sheet.</p>}</> : <p className="warning small">Competition imports should use an existing competition session so the reviewed scorecard can be applied to that session.</p>}
    </div>}
  </main>;
}
