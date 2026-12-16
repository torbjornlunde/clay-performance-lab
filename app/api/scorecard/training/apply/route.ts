import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { validateReviewedTrainingGrid } from "@/lib/scorecards/trainingImportReview";
import { trainingScorecardImportKey } from "@/lib/scorecards/trainingImportIdentity";

export const dynamic = "force-dynamic";
function supabaseForRequest(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Missing Supabase env");
  const auth = request.headers.get("authorization") || undefined;
  return createClient(url, key, { global: { headers: auth ? { Authorization: auth } : {} } });
}
function json(body: unknown, status = 200) { return NextResponse.json(body, { status }); }
function requiredString(value: unknown) { return typeof value === "string" && value.trim() ? value.trim() : null; }
export async function POST(request: Request) {
  try {
    const supabase = supabaseForRequest(request);
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) return json({ error: { category: "login_required", message: "Log in to save a Training Score Sheet." } }, 401);
    const body = await request.json();
    if (body.sessionType !== "Training") return json({ error: { category: "wrong_destination", message: "Choose Training to create a Training Score Sheet." } }, 400);
    const review = validateReviewedTrainingGrid(body.grid, body.totalTargets);
    if (!review.ok) return json({ error: { category: "incomplete_review", message: review.error } }, 400);
    const discipline = requiredString(body.discipline), date = requiredString(body.date);
    if (!discipline) return json({ error: { category: "missing_discipline", message: "Select a discipline before creating the Training Score Sheet." } }, 400);
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10) !== date) return json({ error: { category: "missing_date", message: "Choose a valid date before creating the Training Score Sheet." } }, 400);
    const row = body.analysis?.shooterRows?.find((candidate: any) => candidate.candidateId === body.selectedShooterCandidateId);
    if (!row || !Array.isArray(row.posts)) return json({ error: { category: "missing_review", message: "Choose and review your detected shooter row before saving." } }, 400);
    const imageFingerprint = requiredString(body.imageFingerprint);
    if (!imageFingerprint || !/^[a-f0-9]{64}$/i.test(imageFingerprint)) return json({ error: { category: "missing_source", message: "Re-analyze the selected photo before saving." } }, 400);
    const importKey = await trainingScorecardImportKey(imageFingerprint, row.candidateId);
    const grid = review.grid.map(cell => ({ postNumber: cell.postNumber, targetNumber: cell.targetNumber, result: cell.result })).sort((a,b) => a.postNumber-b.postNumber || a.targetNumber-b.targetNumber);
    const payload = { date, discipline, location: requiredString(body.shootingGround), shooterName: requiredString(body.shooterName) || requiredString(row.displayName) || "Imported shooter", imageFingerprint: imageFingerprint.toLowerCase(), candidateId: row.candidateId, grid };
    const { data, error } = await supabase.rpc("import_reviewed_training_scorecard", { p_import_key: importKey, p_payload: payload });
    if (error) {
      if (error.code === "42501") return json({ error: { category: "forbidden", message: "Approved sign-in is required to import this scorecard." } }, 403);
      if (error.code === "22023" || error.code === "22007" || error.code === "22008") return json({ error: { category: "incomplete_review", message: "Check the reviewed targets and date before saving." } }, 400);
      return json({ error: { category: "save_failed", message: "The import could not be completed. Your review is available to retry safely." } }, 500);
    }
    if (!data?.scoreSheetId) throw new Error("Missing saved sheet identity");
    if (data.reviewChanged) return json({ scoreSheetId: data.scoreSheetId, error: { category: "review_changed", message: "This photo row is already imported with different reviewed details. Open the existing score sheet before making another import." } }, 409);
    return json(data);
  } catch {
    return json({ error: { category: "save_failed", message: "Training import could not be saved. Your review is available to retry safely." } }, 500);
  }
}
