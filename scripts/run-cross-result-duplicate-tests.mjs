import assert from 'node:assert/strict';
import {execSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
execSync('npx tsc lib/results/duplicates.ts lib/leirdue/duplicates.ts --ignoreConfig --module NodeNext --moduleResolution NodeNext --target ES2022 --lib ES2022,DOM --outDir /tmp/cpl-duplicate-tests --skipLibCheck',{stdio:'inherit'});
const {potentialCompetitionDuplicate:compare}=await import('/tmp/cpl-duplicate-tests/results/duplicates.js');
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
assert.equal(compareLeirdueDuplicate(incoming,{...imported,data_origin:'demo'}),null);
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
