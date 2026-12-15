import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import type { LeirdueCandidate, LeirdueDuplicateMatch, LeirdueDuplicateStatus } from "@/lib/leirdue/types";
import { compareLeirdueDuplicate, type LeirdueDuplicateSessionRow } from "@/lib/leirdue/duplicates";
import { readAllSharedRows } from "@/lib/leirdue/paging";

export const dynamic = "force-dynamic";

type DuplicateBody = {
  candidates?: unknown;
};

type DuplicateResult = {
  clientCandidateId?: string;
  candidate: LeirdueCandidate;
  status: LeirdueDuplicateStatus;
  matches: LeirdueDuplicateMatch[];
};

function supabaseForRequest(request: Request) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) throw new Error("Missing Supabase environment variables.");
  const authorization = request.headers.get("authorization") || undefined;
  return createClient(supabaseUrl, supabaseAnonKey, { global: { headers: authorization ? { Authorization: authorization } : {} } });
}

function isCandidate(value: unknown): value is LeirdueCandidate {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<LeirdueCandidate>;
  return typeof candidate.clientCandidateId === "string" && candidate.clientCandidateId.trim().length > 0 && typeof candidate.name === "string" && typeof candidate.discipline === "string" && typeof candidate.leirdueUrl === "string";
}

export async function POST(request: Request) {
  let body: DuplicateBody;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid duplicate check request." }, { status: 400 });
  }

  if (!Array.isArray(body.candidates)) return NextResponse.json({ error: "Candidates must be an array." }, { status: 400 });
  if (body.candidates.some((candidate) => !isCandidate(candidate))) return NextResponse.json({ error: "Every duplicate-check candidate requires valid source fields and a clientCandidateId." }, { status: 400 });
  const candidates = body.candidates as LeirdueCandidate[];
  const candidateIds = candidates.map((candidate) => candidate.clientCandidateId as string);
  if (new Set(candidateIds).size !== candidateIds.length) return NextResponse.json({ error: "Duplicate clientCandidateId values are not allowed." }, { status: 400 });
  if (candidates.length === 0) return NextResponse.json({ results: [] });

  const supabase = supabaseForRequest(request);
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) return NextResponse.json({ error: "You must be logged in to check Leirdue duplicates." }, { status: 401 });

  const { rows, error } = await readAllSharedRows<LeirdueDuplicateSessionRow>(async (start, end) => supabase
    .from("sessions")
    .select("id,name,discipline,competition_date,own_score,total_targets,winning_score,leirdue_result_url,notes,import_log,import_metadata,session_type,data_origin,result_source_provider,result_source_identity")
    .eq("user_id", userData.user.id)
    .order("id", { ascending: true })
    .range(start, end));
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const results: DuplicateResult[] = candidates.map((candidate) => {
    const matches = rows
      .map((row) => compareLeirdueDuplicate(candidate, row))
      .filter((match): match is LeirdueDuplicateMatch => Boolean(match));
    const status: LeirdueDuplicateStatus = matches.some((match) => match.exact) ? "exact" : matches.length > 0 ? "possible" : "new";
    return { clientCandidateId: candidate.clientCandidateId, candidate, status, matches };
  });

  return NextResponse.json({ results });
}
