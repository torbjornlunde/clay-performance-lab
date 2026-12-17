const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), ts = require('typescript');
const states=[], effects=[], timers=new Set(), calls=[];
let index=0, mode='success';
const react = {
  useState(initial) {
    const slot=index++;
    if (!(slot in states)) states[slot]=typeof initial==='function'?initial():initial;
    return [states[slot],v=>{states[slot]=typeof v==='function'?v(states[slot]):v}];
  },
  useMemo(fn){return fn()},
  useRef(initial){return react.useState({current:initial})[0]},
  useEffect(fn){effects.push(fn)}
};
global.window={location:{search:''},setTimeout(fn){timers.add(fn);return fn},clearTimeout(fn){timers.delete(fn)}};
global.fetch=async(url,init)=>{
  if(url==='/api/leirdue/parse-link')return Response.json({error:'Invalid link fixture'},{status:400});
  if(url==='/api/leirdue/debug-parse')return Response.json({},{status:400});
  assert.equal(url,'/api/leirdue/search');
  const body=JSON.parse(init.body);calls.push(body);
  if(mode==='fail')return Response.json({error:'fixture retry'},{status:503});
  if(mode==='expired')return Response.json({error:'expired'},{status:401});
  return Response.json({candidates:[],continuationToken:'next-'+body.year,
    debug:{continuationAvailable:true,pendingListeIdQueueRemaining:1,cacheDiagnostics:{
      userSearchLiveCrawlStarted:body.explicitContinue,requestMode:body.requestMode
    }}});
};
const overrides={
  react,'next/link':()=>null,'@/lib/analytics':{recordAnalyticsEvent(){}},
  '@/lib/supabase/client':{supabase:{auth:{getSession:async()=>({data:{session:{access_token:'fixture'}}}),getUser:async()=>({data:{user:null}})}}},
  '@/lib/profile':{prioritizedDisciplineOptions:()=>[]},
  '@/app/components/OnboardingHelp':{},
};
function load(file){
  const m={exports:{}};
  const req=id=>overrides[id]|| (id.startsWith('@/')?load(id.slice(2)+'.ts'):id.startsWith('.')?load(path.resolve(path.dirname(file),id)+'.ts'):require(id));
  new Function('require','module','exports',ts.transpileModule(fs.readFileSync(file,'utf8'),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,esModuleInterop:true}
  }).outputText)(req,m,m.exports);
  return m.exports;
}
const Page=load('app/import/leirdue/page.tsx').default;
function render(){
  index=0;effects.length=0;
  const nodes=[];
  function visit(node){
    if(Array.isArray(node))return node.forEach(visit);
    if(!node?.props)return;
    nodes.push(node);
    visit(node.props.children);
  }
  visit(Page());
  for(const effect of effects)effect();
  return {
    change(label,value){nodes.find(n=>n.props['aria-label']===label||n.props.id===label).props.onChange({target:{value}})},
    submit:()=>nodes.find(n=>n.type==='form').props.onSubmit({preventDefault(){}}),
    alert:nodes.find(n=>n.props.role==='alert')?.props.children,
    findLink:nodes.find(n=>n.props.children==='Find result')?.props.onClick,
    retryLink:nodes.find(n=>n.props.children==='Try another result parser')?.props.onClick,
    more:nodes.find(n=>n.type==='button'&&n.props.children==='Continue search')?.props.onClick,
    year:nodes.find(n=>n.props['aria-label']==='Year').props,
  };
}
(async()=>{
  render().change('Shooter name','Fixture Example');
  await Promise.resolve(); // profile lookup settled
  render().change('Year','2025');
  render().change('leirdue-link','https://www.leirdue.net/?stevne=42');
  const start=render();
  await Promise.all([start.submit(),start.submit()]);
  assert.equal(calls.length,1);
  assert.equal(calls[0].sourceUrl,null,'year search never submits the unrelated link');
  assert.equal(calls[0].explicitContinue,false);
  let next=render();
  assert(next.more);
  assert.equal(timers.size,0,'cached previews never queue an unrequested live request');
  next.change('Year','2024');
  assert(!render().more);
  render().findLink();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(render().alert,'Invalid link fixture');
  await render().retryLink();
  assert.match(render().alert,/Could not import/);
  assert(!render().more);
  render().change('leirdue-link','');
  assert(!render().alert);
  render().change('Year','2025');
  assert(render().more,'failed link preserves the prior search');
  render().change('Shooter name','Other Example');
  assert(!render().more);
  render().change('Shooter name','Fixture Example');
  mode='fail';
  const pending=render().more();
  assert.equal(render().year.disabled,true);
  await pending;
  assert.equal(calls.length,2);
  assert.equal(calls[1].continuationToken,'next-2025');
  assert.equal(calls[1].explicitContinue,true);
  assert(render().more,'failed batch can be explicitly retried');
  assert.equal(timers.size,0,'no automatic retries on failure');
  mode='expired';
  await render().more();
  assert(!render().more,'expiry clears the previous token');
  mode='success';
  render().change('Year','2024');
  await render().submit();
  assert.equal(calls.at(-1).year,2024);
  assert.equal(calls.at(-1).continuationToken,null);
  await render().more();
  assert.equal(calls.at(-1).continuationToken,'next-2024');
  render();assert.equal(timers.size,0);
  console.log('Leirdue page passed: single batch, no timers, explicit retry, expiry, link and scope isolation.');
})().catch(e=>{console.error(e);process.exitCode=1});
