import assert from 'node:assert/strict';
import {execSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
execSync('npx tsc lib/results/duplicates.ts lib/leirdue/duplicates.ts --ignoreConfig --module NodeNext --moduleResolution NodeNext --target ES2022 --lib ES2022,DOM --outDir /tmp/cpl-duplicate-tests --skipLibCheck',{stdio:'inherit'});
const {potentialCompetitionDuplicate:compare}=await import('/tmp/cpl-duplicate-tests/results/duplicates.js');
const {leirdueResultSourceIdentity}=await import('/tmp/cpl-duplicate-tests/leirdue/sourceIdentity.js');
const {compareLeirdueDuplicate}=await import('/tmp/cpl-duplicate-tests/leirdue/duplicates.js');
const candidate={name:'Øst Cup 2026',competition_date:'2026-11-20',discipline:'Compak Sporting'};
const row={...candidate,id:'own-result',own_score:80,total_targets:100,session_type:'Competition'};
assert(compare(candidate,row));
assert(compare({...candidate,name:'Ost-Cup 2026'},row),'accent/punctuation differences are reviewable');
assert.equal(compare({...candidate,competition_date:'2026-11-21'},row),null);
assert.equal(compare({...candidate,discipline:'Skeet'},row),null);
assert.equal(compare({...candidate,name:'Other event'},row),null);
assert.equal(compare(candidate,{...row,data_origin:'test'}),null);
assert.equal(compare(candidate,{...row,session_type:'Training'}),null);
assert.equal(compare({...candidate,data_origin:'demo'},row),null);
const source='https://www.leirdue.net/?stevne=123&liste_id=456';
const imported={...row,name:'Example cup',leirdue_result_url:source,notes:null,import_metadata:{shooterName:'Alex Example'},own_score:73,total_targets:75};
const incoming={name:'Example cup',date:row.competition_date,discipline:row.discipline,shooterName:'Alex Example',leirdueUrl:source,ownScore:72,totalTargets:73,winningScore:73};
assert.equal(compareLeirdueDuplicate(incoming,imported).exact,true,'same stable source identity remains duplicate after manual score/count correction');
assert.equal(compareLeirdueDuplicate({...incoming,date:'2026-11-21'},imported),null,'source URLs reused on another date are not automatically exact');
assert.equal(compareLeirdueDuplicate(incoming,{...imported,data_origin:'demo'}).exact,true,'exact legacy source is detected even when excluded from statistics');
assert.equal(compareLeirdueDuplicate(incoming,{...imported,data_origin:'test'}).exact,true);
assert.equal(compareLeirdueDuplicate({...incoming,ownScore:null,totalTargets:null,winningScore:null,name:'Different event'},{...imported,name:'Another event',leirdue_result_url:null,import_metadata:null,own_score:0,total_targets:0,winning_score:0}),null,'null numeric fields do not match zero scores');
assert.equal(compareLeirdueDuplicate({...incoming,name:row.name,ownScore:72},{...row,own_score:73,leirdue_result_url:null,notes:null}).exact,false,'manual result is reviewed across methods even when score changed');

const page=readFileSync('app/import/leirdue/page.tsx','utf8');
const fn=page.slice(page.indexOf('function candidateReviewCounts('),page.indexOf('\nfunction ',page.indexOf('function candidateReviewCounts(')+1));
const js=ts.transpileModule(fn,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
const groups=new Function('sortCandidatesForReview','visibleImportCandidate','isManualLinkCandidate',js+';return candidateReviewCounts;')((rows)=>rows,()=>true,()=>true)([{category:'recommended'},{category:'review'},{category:'recommended',alreadyImported:true}]);
assert.equal(groups.totalCandidateCount,3,'manual-link recommended rows appear in only one group');
assert.equal(groups.confirmedCount,1);assert.equal(groups.possibleCount,1);assert.equal(groups.alreadyImportedCount,1);

const saveSource=readFileSync('app/api/clayarena/save/route.ts','utf8');
const compiled=ts.transpileModule(saveSource,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
async function saveCase({approved=false,readFailure=false,exact=false,user=true}={}){
 let inserts=0;
 const module={exports:{}};
 const database={auth:{getUser:async()=>({data:{user:user?{id:'owner'}:null}})},from:()=>({select:()=>({eq(){return this},maybeSingle:async()=>({data:exact?{id:'existing'}:null,error:null})}),insert:()=>{inserts++;return {select:()=>({single:async()=>({data:{id:'new'},error:null})})};}})};
 new Function('require','module','exports',compiled)((name)=>{
  if(name==='next/server')return {NextResponse:{json:(body,options)=>({body,status:options?.status||200})}};
  if(name==='@supabase/supabase-js')return {createClient:()=>database};
  if(name==='@/lib/results/metrics')return {resultQualityIssues:()=>[]};
  if(name==='@/lib/disciplines')return {DISCIPLINE_OPTIONS:['Compak Sporting']};
  if(name==='@/lib/clayarena/parser')return {validateClayArenaUrl:()=>({url:'https://clayarena.com/en/competitions/cup/results/'})};
  if(name==='@/lib/results/readDuplicates')return {readCompetitionDuplicates:async(_db,userId)=>{assert.equal(userId,'owner');if(readFailure)throw Error('offline');return [{id:'own-result',name:'Example cup'}]}};
  throw Error(name);
 },module,module.exports);
 process.env.NEXT_PUBLIC_SUPABASE_URL='https://example.supabase.co';process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY='test';
 const result=await module.exports.POST(new Request('https://example.test',{method:'POST',body:JSON.stringify({allowDuplicateSave:approved,candidate:{provider:'ClayArena',sourceUrl:'https://clayarena.com/en/competitions/cup/results/',resultIdentity:'stable',competition:'Example cup',date:'2026-11-20',discipline:'Compak Sporting',ownScore:73,totalTargets:75,seriesScores:[],warnings:[],winningScore:74}})}));
 return {result,inserts};
}
assert.equal((await saveCase()).result.status,409);
assert.equal((await saveCase()).inserts,0);
assert.equal((await saveCase({approved:true})).inserts,1);
assert.equal((await saveCase({approved:true,exact:true})).inserts,0,'exact provider identity cannot be bypassed');
assert.equal((await saveCase({readFailure:true})).result.status,503);
assert.equal((await saveCase({user:false})).result.status,401);
console.log('Cross-method duplicate review, corrected sources, disjoint counts and authenticated save protection passed.');

// Exercise the batch endpoint with the real comparator and the actual source identity.
const cacheEvidence={};new Function('exports',ts.transpileModule(readFileSync('lib/leirdue/cacheEvidence.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(cacheEvidence);
const batchSource=readFileSync('app/api/leirdue/save/route.ts','utf8');
const batchCompiled=ts.transpileModule(batchSource,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
for(const origin of ['test','demo']) {
 const existing={...imported,id:'excluded-source',data_origin:origin,session_type:'Training',name:'Manually corrected title',competition_date:'2026-11-19',discipline:'FITASC Sporting',result_source_provider:'leirdue_net',result_source_identity:leirdueResultSourceIdentity(incoming)};
 const module={exports:{}};
 const inserted=[];let cachedRows=[];let checkedUrls=[];
 const db={auth:{getUser:async()=>({data:{user:{id:'owner'}},error:null})},from:(table)=>{if(table!=='sessions'){const query={select:()=>query,in:(column,values)=>{if(column==='source_url')checkedUrls.push(...values);return query;},order:()=>query,range:async()=>({data:cachedRows,error:null})};return query;}return ({select:()=>({eq(key,value){assert.equal(key,'user_id');assert.equal(value,'owner');return {order:()=>({range:async()=>({data:[existing],error:null})})};}}),insert:async rows=>{assert(rows.every(row=>row.result_source_identity!==existing.result_source_identity),'known excluded identity must never reach the atomic insert');inserted.push(...rows);return {error:null}}});}};
 new Function('require','module','exports',batchCompiled)((name)=>{
  if(name==='next/server')return {NextResponse:{json:Response.json}};
  if(name==='crypto')return {randomUUID:()=>crypto.randomUUID()};
  if(name==='@supabase/supabase-js')return {createClient:()=>db};
  if(name==='@/lib/leirdue/cacheEvidence')return cacheEvidence;
  if(name==='@/lib/leirdue/sourceIdentity')return {leirdueResultSourceIdentity};
  if(name==='@/lib/leirdue/normalize')return {nordicSafeNameKey:value=>value.toLowerCase().trim(),extractLeirdueSourceIdentifiers:url=>({stevneId:new URL(url).searchParams.get('stevne'),listeId:new URL(url).searchParams.get('liste_id')})};
  if(name==='@/lib/leirdue/duplicates')return {compareLeirdueDuplicate};
  if(name==='@/lib/leirdue/saveValidation')return {isLeirdueSaveCandidate:()=>true,leirdueWinningScoreForInsert:value=>value};
  if(name==='@/lib/leirdue/review')return {correctedFieldNames:()=>[],parsedValues:()=>({})};
  if(name==='@/lib/leirdue/paging')return {readAllSharedRows:async query=>({rows:(await query(0,499)).data,error:null})};
  throw Error(name);
 },module,module.exports);
 const fresh={...incoming,clientCandidateId:'new',leirdueUrl:'https://www.leirdue.net/?stevne=789&liste_id=999',name:'New event',date:'2026-11-22'};
 const result=await (await module.exports.POST(new Request('https://example.test/api/leirdue/save',{method:'POST',body:JSON.stringify({candidates:[{...incoming,clientCandidateId:'excluded'},fresh]})}))).json();
 assert.deepEqual(result.results.map(row=>row.status),['duplicate','saved']);
 assert.equal(result.results[0].id,existing.id);
 assert.equal(inserted.length,1,'fresh result saves beside the excluded duplicate');
 assert.equal(existing.data_origin,origin,'duplicate checking does not change provenance');
 const cached={...fresh,date:'2026-11-24',name:'Old cached result',notes:'Shared Leirdue cache source.',sourceRefreshRequired:false,totalTargets:187,winningScore:187,parser_version:cacheEvidence.SHARED_LEIRDUE_PARSER_VERSION};
 const name=cached.shooterName.toLowerCase().trim();
 cachedRows=[{source_url:cached.leirdueUrl,normalized_name:name,parser_version:'leirdue-shared-v1'}];
 const stale=await (await module.exports.POST(new Request('https://example.test/api/leirdue/save',{method:'POST',body:JSON.stringify({candidates:[cached]})}))).json();
 assert.equal(stale.results[0].status,'error','a tab opened before deployment cannot import stale cached values');
 assert.match(stale.results[0].message,/Refresh this older cached result/);
 assert.equal(inserted.length,1,'stale request never reaches insertion even with a forged client version');
 const freshSnapshot={validation_status:'valid',source_url:cached.leirdueUrl,normalized_name:name,parser_version:cacheEvidence.SHARED_LEIRDUE_PARSER_VERSION,parsed_at:'2026-12-15T22:00:00Z',score:cached.ownScore,total_targets:75,winning_score:73,series_scores:[]};
 cachedRows=[freshSnapshot];
 const refreshedBehindOldTab=await (await module.exports.POST(new Request('https://example.test/api/leirdue/save',{method:'POST',body:JSON.stringify({candidates:[cached]})}))).json();
 assert.equal(refreshedBehindOldTab.results[0].status,'error','background reparse must not authorize an old tab with 72/187');
 const proof=cacheEvidence.cacheSnapshotProof('shared',freshSnapshot);
 const originalParsed={ownScore:cached.ownScore,totalTargets:75,winningScore:73,seriesScores:[]};
 const hydrated=cacheEvidence.applySharedCacheEvidence({...cached,totalTargets:75,winningScore:73,seriesScores:[]},freshSnapshot);
 assert.equal(hydrated.cacheEvidenceKey,proof.key,'fresh cache candidates receive the matching snapshot identity');
 assert.equal(cacheEvidence.cacheSnapshotProof('shared',{...freshSnapshot,validation_status:'invalid'}),null,'invalidated cache rows cannot issue evidence');

 const changedBehindProof=await (await module.exports.POST(new Request('https://example.test/api/leirdue/save',{method:'POST',body:JSON.stringify({candidates:[{...cached,cacheEvidenceKey:proof.key,originalParsed:{...originalParsed,totalTargets:187}}]})}))).json();
 assert.equal(changedBehindProof.results[0].status,'error','a current key cannot authorize different original numeric values');
 const verified=await (await module.exports.POST(new Request('https://example.test/api/leirdue/save',{method:'POST',body:JSON.stringify({candidates:[{...cached,totalTargets:75,winningScore:73,cacheEvidenceKey:proof.key,originalParsed}]})}))).json();
 assert.equal(verified.results[0].status,'saved','the matching source snapshot permits the normal validated save path');
 assert(cacheEvidence.verifiedCacheSnapshot({...cached,totalTargets:100,cacheEvidenceKey:proof.key,originalParsed},{source:'shared',url:cached.leirdueUrl,normalizedName:name},new Map([[proof.key,proof]])),'explicitly reviewed corrections preserve the verified original snapshot');
 const dailyRows=[1,2].map((day)=>({...freshSnapshot,event_id:'789',liste_id:String(998+day),event_date:`2026-09-${18+day}`,discipline:cached.discipline,source_url:`https://www.leirdue.net/?stevne=789&liste_id=${998+day}`,score:70,total_targets:75,winning_score:74,series_scores:[25,23,22]}));
 const dailyProofs=dailyRows.map(row=>cacheEvidence.cacheSnapshotProof('shared',row));
 const combined={...cached,date:'2026-09-19',ownScore:140,totalTargets:150,winningScore:null,seriesScores:[25,23,22,25,23,22],cacheAggregation:'sum-disjoint-days-v1',cacheEvidenceKey:undefined,cacheContributions:dailyProofs.map(proof=>proof.reference),leirdueUrl:dailyRows[0].source_url};
 const postCombined=()=>module.exports.POST(new Request('https://example.test/api/leirdue/save',{method:'POST',body:JSON.stringify({candidates:[combined]})}));
 cachedRows=[dailyRows[0],{...dailyRows[1],parser_version:'leirdue-shared-v1'}];
 assert.equal((await (await postCombined()).json()).results[0].status,'error','a stale contributing day blocks the aggregate save');
 cachedRows=dailyRows;checkedUrls=[];
 assert.equal((await (await postCombined()).json()).results[0].status,'saved','the actual save route verifies all disjoint daily snapshots');
 assert(checkedUrls.includes(dailyRows[1].source_url),'the save route loads the second source, not just the selected row');
 assert.equal(inserted.at(-1).winning_score,null);assert.equal(inserted.at(-1).import_metadata.cacheContributions.length,2);


}
console.log('Test/Demo exact identities remain protected and do not poison mixed import batches.');
