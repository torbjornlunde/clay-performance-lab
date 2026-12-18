const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
function loader(overrides={}){const cache=new Map();function load(file){file=path.resolve(file);if(cache.has(file))return cache.get(file).exports;const m={exports:{}};cache.set(file,m);const req=id=>id in overrides?overrides[id]:id.startsWith('@/')?load(id.replace('@/','')+'.ts'):id.startsWith('.')?load(path.resolve(path.dirname(file),id)+'.ts'):require(id);new Function('require','module','exports',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText)(req,m,m.exports);return m.exports;}return load;}
const load=loader(),ex=load('lib/export/exportUserData.ts');
const empty={sessions:[],misses:[],courses:[],targetDefinitions:[]};
const data={...empty,exportOwnerId:'own',practiceLogs:[{id:'p',owner_user_id:'own',date:'2026-12-16',source_type:'simple_training',targets_fired:50,hits:null,notes:'Ærlig øvelse 日本語'},{id:'foreign-log',owner_user_id:'other',notes:'FOREIGN-PRIVATE'}],scoreSheets:[{id:'s',owner_user_id:'own',title:'Practice',session_date:'2026-12-16',session_type:'training',number_of_posts:5,total_targets:50,expected_targets_by_post:[10,10,10,10,10]},{id:'foreign-sheet',owner_user_id:'other',title:'FOREIGN-PRIVATE'}],sheetShooters:[{id:'sh',score_sheet_id:'s',shooter_name:'Fixture Example',total_score:0},{id:'foreign-shooter',score_sheet_id:'foreign-sheet',shooter_name:'FOREIGN-PRIVATE'}],sheetScores:[{id:'sc',score_sheet_id:'s',shooter_id:'sh',post_number:1,score:0,max_score:10},{id:'bad-link',score_sheet_id:'s',shooter_id:'foreign-shooter',score:99,max_score:100},{id:'foreign-score',score_sheet_id:'foreign-sheet',shooter_id:'foreign-shooter',score:99,max_score:100}],sheetTargets:[{id:'t',score_sheet_id:'s',shooter_id:'sh',post_number:1,target_number:1,result:'miss'},{id:'bad-target',score_sheet_id:'s',shooter_id:'foreign-shooter',result:'FOREIGN-PRIVATE'}],scorecardImports:[{owner_user_id:'own',import_key:'key',score_sheet_id:'s',request_hash:'hash',created_at:'2026-12-16T12:00:00Z'},{owner_user_id:'other',import_key:'FOREIGN-PRIVATE',score_sheet_id:'foreign-sheet'}]};
const wb=ex.createUserDataWorkbook(data),sheet=name=>wb.sheets.find(s=>s.name===name);
assert.equal(wb.sheets.length,13);assert.equal(sheet('Export checks').rows.length,2);assert.equal(sheet('Practice logs').rows.length,1);assert.equal(sheet('Practice logs').rows[0]['Recorded hits'],null);assert.equal(sheet('Practice logs').rows[0]['Hit %'],null);assert.equal(sheet('Sheet scores').rows.length,1);assert.equal(sheet('Sheet scores').rows[0]['Hit %'],null);assert.equal(sheet('Sheet targets').rows.length,1);assert.equal(sheet('Scorecard imports').rows.length,1);assert(!JSON.stringify(wb).includes('FOREIGN-PRIVATE'));assert(!JSON.stringify(wb).includes('foreign-shooter'));assert.throws(()=>ex.createUserDataWorkbook({...empty,practiceLogs:[]}),/owner identity/);
assert.equal(ex.createUserDataWorkbook(empty).sheets.length,6,'original six-sheet API/fixture stays valid');
const oversized='🙂'.repeat(20000)+' ÆØÅ 日本語';const long=ex.createUserDataWorkbook({...data,practiceLogs:[{...data.practiceLogs[0],notes:oversized}]});const chunks=long.sheets.find(s=>s.name==='Long text').rows;assert(chunks.every(r=>r.Text.length<=30000));assert.equal(chunks.map(r=>r.Text).join(''),oversized);assert(chunks.every(r=>r.Worksheet==='Practice logs'&&r.Row===2&&r.Column==='Notes'));assert.match(long.sheets.find(s=>s.name==='Practice logs').rows[0].Notes,/See Long text/);
(async()=>{
 const Excel=require('exceljs'),book=new Excel.Workbook();const bytes=await ex.createUserDataXlsx(data);
 const zip=await require('jszip').loadAsync(bytes);
 const styles=await zip.file('xl/styles.xml').async('string');
 const font=styles.match(/<font>(.*?)<\/font>/s)?.[1] || '';
 assert.deepEqual([...font.matchAll(/<(\w+)\b/g)].map(m=>m[1]),['sz','color','name','family','scheme'],'Office-compatible default font order');
 await book.xlsx.load(bytes);assert.equal(book.worksheets.length,13);
 const cell=(name,header)=>{const s=book.getWorksheet(name);const idx=s.getRow(1).values.indexOf(header);assert(idx>0);return s.getCell(2,idx)};
 assert(cell('Practice logs','Date').value instanceof Date);assert.equal(cell('Practice logs','Recorded hits').value,null);assert.equal(cell('Practice logs','Notes').value,'Ærlig øvelse 日本語');assert.equal(cell('Sheet scores','Hit %').value,null);assert.equal(cell('Sheet scores','Stored score').value,0);assert.equal(cell('Sheet scores','Coverage').value,'partial');assert(cell('Scorecard imports','Created at').value instanceof Date);
 assert(book.getWorksheet('Scorecard imports').getColumn(4).width>=22);
 assert.equal(cell('Scorecard imports','Created at').value.toISOString(),'2026-12-16T12:00:00.000Z');
 const summary=book.getWorksheet('Summary');
 assert(summary.getColumn(2).width>=22);
 assert.equal(summary.getCell('B16').alignment.wrapText,true);
 const largeBook=new Excel.Workbook();
 const big=await ex.createUserDataXlsx({...data,practiceLogs:[{...data.practiceLogs[0],notes:oversized}]});
 const xml=await (await require("jszip").loadAsync(big)).file("xl/sharedStrings.xml").async("string");
 console.log("UTF8",xml.includes(chunks[0].Text),xml.includes(chunks[1].Text),xml.includes("\ufffd"),xml.match(/🙂/gu)?.length);
 await largeBook.xlsx.load(big);
 const values=largeBook.getWorksheet('Long text').getColumn(6).values.slice(2);console.log("CHUNKS",values.map((x,i)=>[x.length,x===chunks[i].Text,x.indexOf('\ufffd'),x.slice(-12)]));
 // Exercise actual spreadsheet cells, including real zero, missing and contradictory posts.
 const mixed={...data,
   sheetScores:[0,0,7,2,7].map((score,i)=>({...data.sheetScores[0],id:'post'+i,post_number:i+1,score})),
   sheetTargets:[...Array.from({length:10},(_,i)=>({...data.sheetTargets[0],id:'miss'+i,target_number:i+1})),
     {...data.sheetTargets[0],post_number:4,result:'hit'},
     ...Array.from({length:10},(_,i)=>({...data.sheetTargets[0],id:'conflict'+i,post_number:5,target_number:i+1}))]};
 const mixedBook=new Excel.Workbook(); await mixedBook.xlsx.load(await ex.createUserDataXlsx(mixed));
 const posts=mixedBook.getWorksheet('Sheet scores');
 const column=h=>Array.from({length:5},(_,i)=>posts.getCell(i+2,posts.getRow(1).values.indexOf(h)).value);
 assert.deepEqual(column('Coverage'),['complete','blank','complete','partial','invalid']);
 assert.deepEqual(column('Hit %'),[0,null,0.7,null,null]);
 assert.deepEqual(column('Recorded targets'),[10,null,10,1,10]);
 assert.deepEqual(column('Recorded score'),[0,null,7,null,null]);
 assert.deepEqual(column('Stored score'),[0,0,7,2,7]);
 assert.equal(posts.getCell(2,posts.getRow(1).values.indexOf('Hit %')).numFmt,'0.00%');
 const unknownProgramme=ex.createUserDataWorkbook({...mixed,scoreSheets:[{...data.scoreSheets[0],total_targets:null}]});
 assert(unknownProgramme.sheets.find(s=>s.name==='Sheet scores').rows.every(r=>r['Hit %']===null && r.Coverage==='invalid'));
 const logs=Array.from({length:501},(_,i)=>({id:'p'+String(i).padStart(4,'0'),owner_user_id:'own',source_type:'simple_training',targets_fired:50,hits:null}));
 const parents=Array.from({length:101},(_,i)=>({id:'s'+i,owner_user_id:'own',session_type:'training'}));
 const shooters=parents.map(s=>({id:'sh'+s.id,score_sheet_id:s.id,shooter_name:'Fixture'}));
 const scores=parents.map(s=>({id:'sc'+s.id,score_sheet_id:s.id,shooter_id:'sh'+s.id,post_number:1,score:0,max_score:10}));
 const tables={sessions:[],training_logs:[...logs,{id:'foreign-log',owner_user_id:'other',notes:'FOREIGN-PRIVATE'}],training_score_sheets:[...parents,{id:'foreign-sheet',owner_user_id:'other'}],training_score_sheet_shooters:[...shooters,{id:'foreign-shooter',score_sheet_id:'foreign-sheet',shooter_name:'FOREIGN-PRIVATE'}],training_score_sheet_scores:scores,training_score_sheet_target_results:[],training_scorecard_import_receipts:parents.map((s,i)=>({owner_user_id:'own',score_sheet_id:s.id,import_key:'key'+i}))};
 const queries=[],exports=[];let failTable=null,authenticated=true;
 const db={auth:{getUser:async()=>({data:{user:authenticated?{id:'own'}:null},error:null})},from(table){const filters=[],q={select(){return q},returns(){return q},eq(k,v){filters.push(row=>row[k]===v);queries.push({table,eq:k,value:v});return q},in(k,values){filters.push(row=>values.includes(row[k]));queries.push({table,in:k,values});return q},order(key){assert(!(table==='training_scorecard_import_receipts'&&key==='id'),'receipt uses its actual stable primary key');return q},range:async(start,end)=>{queries.push({table,start,end});return table===failTable?{data:null,error:new Error('fixture access failed')}:{data:(tables[table]||[]).filter(row=>filters.every(fn=>fn(row))).slice(start,end+1),error:null}}};return q}};
 const client=loader({'@/lib/supabase/client':{supabase:db},'@/lib/export/exportUserData':{exportFileName:()=> 'fixture.xlsx',exportUserDataToExcel:async input=>exports.push(ex.createUserDataWorkbook(input))}})('lib/export/exportMyDataClient.ts');
 assert.equal((await client.exportMyDataForCurrentUser()).authenticated,true);assert.equal(exports.length,1);const result=exports[0];assert.equal(result.sheets.find(s=>s.name==='Practice logs').rows.length,501);assert.equal(result.sheets.find(s=>s.name==='Score sheets').rows.length,101);assert(!JSON.stringify(result).includes('FOREIGN-PRIVATE'));
 for(const table of ['training_logs','training_score_sheets','training_scorecard_import_receipts'])assert(queries.some(q=>q.table===table&&q.eq==='owner_user_id'&&q.value==='own'));
 assert(queries.some(q=>q.table==='training_logs'&&q.start===500),'every practice-log page is read');assert(queries.filter(q=>q.table==='training_score_sheet_scores'&&q.in==='score_sheet_id').length===2,'owned parent batches are bounded to 100');
 failTable='training_score_sheet_scores';await assert.rejects(client.exportMyDataForCurrentUser(),/fixture access failed/);assert.equal(exports.length,1,'failure never emits a partial workbook');
 authenticated=false;assert.equal((await client.exportMyDataForCurrentUser()).authenticated,false);assert.equal(exports.length,1);
 console.log('Training XLSX export passed: complete typed sheets, unknown/zero, Unicode/long text, owned relations, paging/batching, foreign privacy and no partial files');
})().catch(e=>{console.error(e);process.exitCode=1});
