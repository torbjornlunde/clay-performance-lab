import type { LeirdueCandidate, LeirdueCacheContribution } from "./types";

// Bump whenever the interpretation of cached score/length columns changes.
export const SHARED_LEIRDUE_PARSER_VERSION = "leirdue-shared-v2-integrity";
export function sharedCacheNeedsSourceRefresh(row:{parser_version?:string|null}) {
  return row.parser_version !== SHARED_LEIRDUE_PARSER_VERSION;
}
type SnapshotRow={event_id?:string|null;liste_id?:string|null;event_date?:string|null;discipline?:string|null;validation_status?:string|null;is_importable?:boolean|null;parser_version?:string|null;candidate_quality?:string|null;source_url?:string|null;normalized_name?:string|null;shooter_name_normalized?:string|null;parsed_at?:string|null;score?:number|null;own_score?:number|null;total_targets?:number|null;winning_score?:number|null;series_scores?:number[]|null};
export function applySharedCacheEvidence(candidate:LeirdueCandidate, row:SnapshotRow):LeirdueCandidate {
  const source=cachedCandidateSource(candidate);
  if(!sharedCacheNeedsSourceRefresh(row)) {
    if(!source)return candidate;
    const proof=cacheSnapshotProof(source,row);
    if(proof) {
      const checked={...candidate,cacheEvidenceKey:proof.key,cacheContributions:[proof.reference]};
      const request={source,url:row.source_url!,normalizedName:(source==="shared"?row.normalized_name:row.shooter_name_normalized)!};
      if(verifiedCacheSnapshot(checked,request,new Map([[proof.key,proof]])))return checked;
    }
  }
  return unverifiedCachePreview(candidate, "Older cached result: refresh the original source before importing. Target count and winner are not verified.", `Unverified cached values retained at source; parser=${row.parser_version||"unknown"}.`);
}

export function unverifiedCachePreview(candidate: LeirdueCandidate, warning: string, note: string): LeirdueCandidate {
  return {...candidate,totalTargets:null,maxScore:null,winningScore:null,seriesScores:[],cacheEvidenceKey:undefined,cacheContributions:undefined,cacheAggregation:undefined,sourceRefreshRequired:true,confidence:"low",category:candidate.category==="control"?"control":"review",importRecommended:false,
    warnings:[...(candidate.warnings||[]),warning],
    notes:`${candidate.notes} ${note}`};
}

