const http=require('node:http'),assert=require('node:assert/strict'),pw=require('playwright-core'),next=require("next");
let base="http://127.0.0.1:4118", id="123e4567-e89b-42d3-a456-426614174000",owner="123e4567-e89b-42d3-a456-426614174001";
const user={id:owner,email:"fixture@example.invalid",aud:"authenticated",role:"authenticated",app_metadata:{},user_metadata:{}};
const session={user,access_token:"local-fixture",token_type:"bearer",expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,refresh_token:"fixture"};
let kind="training", writes=0, cut=false, blocked=0, legacy=true, revoked=false;
const before=require('node:fs').readFileSync('scripts/qa-old-worker.txt');
const api=http.createServer((req,res)=>{
 if(cut){req.socket.destroy();return}
 const u=new URL(req.url,base),table=u.pathname.split('/').pop();
 res.setHeader("Access-Control-Allow-Origin",base);
 res.setHeader("Access-Control-Allow-Headers",req.headers["access-control-request-headers"]||"*");
 res.setHeader("Access-Control-Allow-Methods","GET,POST,OPTIONS,PATCH,DELETE,HEAD");
 if(req.method==="OPTIONS"){res.writeHead(204);res.end();return}
 const obj=/vnd.pgrst.object/.test(req.headers.accept||"");
 const single=data=>obj?data:[data];
 const sheet={id,title:"Fixture sheet",discipline:"Leirduesti",owner_user_id:owner,session_date:"2026-12-18",session_type:kind,number_of_posts:1,targets_per_post:10,total_targets:10,competition_status:kind==="competition"?"live":null,updated_at:"2026-12-18T07:00:00Z",training_score_sheet_shooters:[{count:1}],training_score_sheet_target_results:[{count:0}]};
 let data=[];
 if(table==="user")data=user;
 if(table==="user_access_profiles")data=single({user_id:owner,access_status:revoked?"revoked":"approved",system_role:"user",full_name:"Fixture Example"});
 if(table==="shooter_profiles")data=single({user_id:owner,first_name:"Fixture",last_name:"Example",country:"NO",my_disciplines:["Leirduesti"]});
 if(table==="training_score_sheets")data=single(sheet);
 if(table==="training_score_sheet_shooters")data=[{id:"s",score_sheet_id:id,shooter_name:"Example",display_order:1,total_score:4}];
 if(table==="training_score_sheet_scores")data=[{score_sheet_id:id,shooter_id:"s",post_number:1,score:4}];
 if(table.startsWith("training_score_sheet")&&req.method!=="GET")writes++;
 res.setHeader("Content-Type","application/json");res.end(JSON.stringify(data));
});
async function main(){
 await new Promise(ok=>api.listen(4119,'127.0.0.1',ok));
 const app=next({dev:false,hostname:'127.0.0.1',port:4118});await app.prepare();
 const handle=app.getRequestHandler();
 const server=http.createServer((q,r)=>{
   if(cut){blocked++;q.socket.destroy();return}
   if(legacy&&q.url==="/sw.js"){r.setHeader("Content-Type","application/javascript");r.end(before);return}
   handle(q,r)
 });
 await new Promise(ok=>server.listen(4118,"127.0.0.1",ok));
 const chrome=(await import(require('node:url').pathToFileURL(require.resolve('@sparticuz/chromium')).href)).default;
 const browser=await pw.chromium.launch({args:chrome.args,executablePath:await chrome.executablePath(),headless:true});
 for(legacy of [false]){
 base=legacy?"http://127.0.0.1:4118":"http://127.0.0.1:4120";
 const alt=legacy?null:http.createServer((q,r)=>{if(cut){blocked++;q.socket.destroy();return}handle(q,r)});
 if(alt)await new Promise(ok=>alt.listen(4120,"127.0.0.1",ok));
 const p=global.page||(global.page=await browser.newPage({viewport:{width:375,height:800},isMobile:true,hasTouch:true}));
 p.setDefaultTimeout(12000);
 p.on("pageerror",e=>console.log("browser error",e.message.slice(0,120)));
 p.on("requestfailed",r=>{if(r.resourceType()==="script"||r.resourceType()==="stylesheet")console.log("missing asset",new URL(r.url()).pathname)});
 await p.addInitScript(({session})=>{localStorage.setItem('sb-127-auth-token',JSON.stringify(session))},{session});
 try{
 for(const width of [320,375,390,430,1280])for(kind of ["training","competition"]){
 revoked=false;
 await p.setViewportSize({width,height:800});
 await p.emulateMedia({colorScheme:width===320||width===390?"dark":"light"});
 id=require("node:crypto").randomUUID();
 console.log("RUN",width,kind);
 const path='/'+kind+'-score-sheets',target=path+"/"+id;
 await p.goto(base+path);
 await p.waitForFunction(()=>navigator.serviceWorker.controller!==null);
 const button=kind==="training"?p.getByRole("button",{name:"Open / edit",exact:true}).first():p.locator('a[href="'+target+'"]');
 await button.waitFor();
 await p.evaluate(()=>window.viaList=true);
 await button.tap();
 await p.waitForURL(base+target);
 await p.waitForFunction(()=>document.querySelector('input[data-score-index]')?.value==="4");
 const key=await p.evaluate(({kind,id})=>Object.keys(localStorage).find(k=>k.includes("draft")&&k.includes(id)&&k.includes(kind)),{kind,id});
 assert(key,"missing local score");
 await p.waitForTimeout(1500);
 const details=await p.evaluate(async target=>({soft:!!window.viaList,cache:!!(await caches.match(target)),marker:!!sessionStorage.getItem("cpl:offline-sheet:v1"),width:document.documentElement.scrollWidth-innerWidth}),target);
 console.log("BEFORE RELOAD",kind,JSON.stringify(details));
 assert(details.marker);
 cut=true;blocked=0;
 await p.context().setOffline(true);
 await p.reload({waitUntil:"domcontentloaded"});
 await p.waitForFunction(()=>document.querySelector("input[data-score-index]")?.value==="4"||document.body.innerText.includes("offline"),null,{timeout:8500}).catch(()=>{});
 console.log("AFTER RELOAD",kind,await p.evaluate(()=>[navigator.onLine,document.querySelector("input[data-score-index]")?.value,document.body.innerText.slice(0,94)]));
 const score=await p.evaluate(()=>document.querySelector("input[data-score-index]")?.value);
 console.log("RESULT",legacy?"old":"new",kind,score||"no score","blocked requests",blocked);
 assert.equal(score,"4");
 const input=p.locator("input[data-score-index]").first();
 if(!await input.isVisible()){
 const correction=p.locator("summary").filter({hasText:"Open for corrections"}).first();
 if(!await correction.isVisible())await p.getByRole("button",{name:"Exit Field Mode",exact:true}).first().tap();
 await correction.tap();
 }
 await input.fill("7");await input.blur();
 await p.waitForFunction(k=>JSON.parse(localStorage.getItem(k))?.shooters[0].scores[0]===7,key);
 await p.reload({waitUntil:"domcontentloaded"});
 await p.waitForFunction(()=>document.querySelector("input[data-score-index]")?.value==="7");
 if(!await input.isVisible())await p.locator("summary").filter({hasText:"Open for corrections"}).first().tap();
 assert(await input.isVisible());assert.equal(await input.inputValue(),"7");
 assert(!(await p.evaluate(()=>document.body.innerText.includes("All changes synced"))));
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
 console.log("SECOND RELOAD",width,kind,"local 7");
 revoked=true;
 cut=false;
 await p.context().setOffline(false);
 if(legacy){assert.equal(score,undefined);continue}
 assert.equal(score,"4");
 assert(details.cache);
 assert(details.soft);
 assert.equal(details.width,0);
 await p.waitForURL(base+"/beta/access");
 await p.waitForTimeout(450);
 assert.equal(await p.evaluate(k=>JSON.parse(localStorage.getItem(k))?.shooters[0].scores[0],key),7);
 console.log("DENIED",width,kind,"preserved 7, writes",writes);
 assert.equal(writes,0);
 console.log("PASS",kind);
 }
 }catch(e){console.log("FAILED",new URL(p.url()).pathname,await p.evaluate(()=>document.body.innerText.slice(0,950)).catch(()=>"unavailable"));throw e}
 finally{if(alt)alt.close()}
 }
 await browser.close();server.close();api.close();await app.close()
}
main().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1)})