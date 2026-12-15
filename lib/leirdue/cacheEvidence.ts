import type { LeirdueCandidate } from "./types";

// Bump whenever the interpretation of cached score/length columns changes.
export const SHARED_LEIRDUE_PARSER_VERSION = "leirdue-shared-v2-integrity";
export function sharedCacheNeedsSourceRefresh(row:{parser_version?:string|null}) {
  return row.parser_version !== SHARED_LEIRDUE_PARSER_VERSION;
}
export function applySharedCacheEvidence(candidate:LeirdueCandidate, row:{parser_version?:string|null}):LeirdueCandidate {
  if(!sharedCacheNeedsSourceRefresh(row)) return candidate;
  return {...candidate,totalTargets:null,maxScore:null,winningScore:null,seriesScores:[],sourceRefreshRequired:true,confidence:"low",category:candidate.category==="control"?"control":"review",importRecommended:false,
    warnings:[...(candidate.warnings||[]),"Older cached result: refresh the original source before importing. Target count and winner are not verified."],
    notes:`${candidate.notes} Unverified cached values retained at source; parser=${row.parser_version||"unknown"}.`};
}

export type CachedSource = "shared" | "parsed";
export function cachedCandidateSource(candidate:Pick<LeirdueCandidate,"notes">):CachedSource|null {
  if (/Shared Leirdue cache source/i.test(candidate.notes||"")) return "shared";
  if (/Cache source: leirdue_parsed_result_cache/i.test(candidate.notes||"")) return "parsed";
  return null;
}
export type CacheEvidenceRequest={source:CachedSource;url:string;normalizedName:string};
export function cacheEvidenceKey(row:CacheEvidenceRequest){return JSON.stringify([row.source,row.url,row.normalizedName]);}
/** Check stored provenance, including requests from tabs opened before the gate shipped. */
export async function loadCurrentCacheEvidence(supabase:any, requests:CacheEvidenceRequest[]) {
  const current=new Set<string>();
  for(const source of ["shared","parsed"] as const) {
    const scoped=requests.filter(row=>row.source===source);if(!scoped.length)continue;
    const table=source==="shared"?"leirdue_shared_shooter_results":"leirdue_parsed_result_cache";
    const nameColumn=source==="shared"?"normalized_name":"shooter_name_normalized";
    const proofColumn=source==="shared"?"parser_version":"candidate_quality";
    let complete=false;
    for(let start=0;start<10000;start+=500) {
      const {data,error}=await supabase.from(table).select(`source_url,${nameColumn},${proofColumn}`).in(nameColumn,[...new Set(scoped.map(row=>row.normalizedName))]).in("source_url",[...new Set(scoped.map(row=>row.url))]).order("id").range(start,start+499);
      if(error)return {ok:false as const,error:"Cached source verification failed. No results were saved."};
      for(const row of data||[]) {
        const version=source==="shared"?row.parser_version:row.candidate_quality?.split("/")[2];
        if(!sharedCacheNeedsSourceRefresh({parser_version:version})) current.add(cacheEvidenceKey({source,url:row.source_url,normalizedName:row[nameColumn]}));
      }
      if((data||[]).length<500){complete=true;break;}
    }
    if(!complete)return {ok:false as const,error:"Cached source verification exceeded its safe page limit. No results were saved."};
  }
  return {ok:true as const,current};
}