export type CachedSource = "shared" | "parsed";
export function cachedCandidateSource(candidate:Pick<LeirdueCandidate,"notes"|"cacheContributions"|"cacheAggregation">):CachedSource|null {
  if(candidate.cacheAggregation)return "shared";
  const references=cacheContributionsFor(candidate);
  if(references.length)return references[0].source;
  if (/Shared Leirdue cache source/i.test(candidate.notes||"")) return "shared";
  if (/Cache source: leirdue_parsed_result_cache/i.test(candidate.notes||"")) return "parsed";
  return null;
}
export type CacheEvidenceRequest={source:CachedSource;url:string;normalizedName:string};
export function cacheEvidenceKey(row:CacheEvidenceRequest){return JSON.stringify([row.source,row.url,row.normalizedName]);}
function numeric(value:unknown){return typeof value==="number"&&Number.isFinite(value)?value:null;}
export function cacheSnapshotProof(source:CachedSource,row:SnapshotRow) {
  const version=source==="shared"?row.parser_version:row.candidate_quality?.split("/")[2];
  const name=source==="shared"?row.normalized_name:row.shooter_name_normalized;
  if((source==="shared"?!["valid","needs_review"].includes(row.validation_status||""):row.is_importable!==true))return null;
  if(sharedCacheNeedsSourceRefresh({parser_version:version})||!row.source_url||!name||!row.parsed_at)return null;
  const identity=cacheEvidenceKey({source,url:row.source_url,normalizedName:name});
  const values={ownScore:numeric(source==="shared"?row.score:row.own_score),totalTargets:numeric(row.total_targets),winningScore:numeric(row.winning_score),seriesScores:source==="shared"&&Array.isArray(row.series_scores)?row.series_scores:[]};
  const meta={eventId:row.event_id||null,listId:row.liste_id||null,date:row.event_date?.slice(0,10)||null,discipline:row.discipline||null};
  const key=JSON.stringify([identity,version,row.parsed_at,source==="shared"?row.validation_status:row.is_importable,values,meta]);
  const reference:LeirdueCacheContribution={key,source,url:row.source_url,normalizedName:name,...meta,...values};
  return {key,identity,values,reference};
}
export function cacheContributionsFor(candidate:Pick<LeirdueCandidate,"cacheContributions">) {
  if(!Array.isArray(candidate.cacheContributions)||candidate.cacheContributions.length>10)return [];
  return candidate.cacheContributions.filter((row):row is LeirdueCacheContribution=>Boolean(row && typeof row==="object" && typeof row.key==="string" && (row.source==="shared"||row.source==="parsed") && typeof row.url==="string" && typeof row.normalizedName==="string"));
}
/** Only explicit disjoint source dates support this existing daily aggregation. */
export function sumDisjointCacheRounds(rows:LeirdueCacheContribution[]) {
  if(rows.length<2||rows.length>10)return null;
  const first=rows[0];
  if(first.source!=="shared"||!first.eventId||!first.discipline||/unknown|other/i.test(first.discipline))return null;
  const dates=new Set<string>(),lists=new Set<string>(),keys=new Set<string>();
  for(const row of rows) {
    if(row.source!=="shared"||row.eventId!==first.eventId||row.normalizedName!==first.normalizedName||row.discipline!==first.discipline||!row.listId||!row.date||!/^\d{4}-\d{2}-\d{2}$/.test(row.date))return null;
    if(dates.has(row.date)||lists.has(row.listId)||keys.has(row.key))return null;
    if(!Number.isSafeInteger(row.ownScore)||!Number.isSafeInteger(row.totalTargets)||row.ownScore!<0||row.totalTargets!<=0||row.totalTargets!>75||row.ownScore!>row.totalTargets!)return null;
    dates.add(row.date);lists.add(row.listId);keys.add(row.key);
  }
  const ordered=[...rows].sort((a,b)=>a.date!.localeCompare(b.date!));
  const ownScore=ordered.reduce((n,row)=>n+row.ownScore!,0),totalTargets=ordered.reduce((n,row)=>n+row.totalTargets!,0);
  if(totalTargets>250)return null;
  // Round leaders and placements do not establish the overall event winner/place.
  return {date:ordered[0].date!,ownScore,totalTargets,winningScore:null,placement:null,seriesScores:ordered.flatMap(row=>row.seriesScores)};
}
export function verifiedCacheSnapshot(candidate:LeirdueCandidate,request:CacheEvidenceRequest,current:Map<string,NonNullable<ReturnType<typeof cacheSnapshotProof>>>) {
  const original=candidate.originalParsed||candidate;
  if(candidate.cacheAggregation) {
    if(candidate.cacheAggregation!=="sum-disjoint-days-v1")return false;
    const references=cacheContributionsFor(candidate);
    if(references.length!==candidate.cacheContributions?.length)return false;
    const proofs=references.map(row=>current.get(row.key));
    if(proofs.some((proof,index)=>!proof||proof.identity!==cacheEvidenceKey(references[index])))return false;
    if(!proofs.some(proof=>proof?.identity===cacheEvidenceKey(request)))return false;
    const aggregate=sumDisjointCacheRounds(proofs.map(proof=>proof!.reference));
    return Boolean(aggregate && numeric(original.ownScore)===aggregate.ownScore && numeric(original.totalTargets)===aggregate.totalTargets && numeric(original.winningScore)===null && original.date===aggregate.date && JSON.stringify(original.seriesScores||[])===JSON.stringify(aggregate.seriesScores));
  }
  const proof=current.get(candidate.cacheEvidenceKey||"");
  if(!proof||proof.identity!==cacheEvidenceKey(request))return false;
  return numeric(original.ownScore)===proof.values.ownScore && numeric(original.totalTargets)===proof.values.totalTargets && numeric(original.winningScore)===proof.values.winningScore && JSON.stringify(original.seriesScores||[])===JSON.stringify(proof.values.seriesScores);
}
/** Check stored provenance, including requests from tabs opened before the gate shipped. */
export async function loadCurrentCacheEvidence(supabase:any, requests:CacheEvidenceRequest[]) {
  const current=new Map<string,NonNullable<ReturnType<typeof cacheSnapshotProof>>>();
  for(const source of ["shared","parsed"] as const) {
    const scoped=requests.filter(row=>row.source===source);if(!scoped.length)continue;
    const table=source==="shared"?"leirdue_shared_shooter_results":"leirdue_parsed_result_cache";
    const nameColumn=source==="shared"?"normalized_name":"shooter_name_normalized";
    const proofColumn=source==="shared"?"parser_version,parsed_at,validation_status,event_id,liste_id,event_date,discipline,score,total_targets,winning_score,series_scores":"candidate_quality,parsed_at,is_importable,event_id,liste_id,event_date,discipline,own_score,total_targets,winning_score";
    let complete=false;
    for(let start=0;start<10000;start+=500) {
      const {data,error}=await supabase.from(table).select(`source_url,${nameColumn},${proofColumn}`).in(nameColumn,[...new Set(scoped.map(row=>row.normalizedName))]).in("source_url",[...new Set(scoped.map(row=>row.url))]).order("id").range(start,start+499);
      if(error)return {ok:false as const,error:"Cached source verification failed. No results were saved."};
      for(const row of data||[]) {
        const proof=cacheSnapshotProof(source,row);
        if(proof)current.set(proof.key,proof);
      }
      if((data||[]).length<500){complete=true;break;}
    }
    if(!complete)return {ok:false as const,error:"Cached source verification exceeded its safe page limit. No results were saved."};
  }
  return {ok:true as const,current};
}
