const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
function loader(overrides={}) { const cache=new Map();function load(file){file=path.resolve(file);if(cache.has(file))return cache.get(file).exports;const m={exports:{}};cache.set(file,m);new Function('require','module','exports',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText)(id=>id in overrides?overrides[id]:id.startsWith('@/')?load(id.replace('@/','')+'.ts'):id.startsWith('.')?load(path.resolve(path.dirname(file),id+'.ts')):require(id),m,m.exports);return m.exports;}return load;} const load=loader();
const {recordedSheetVolume}=load('lib/scoreSheets/trainingVolume.ts');
const sheet={id:'s',owner_user_id:'me',session_date:'2026-12-16',session_type:'training',discipline:'FITASC Sporting',number_of_posts:2,targets_per_post:10,total_targets:20};
const shooter={id:'sh',score_sheet_id:'s',linked_user_id:null,shooter_name:'Åse Øst'};
const input={userId:'me',profileName:'Åse Øst',sheets:[sheet],shooters:[shooter],scores:[],targets:[]};
const run=changes=>recordedSheetVolume({...input,...changes});
assert.deepEqual(run().logs,[],'an unused programme is not volume');assert.equal(run().coverage[0].status,'blank');
const score=(post,score,max=10)=>({score_sheet_id:'s',shooter_id:'sh',post_number:post,score,max_score:max});
const mark=(post,n,result='miss')=>({score_sheet_id:'s',shooter_id:'sh',post_number:post,target_number:n,result});
assert.equal(run({scores:[score(1,0),score(2,0)]}).logs.length,0,'persisted default zeros do not prove shooting');
let r=run({targets:[mark(1,1,'hit'),mark(1,2),mark(2,1)]});assert.equal(r.logs[0].targets_fired,3);assert.equal(r.logs[0].hits,1);assert.equal(r.logs[0].partial,true);assert.equal(r.coverage[0].status,'partial');
r=run({targets:Array.from({length:20},(_,i)=>mark(Math.floor(i/10)+1,i%10+1))});assert.equal(r.logs[0].targets_fired,20);assert.equal(r.logs[0].hits,0);assert.equal(r.coverage[0].status,'complete','explicit all-miss target marks are complete');
r=run({scores:[score(1,8),score(2,7)]});assert.equal(r.logs[0].targets_fired,20);assert.equal(r.logs[0].hits,15);assert.equal(r.coverage[0].status,'complete');
r=run({targets:[mark(1,1),mark(1,1)]});assert.equal(r.logs[0].targets_fired,1,'identical repeated marks count once');
r=run({targets:[mark(1,1),mark(1,1,'hit'),mark(1,2)]});assert.equal(r.logs[0].targets_fired,1);assert.equal(r.coverage[0].status,'invalid','a conflicting position does not establish an outcome');
for(const changes of [{scores:[score(1,11)]},{scores:[score(1,8,25)]},{scores:[score(1,8),score(1,9)]},{targets:[mark(1,11)]},{targets:[mark(3,1)]},{targets:[mark(1,1,'unknown')]}])assert.equal(run(changes).coverage[0].status,'invalid');
assert.equal(run({shooters:[{...shooter,linked_user_id:'other'}]}).coverage[0].status,'unattributed','foreign identity outranks a matching name');
assert.equal(run({shooters:[shooter,{...shooter,id:'second'}]}).coverage[0].status,'unattributed','duplicate names cannot select a self row');
assert.equal(run({profileName:'Ase Ost'}).coverage[0].status,'unattributed','no fuzzy identity assumption');
assert.equal(run({profileName:' åse   øst '}).coverage[0].status,'blank');
assert.equal(run({sheets:[{...sheet,owner_user_id:'other',session_type:'shared_training'}]}).coverage[0].status,'unattributed','a shared unlinked name is not proof');
r=run({profileName:'Changed Name',sheets:[{...sheet,owner_user_id:'other',session_type:'shared_training'}],shooters:[{...shooter,linked_user_id:'me'}],targets:[mark(1,1)]});assert.equal(r.logs[0].targets_fired,1,'explicit identity supports shared sheets and profile renames');
assert.equal(run({shooters:[{...shooter,linked_user_id:'me'},{...shooter,id:'second',linked_user_id:'me'}]}).coverage[0].status,'unattributed');
assert.equal(run({sheets:[{...sheet,session_type:'competition'}]}).logs.length,0);
r=run({sheets:[{...sheet,expected_targets_by_post:[8,12]}],scores:[score(1,7,8),score(2,11,12)]});assert.equal(r.logs[0].targets_fired,20);assert.equal(r.logs[0].hits,18);
for(const changes of [{total_targets:25},{number_of_posts:0},{expected_targets_by_post:[10]},{expected_targets_by_post:[0,20]},{targets_per_post:0}])assert.equal(run({sheets:[{...sheet,...changes}]}).coverage[0].status,'invalid');
assert.equal(run({scores:[{...score(1,8),shooter_id:'foreign'}],targets:[{...mark(1,1),score_sheet_id:'foreign'}]}).logs.length,0,'foreign relation values cannot contribute');
const {readTrainingSheetVolume}=load('lib/scoreSheets/readTrainingVolume.ts');
(async()=>{
 const parents=Array.from({length:101},(_,i)=>({...sheet,id:'s'+i}));
 const participants=parents.map(p=>({...shooter,id:'sh'+p.id,score_sheet_id:p.id,linked_user_id:'me'}));
 const marks=parents.flatMap(p=>Array.from({length:20},(_,i)=>({...mark(Math.floor(i/10)+1,i%10+1),id:p.id+'-'+i,score_sheet_id:p.id,shooter_id:'sh'+p.id})));
 const tables={training_score_sheets:parents,training_score_sheet_shooters:participants,training_score_sheet_scores:[],training_score_sheet_target_results:marks};let fail=null;const queries=[];
 const db={from(table){let ids=null;return{select(){return this},eq(){return this},in(k,v){if(k==='score_sheet_id')ids=v;return this},lte(){return this},order(){return this},async maybeSingle(){return{data:{shooter_name:'Åse Øst'},error:fail==='profile'?Error('profile unavailable'):null}},async range(from,to){queries.push({table,ids,from,to});return{data:(tables[table]||[]).filter(r=>!ids||ids.includes(r.score_sheet_id)).slice(from,to+1),error:fail===table?Error('fixture read failed'):null}}}}};
 const result=await readTrainingSheetVolume(db,'me','2026-12-16');assert.equal(result.logs.length,101);assert.equal(result.logs.reduce((s,r)=>s+r.targets_fired,0),2020);assert(queries.some(q=>q.table==='training_score_sheet_target_results'&&q.from===500),'target marks beyond the API default page are loaded');assert.equal(queries.filter(q=>q.table==='training_score_sheet_shooters').length,2,'parent batches are bounded');
 fail='training_score_sheet_target_results';await assert.rejects(readTrainingSheetVolume(db,'me','2026-12-16'),/fixture read failed/);fail='profile';await assert.rejects(readTrainingSheetVolume(db,'me','2026-12-16'),/profile unavailable/);

 // Exercise the actual Stats TSX load, filter interaction and card rendering.
 async function pageHarness(failSheet=false) {
  let cursor=0,tree;const state=[],effects=[],routes=[];
  const react={useState(v){const i=cursor++;if(!(i in state))state[i]=typeof v==='function'?v():v;return[state[i],n=>state[i]=typeof n==='function'?n(state[i]):n]},useMemo:fn=>fn(),useEffect:fn=>{if(!effects.includes(fn))effects.push(fn)}};
  const jsx=(type,props)=>({type,props:props||{}});
  const now=new Date(),today=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');
  const session=(id,type,score,total=25,extra={})=>({id,user_id:'me',name:id,discipline:'FITASC Sporting',session_type:type,total_targets:total,own_score:score,created_at:today+'T10:00:00Z',competition_date:today,...extra});
  const rows={sessions:[session('known','Training',20),session('unknown','Training',null),session('test','Training',20,25,{data_origin:'test'}),session('competition','Competition',20,25,{winning_score:24})],misses:[],training_logs:[{id:'practice',owner_user_id:'me',date:today,targets_fired:10,hits:null,discipline:'FITASC Sporting',source_type:'simple_training',upgraded_session_id:null},{id:'invalid',owner_user_id:'me',date:today,targets_fired:10,hits:11,source_type:'simple_training',upgraded_session_id:null}],training_score_sheets:[{...sheet,session_date:today}],training_score_sheet_shooters:[shooter],training_score_sheet_scores:[],training_score_sheet_target_results:[mark(1,1),mark(1,2)],user_shooting_grounds:[]};
  const db={auth:{getUser:async()=>({data:{user:{id:'me'}}})},from(table){let filters=[];const result=()=>({data:(rows[table]||[]).filter(r=>filters.every(f=>f(r))),error:failSheet&&table==='training_score_sheet_target_results'?Error('fixture failed'):null});const q={select(){return q},order(){return q},returns(){return q},eq(k,v){filters.push(r=>r[k]===v);return q},in(k,v){filters.push(r=>v.includes(r[k]));return q},is(k,v){filters.push(r=>r[k]===v);return q},not(k,op,v){filters.push(r=>r[k]!==v);return q},gt(k,v){filters.push(r=>r[k]>v);return q},lte(k,v){filters.push(r=>r[k]<=v);return q},async range(a,b){const r=result();return{...r,data:r.data.slice(a,b+1)}},async maybeSingle(){return{data:{shooter_name:'Åse Øst'},error:null}},then(resolve,reject){return Promise.resolve(result()).then(resolve,reject)}};return q}};
  const Page=loader({'react':react,'react/jsx-runtime':{jsx,jsxs:jsx,Fragment:'fragment'},'next/link':{default:'link',__esModule:true},'next/navigation':{useRouter:()=>({push:p=>routes.push(p),replace:()=>{}}),useSearchParams:()=>new URLSearchParams('type=training')},'@/lib/supabase/client':{supabase:db}})('app/stats/page.tsx').default;
  function render(){cursor=0;tree=Page()} function nodes(n){if(!n||typeof n!=='object')return[];if(Array.isArray(n))return n.flatMap(nodes);return[n,...nodes(n.props?.children)]}function text(n){if(n==null||typeof n==='boolean')return '';if(Array.isArray(n))return n.map(text).join(' ');return typeof n==='object'?text(n.props?.children):String(n)}
  render();for(const effect of [...effects])effect();for(let i=0;i<10;i++)await new Promise(resolve=>setImmediate(resolve));render();
  const card=()=>nodes(tree).find(n=>typeof n.type==='function'&&n.type.name==='TrainingVolumeInsightsCard');assert(card(),'Training view renders the actual volume card');
  if(failSheet){assert.equal(card().props.error,'Training history could not be loaded right now.');assert.match(text(card().type(card().props)),/could not be loaded/);return;}
  assert.equal(card().props.insights.trainingTargetsThisYear,37,'10 explicit practice + 25 known detailed + 2 recorded sheet marks; unknown, Test and Competition excluded');assert.equal(card().props.insights.trainingSessionsThisYear,3);assert.equal(card().props.insights.insightMessages.length,0,'partial evidence suppresses rhythm inference');assert.match(text(card().type(card().props)),/recorded targets/);assert.match(text(card().type(card().props)),/1\s+partial/);
  const discipline=nodes(tree).filter(n=>n.type==='select')[0];discipline.props.onChange({target:{value:'Compak Sporting'}});render();assert.equal(card().props.insights.trainingTargetsThisYear,0);assert.equal(card().props.coverage.length,0,'coverage respects discipline selection');
 }
 await pageHarness();await pageHarness(true);
 console.log('Personal recorded training volume passed: blank/partial/complete, all misses, variable posts, legacy zero ambiguity, identity, foreign relations, contradictions, paged/batched real reader and failed reads.');
})().catch(e=>{console.error(e);process.exitCode=1});
