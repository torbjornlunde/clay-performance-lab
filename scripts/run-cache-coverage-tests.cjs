const assert = require('node:assert/strict'), fs = require('node:fs'), ts = require('typescript');
const version = 'leirdue-shared-v2-integrity';
function compile(file, deps, transform = s => s) {
  const m = { exports: {} };
  new Function('require', 'module', 'exports', ts.transpileModule(transform(fs.readFileSync(file, 'utf8')), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(name => deps[name] || {}, m, m.exports);
  return m.exports;
}
const coverage = compile('lib/leirdue/cacheCoverage.ts', { './cacheEvidence': { SHARED_LEIRDUE_PARSER_VERSION: version } });
for (const parser_version of [undefined, null, 'leirdue-shared-v1', 'mixed-integrity-versions']) assert.equal(coverage.verifiedSharedYearCoverage({ status: 'complete', parser_version }), 'incomplete');
assert.equal(coverage.verifiedSharedYearCoverage({ status: 'complete', parser_version: version }), 'complete');
assert.equal(coverage.verifiedSharedYearCoverage({ status: 'complete', parser_version: version }, true), 'incomplete');
assert.equal(coverage.verifiedSharedYearCoverage({ status: 'incomplete', parser_version: version }), 'incomplete');
assert.equal(coverage.verifiedSharedYearCoverage(null), 'unknown');
assert.equal(coverage.verifiedSharedYearCoverage({ status: 'invented', parser_version: version }), 'unknown');
for (const [total, current] of [[100, 0], [100, 99], [100, 101], [null, null], [100, null], [-1, -1]]) assert.notEqual(coverage.sharedYearParserVersion(total, current), version);
assert.equal(coverage.sharedYearParserVersion(100, 100), version); assert.equal(coverage.sharedYearParserVersion(0, 0), version);
const deps = { '@/lib/leirdue/cacheCoverage': coverage, '@/lib/leirdue/cacheEvidence': { SHARED_LEIRDUE_PARSER_VERSION: version } };
const ingest = compile('app/api/leirdue/ingest/route.ts', deps, s => s.replace('async function refreshStatus(', 'export async function refreshStatus('));
const recent = compile('app/api/leirdue/refresh-recent/route.ts', deps, s => s.replace('async function updateYearCoverage(', 'export async function updateYearCoverage('));
function db(current, readError = null, writeError = null) {
  const writes = [];
  return { writes, from(table) {
    let filters = {}, writing = false, value;
    const q = { select() { return q }, eq(k,v) { filters[k]=v; return q }, maybeSingle: async () => ({ data: { year: 2026 }, error: null }),
      upsert(p) { writing=true; value=p; return q }, update(p) { writing=true; value=p; return q }, insert(p) { writing=true; value=p; return q },
      then(resolve,reject) {
        if(writing) { writes.push(value); return Promise.resolve({ error:writeError }).then(resolve,reject) }
        const count=table==='leirdue_shared_shooter_results' ? (filters.parser_version ? current : 100) : filters.ingestion_status==='completed' || !filters.ingestion_status && !filters.is_valid_single_event_result ? 1 : 0;
        return Promise.resolve({ count,error:readError }).then(resolve,reject);
      }
    }; return q;
  } };
}
(async()=>{
  for(const writer of [d=>ingest.refreshStatus(d,2026,1),d=>recent.updateYearCoverage(d,2026)]) {
    for(const current of [0,99,100]) { const d=db(current); await writer(d); assert.equal(d.writes.length,1); assert.equal(d.writes[0].status,current===100?'complete':'incomplete'); assert.equal(d.writes[0].parser_version,current===100?version:'mixed-integrity-versions'); }
    const denied=db(100,new Error('read failed')); await assert.rejects(writer(denied),/read failed/); assert.equal(denied.writes.length,0);
    await assert.rejects(writer(db(100,null,new Error('write failed'))),/write failed/);
  }
  // Execute the actual shared search reader, replacing only database I/O.
  process.env.NEXT_PUBLIC_SUPABASE_URL='https://example.supabase.co'; process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY='public-fixture-key';
  let status={status:'complete',parser_version:'leirdue-shared-v1'};
  const readDb={from(){const q={select(){return q},eq(){return q},in(){return q},like(){return q},ilike(){return q},order(){return q},range:async()=>({data:[],error:null}),maybeSingle:async()=>({data:status,error:null})};return q}};
  const path=require('node:path'), modules=new Map();
  function load(file){file=path.resolve(file);if(modules.has(file))return modules.get(file).exports;const m={exports:{}};modules.set(file,m);const req=name=>name==='server-only'?{}:name==='@supabase/supabase-js'?{createClient:()=>readDb}:name.startsWith('@/')?load(name.replace('@/','')+'.ts'):name.startsWith('.')?load(path.resolve(path.dirname(file),name)+'.ts'):require(name);new Function('require','module','exports',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText)(req,m,m.exports);return m.exports;}
  const reader=load('lib/leirdue/cache.ts'); const search=()=>reader.getSharedLeirdueShooterResults({shooterName:'Fixture Example',year:2026,disciplines:[],authorization:'Bearer fixture'});
  assert.equal((await search()).stats.indexingComplete,false,'legacy completed year is unverified even with no matching rows');
  status={status:'complete',parser_version:version};assert.equal((await search()).stats.indexingComplete,true,'verified year can return a genuinely empty search');
  status=null;assert.equal((await search()).stats.coverageStatus,'not_started');
  console.log('Current-parser coverage, actual status writers and search reader, stale markers, missing counts and errors passed');
})().catch(e=>{console.error(e);process.exitCode=1});
