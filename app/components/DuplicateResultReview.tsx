"use client";
import Link from "next/link";
import { useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { readCompetitionDuplicates } from "@/lib/results/readDuplicates";
import type { CompetitionIdentity, PotentialCompetitionDuplicate } from "@/lib/results/duplicates";

export function useDuplicateResultReview(candidate:CompetitionIdentity, reviewContext?:unknown) {
  const key=JSON.stringify([candidate,reviewContext]);
  const [review,setReview]=useState<{key:string;matches:PotentialCompetitionDuplicate[];approved:boolean}|null>(null);
  const current=review?.key===key ? review : null;
  async function check(userId:string) {
    const matches=await readCompetitionDuplicates(supabase,userId,candidate);
    if(!matches.length) return true;
    // Approval applies only to the exact event fields and records already reviewed.
    if(current?.approved && matches.every(match=>current.matches.some(previous=>previous.id===match.id))) return true;
    setReview({key,matches,approved:false});
    return false;
  }
  return {check, matches:current?.matches || [],approved:current?.approved || false,approve:(approved:boolean)=>setReview(previous=>previous?.key===key ? {...previous,approved} : previous)};
}
export function DuplicateResultReview({review}:{review:ReturnType<typeof useDuplicateResultReview>}) {
  if(!review.matches.length) return null;
  return <div className="notice" role="status"><strong>Possible existing result</strong><p>A competition with similar details is already saved.</p><ul>{review.matches.map(match=><li key={match.id}><Link href={`/sessions/${match.id}`}>{match.name}</Link> — {match.reason}</li>)}</ul><label><input type="checkbox" checked={review.approved} onChange={event=>review.approve(event.target.checked)} /> I reviewed the existing records. This is a separate result.</label></div>;
}
