const esbuild=require("esbuild"), pw=require("playwright-core"), fs=require("node:fs"), assert=require("node:assert/strict");
const stubs={
 "next/link":'export default "a"',
 "next/navigation":'const router={replace:v=>window.redirect=v,push:v=>window.redirect=v}; export const usePathname=()=>location.pathname,useParams=()=>({id:location.pathname.split("/").pop()}),useRouter=()=>router,useSearchParams=()=>new URLSearchParams()',
 "@/lib/supabase/client":'export const supabase=globalThis.fake',
 "@/lib/analytics":'export function recordAnalyticsEvent(){}',
 "@/hooks/useScreenWakeLock":'export const useScreenWakeLock=()=>({setEnabled(){}})',
 "@/app/components/scoreSheets/ShooterIdentityPicker":"export default ()=>null",
 "@/app/components/scoreSheets/ProgrammeEditor":"export default ()=>null"
};
async function run(){
 const chrome=(await import(require("node:url").pathToFileURL(require.resolve("@sparticuz/chromium")).href)).default;
 const bundle=await esbuild.build({stdin:{contents:"let online=true, account=sessionStorage.getItem(\"qa-owner\")||\"A\", authListener, unlock, outgoing=[], scores=[], updateCount=0;\nwindow.reads=0;\nconst React = require('react'), { act } = React;\nconst {createRoot} = require('react-dom/client');\nconst user = () => ({id:account});\nconst sheetId=location.pathname.split('/').pop();\nwindow.kind=location.pathname.startsWith('/competition-')?'competition':'training';\nwindow.checks=0;\nconst session=()=>({user:user(),access_token:\"test-session-\"+account,expires_at:Math.floor(Date.now()/1000)+(sessionStorage.expired?-30:3600)});\nwindow.outgoing=outgoing;window.scores=scores;window.earlyWrite=false;\nlet review=\"complete\";\nwindow.setReview=x=>review=x;globalThis.fake={\n  auth:{\n    getSession:async()=>({data:{session:session()}}),\n    getUser:async()=>navigator.onLine?{data:{user:user()}}:{data:{user:null},error:{message:\"offline\"}},\n    onAuthStateChange(fn){authListener=fn;fn(\"INITIAL_SESSION\",session());return {data:{subscription:{unsubscribe(){}}}}}\n  },\n  rpc:async()=>({}),from(table){\n    const chain={\n      select(){return chain},eq(){return chain},in(){return chain},gt(){return chain},not(){return chain},\n      delete(){return chain},order(){return chain},\n      returns(){\n        if(review===\"partial\" && table===\"training_score_sheet_scores\")return {data:null,error:{message:\"Interrupted\"}};\n        if(table===\"training_score_sheet_shooters\")return {data:[{id:\"s\",shooter_name:\"Example\"}]};\n        if(table===\"training_score_sheet_scores\")return {data:[{shooter_id:\"s\",post_number:1,score:4}]};\n        return {data:[]};\n      },\n      update(body){if(!window.approved)window.earlyWrite=true;updateCount++;outgoing.push(body);return chain},\n      async single(){ window.reads++; await new Promise(r=>setTimeout(r,150));\n        if(review===\"offline\")return {data:null,error:{message:\"Offline\"}};\n        return {data:{id:sheetId,updated_at:\"rev4\",title:\"Server fixture\",session_type:window.kind,\n          session_date:\"2026-09-01\",discipline:\"Leirduesti\",number_of_posts:1,targets_per_post:10}};\n      },\n      async maybeSingle(){\n        if(table===\"user_access_profiles\"){window.checks++;await new Promise(resolve=>setTimeout(resolve,200));window.approved=!sessionStorage.revoked;return {data:{user_id:account,access_status:sessionStorage.revoked?\"revoked\":\"approved\",full_name:\"Fixture Example\",system_role:\"user\"}}}\n        if(table===\"shooter_profiles\")return {data:{first_name:\"Fixture\",last_name:\"Example\",country:\"NO\",my_disciplines:[\"Leirduesti\"]}};\n        if(updateCount>=3)return {data:null}; // optimistic revision mismatch\n        \n        return {data:{id:sheetId,updated_at:'rev'+updateCount}};\n      },\n      upsert(rows){if(table===\"training_score_sheet_scores\")scores.push(rows[0].score);return {error:null}},\n    };\n    return chain;\n  }\n};\n\nconst Editor=require(\"./app/components/scoreSheets/ScoreSheetEditor.tsx\").default;\nconst root=createRoot(document.getElementById(\"root\"));\nconst Gate=require(\"./app/components/ProfileGate.tsx\").default;\nroot.render(React.createElement(Gate,null,React.createElement(Editor,{kind:window.kind})));",resolveDir:process.cwd()},bundle:true,write:false,platform:'browser',jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'},plugins:[{name:"fixture",setup(b){
   b.onResolve({filter:/.*/},a=>a.path in stubs?{path:a.path,namespace:"fixture"}:undefined);
   b.onLoad({filter:/.*/,namespace:"fixture"},a=>({contents:stubs[a.path]}));
 }}]});
 const http=require("node:http");
 const server=http.createServer((req,res)=>{
   const send=(type,data)=>{res.setHeader("Content-Type",type);res.end(data)};
   if(req.url==="/sw.js")return send("application/javascript",fs.readFileSync('public/sw.js'));
   if(req.url==="/_next/static/editor.js")return send("application/javascript",bundle.outputFiles[0].text);
   if(req.url==="/start")return send("text/html","start");
   if(req.url==="/offline.html")return send("text/html","fallback");
   return send("text/html",'<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script>window.process={env:{NODE_ENV:"production"}}</script><script src="/_next/static/editor.js"></script>');
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 const browser=await pw.chromium.launch({args:chrome.args,executablePath:await chrome.executablePath(),headless:true});
 try{
 const p=await browser.newPage({hasTouch:true,isMobile:true,viewport:{width:375,height:740}});
 p.setDefaultTimeout(6000);
 p.on("pageerror",e=>console.error(e.message));
 await p.goto(base+"/start");
 await p.evaluate(async()=>{await navigator.serviceWorker.register("/sw.js");await navigator.serviceWorker.ready});
 await p.waitForFunction(()=>!!navigator.serviceWorker.controller);
 const id="123e4567-e89b-42d3-a456-426614174000";
 for(const kind of ['training','competition']){
 const url=base+"/"+kind+"-score-sheets/"+id;
 await p.goto(url);
 try{
 await p.waitForFunction(()=>window.redirect||document.querySelector(".trainingScoreSheetCard"));
 assert.equal(await p.evaluate(()=>window.redirect),undefined);
 await p.waitForFunction(()=>Object.keys(localStorage).some(k=>k.includes("draft")));
 await p.context().setOffline(true);
 await p.reload();
 await p.waitForFunction(()=>window.redirect||document.querySelector(".trainingScoreSheetCard"));
 console.log("REAL SW RELOAD",kind,await p.evaluate(()=>[window.redirect||"editor",navigator.onLine,window.reads]));
 assert.equal(await p.evaluate(()=>window.redirect),undefined);
 assert.equal(await p.locator("input[data-score-index]").first().inputValue(),"4");
 assert.equal(await p.evaluate(()=>window.reads),0);
 await p.context().setOffline(false);
 await p.waitForFunction(()=>window.checks>0&&window.reads===1&&document.querySelector(".trainingScoreSheetCard"));
 await p.context().setOffline(true);
 await p.reload();
 await p.waitForFunction(()=>document.querySelector(".trainingScoreSheetCard"));
 await p.evaluate(()=>{
   const i=document.querySelector('input[data-score-index]');
   Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'7');
   i.dispatchEvent(new Event('input',{bubbles:true}));
 });
 await p.waitForFunction(()=>Object.keys(localStorage).some(k=>k.includes("draft")&&JSON.parse(localStorage.getItem(k)).shooters[0].scores[0]===7));
 await p.evaluate(()=>sessionStorage.revoked="1");
 await p.context().setOffline(false);
 await p.waitForFunction(()=>window.redirect==="/beta/access");
 assert.equal(await p.evaluate(()=>window.outgoing.length),0);
 assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.includes("draft")))).shooters[0].scores[0]),7);
 console.log("Offline edit stayed local after access revoked",kind);
 await p.evaluate(()=>{delete sessionStorage.revoked;localStorage.clear()});
 await p.reload();
 await p.waitForFunction(()=>Object.keys(localStorage).some(k=>k.includes("draft")));
 await p.context().setOffline(true);
 await p.reload();
 await p.waitForFunction(()=>document.querySelector(".trainingScoreSheetCard"));
 await p.evaluate(()=>{
   const i=document.querySelector('input[data-score-index]');
   Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'7');
   i.dispatchEvent(new Event('input',{bubbles:true}));
 });
 await p.waitForFunction(()=>Object.keys(localStorage).some(k=>k.includes("draft")&&JSON.parse(localStorage.getItem(k)).shooters[0].scores[0]===7));
 await p.context().setOffline(false);
 await p.waitForFunction(()=>window.scores.length>0 && document.body.innerText.includes("All changes synced"));
 assert.deepEqual(await p.evaluate(()=>[window.earlyWrite,window.outgoing.length,window.scores]),[false,1,[7]]);
 console.log("Only the new score synced once after approval",kind);
 await p.evaluate(()=>sessionStorage.expired="1");
 await p.context().setOffline(true);
 await p.reload();
 await p.waitForFunction(()=>window.redirect||document.querySelector("[role=alert]"));
 assert.equal(await p.locator(".trainingScoreSheetCard").count(),0);
 await p.evaluate(()=>{delete sessionStorage.expired;sessionStorage['qa-owner']="B"});
 await p.reload();
 await p.waitForFunction(()=>window.redirect||document.querySelector("[role=alert]"));
 assert.equal(await p.locator(".trainingScoreSheetCard").count(),0);
 await p.context().setOffline(false);
 await p.evaluate(()=>{delete sessionStorage['qa-owner'];sessionStorage.revoked="1"});
 await p.reload();
 await p.waitForFunction(()=>window.redirect==="/beta/access");
 assert.equal(await p.locator(".trainingScoreSheetCard").count(),0);
 await p.evaluate(()=>{delete sessionStorage.revoked;localStorage.clear()});
 console.log("Verified expiry, account change and revoked access",kind);
 }catch(e){console.error("view",await p.evaluate(()=>[document.body.innerText.slice(0,140),window.redirect,window.reads,window.checks]));throw e}
 }
 }finally{await browser.close();server.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});