const assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),ts=require('typescript');
const cache=new Map();
function load(file){file=path.resolve(file);if(cache.has(file))return cache.get(file).exports;const m={exports:{}};cache.set(file,m);const req=id=>{if(id.startsWith('@/'))return load(id.replace('@/', '')+'.ts');if(id.startsWith('.')){let p=path.resolve(path.dirname(file),id);return load(p.endsWith('.ts')?p:p+'.ts');}return require(id);};new Function('require','module','exports',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText)(req,m,m.exports);return m.exports;}
const parser=load('lib/leirdue/parser.ts');
const html='<title>Compak Sporting 2026</title><h1>Compak Sporting 2026</h1><table><tr><td>1.</td><td>Alex Example Test Club</td><td>24</td><td>25</td><td>24</td><td>73</td></tr><tr><td>2.</td><td>Blake Example Test Club</td><td>25</td><td>24</td><td>23</td><td>72</td></tr></table>';
const parsed=parser.parseLeirdueSharedResultListHtml({html,url:'https://www.leirdue.net/?stevne=1&liste_id=2',year:2026});
assert.equal(parsed.length,2);assert.deepEqual(parsed[1].seriesScores,[25,24,23]);assert.equal(parsed[1].totalTargets,75);assert.equal(parsed[1].winningScore,73);
const noLength=parser.parseLeirdueSharedResultListHtml({html:'<title>Compak 2026</title><table><tr><td>2.</td><td>Alex Example Test Club</td><td>72</td></tr></table>',url:'https://www.leirdue.net/?stevne=1&liste_id=2',year:2026});
assert.equal(noLength[0].totalTargets,null,'winner is never a substitute for unknown length');
const ex=load('lib/export/exportUserData.ts');const sessions=JSON.parse(fs.readFileSync('scripts/fixtures/december-export-anonymous.json','utf8'));
const rawCompetitions=sessions.filter(x=>x.session_type==='Competition');
assert.equal(rawCompetitions.length,62);
assert.ok(Math.abs(rawCompetitions.reduce((n,x)=>n+x.own_score/x.winning_score*100,0)/62-90.284723)<.000001,'original independent baseline before any correction');
// Only source-confirmed event-length corrections; original fixture remains immutable.
const correctedTotals={'fixture-0':75,'fixture-1':150,'fixture-7':120,'fixture-29':100,'fixture-32':200,'fixture-51':50};
const corrected=sessions.map(x=>({...x,total_targets:correctedTotals[x.id]??x.total_targets}));
const wb=ex.createUserDataWorkbook({sessions:corrected,misses:[],courses:[],targetDefinitions:[],postTargets:[]});const summary=Object.fromEntries(wb.sheets.find(x=>x.name==='Summary').rows.map(x=>[x.Metric,x.Value]));
assert.equal(summary['Total sessions'],65);assert.equal(summary['Total competitions'],62);assert.equal(summary['Total training sessions'],3);assert.ok(Math.abs(summary['Average performance % where winning score exists']-90.284723)<.000001);assert.equal(summary['Best performance %'],100);assert.equal(ex.exportFileName(new Date('2026-12-11')), 'clay-performance-lab-export-2026-12-11.xlsx');
for(const [year,count,average] of [[2024,21,90.577690],[2025,16,89.405218],[2026,25,90.601515]]){const list=sessions.filter(x=>x.session_type==='Competition'&&x.competition_date.startsWith(String(year)));assert.equal(list.length,count);const avg=list.reduce((sum,x)=>sum+x.own_score/x.winning_score*100,0)/count;assert.ok(Math.abs(avg-average)<.000001);}
console.log('December export baseline and import metadata regressions passed');
(async()=>{const Excel=require('exceljs');const input={sessions,misses:[],courses:[],targetDefinitions:[],postTargets:[]};const bytes=await ex.createUserDataXlsx(input);assert.equal(bytes[0],80);assert.equal(bytes[1],75);const book=new Excel.Workbook();await book.xlsx.load(bytes);assert.equal(book.worksheets.length,6);assert.equal(book.getWorksheet('Sessions').rowCount,66);assert.equal(book.getWorksheet('Sessions').getCell('A2').value.startsWith('fixture-'),true);const empty=new Excel.Workbook();await empty.xlsx.load(await ex.createUserDataXlsx({...input,sessions:[]}));assert.equal(empty.getWorksheet('Sessions').rowCount,1);
const rich={...corrected[0],name:'Ærlig Øvelse 日本語',notes:'source: leirdue_net. shooter_class: A. placement: 2. series_scores: 25,24,23. confidence: medium'};
const richBook=new Excel.Workbook();await richBook.xlsx.load(await ex.createUserDataXlsx({...input,sessions:[rich]}));const ws=richBook.getWorksheet('Sessions');
const col=name=>ws.getRow(1).values.indexOf(name);
assert.equal(ws.getCell(2,col('Name')).value,'Ærlig Øvelse 日本語');assert.equal(ws.getCell(2,col('Placement')).value,2);assert.equal(ws.getCell(2,col('Series 1')).value,25);assert.equal(ws.getCell(2,col('Class')).value,'A');
assert.ok(ws.getCell(2,col('Date')).value instanceof Date,'date is a real spreadsheet date');assert.equal(ws.getCell(2,col('Performance %')).numFmt,'0.00%');
const largeSessions=Array.from({length:2200},(_,i)=>({...rich,id:'large-'+i}));const largeBook=new Excel.Workbook();await largeBook.xlsx.load(await ex.createUserDataXlsx({...input,sessions:largeSessions}));assert.equal(largeBook.getWorksheet('Sessions').rowCount,2201);
console.log('XLSX ZIP signature, six sheets, stable IDs, cells and empty workbook passed');})().catch(e=>{console.error(e);process.exitCode=1});
const misses=JSON.parse(fs.readFileSync('scripts/fixtures/december-misses-anonymous.json','utf8'));
const scoring=load('lib/misses/scoring.ts');assert.equal(misses.length,122);assert.equal(scoring.totalMisses(misses),123);
const metrics=load('lib/results/metrics.ts');assert.equal(metrics.resultScore({own_score:82,total_targets:25}),null);assert.equal(metrics.hitPercentage({own_score:0,total_targets:25}),0);assert.equal(metrics.resultScore({total_targets:25}),null);
assert.equal(metrics.summarizeResults([{own_score:10,total_targets:10},{own_score:20,total_targets:100}]).weightedHitPercentage,30/110*100);
assert.equal(metrics.resultQualityIssues({own_score:95,total_targets:25}).length,1);
const privateWorkbook=ex.createUserDataWorkbook({sessions:[],misses:[{session_id:'other-user',comment:'private'}],courses:[],targetDefinitions:[],postTargets:[]});assert.equal(privateWorkbook.sheets.find(x=>x.name==='Misses').rows.length,0,'orphan/foreign-session details never reach the workbook');
const sti='<title>Leirduesti 2026</title><table><tr><td>1</td><td>Alex Example Test Club</td><td>10</td><td>10</td><td>9</td><td>10</td><td>10</td><td>49</td></tr></table>';
assert.equal(parser.parseLeirdueSharedResultListHtml({html:sti,url:'https://www.leirdue.net/?stevne=2&liste_id=3',year:2026})[0].totalTargets,50,'five Leirduesti posts are not five 25-clay rounds');
