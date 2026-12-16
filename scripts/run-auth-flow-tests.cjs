const assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
function harness(file,auth,{effects=false}={}) {
  const states=[],pendingEffects=[];let cursor=0,rendered,Component;const routes=[];
  const react={useState(initial){const i=cursor++;if(!(i in states))states[i]=initial;return[states[i],v=>states[i]=typeof v==='function'?v(states[i]):v]},useEffect(fn){if(effects)pendingEffects.push(fn)}};
  const jsx=(type,props)=>({type,props:props||{}});
  const deps={'react':react,'react/jsx-runtime':{jsx,jsxs:jsx,Fragment:'fragment'},'next/navigation':{useRouter:()=>({replace:path=>routes.push(path)})},'next/link':{default:'a'},'@/lib/supabase/client':{supabase:{auth}},'@/app/components/auth/useEntrySession':{useEntrySession:()=>'unauthenticated'},'@/app/components/auth/EntryStartup':{EntryStartup:()=>null}};
  const m={exports:{}};new Function('require','module','exports',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText)(id=>{assert(id in deps,`Unexpected ${id}`);return deps[id]},m,m.exports);
  Component=m.exports.default||m.exports.useEntrySession;
  function render(){cursor=0;rendered=Component();return rendered}
  function nodes(node){if(node==null||typeof node==='boolean')return[];if(Array.isArray(node))return node.flatMap(n=>nodes(n));if(typeof node!=='object')return[node];return[node,...nodes(node.props?.children)]}
  const find=predicate=>{const match=nodes(rendered).find(n=>n&&typeof n==='object'&&predicate(n));assert(match,'Expected UI element');return match};
  render();
  return{states,routes,render,effect:()=>pendingEffects[0](),flush:()=>new Promise(resolve=>setImmediate(resolve)),
    fill(id,value){find(n=>n.type==='input'&&n.props.id===id).props.onChange({target:{value}});render()},
    click(text){find(n=>n.type==='button'&&n.props.children===text).props.onClick();render()},
    async submit(){const promise=find(n=>n.type==='form').props.onSubmit({preventDefault(){}});render();await promise;render()},
    text:()=>nodes(rendered).filter(n=>typeof n==='string'||typeof n==='number').join(' '),
    submitDisabled:()=>find(n=>n.type==='button'&&n.props.type==='submit').props.disabled
  };
}
global.window={location:{origin:'https://example.test',search:'',hash:''}};
const success=session=>({data:{session},error:null});
const session={user:{id:'fixture-user'}};
const fail=()=>Promise.reject(new Error('network failed'));
function filled(auth,signup=false){const h=harness('app/login/page.tsx',auth);if(signup){h.click('Create account instead');h.fill('fullName','Fixture Example')}h.fill('email','fixture@example.test');h.fill('password','fixture-password');return h}
(async()=>{
  let h=filled({signUp:async()=>success(session)},true);await h.submit();assert.deepEqual(h.routes,['/dashboard']);assert(!h.text().includes('confirm your account'));assert.equal(h.submitDisabled(),false);
  h=filled({signUp:async()=>success(null)},true);await h.submit();assert.deepEqual(h.routes,[]);assert.match(h.text(),/Check your email to confirm/);assert.equal(h.submitDisabled(),false);
  h=filled({signInWithPassword:async()=>success(session)});await h.submit();assert.deepEqual(h.routes,['/dashboard']);
  h=filled({signInWithPassword:async()=>success(null)});await h.submit();assert.deepEqual(h.routes,[]);assert.match(h.text(),/Login could not be completed/);
  h=filled({signInWithPassword:fail});await h.submit();assert.match(h.text(),/Check your connection/);assert.equal(h.submitDisabled(),false);assert.deepEqual(h.routes,[]);
  h=filled({signUp:fail},true);await h.submit();assert.match(h.text(),/Check your connection/);assert.equal(h.submitDisabled(),false);
  h=filled({signInWithPassword:async()=>({error:{message:'invalid credentials'}})});await h.submit();assert.match(h.text(),/Login could not be completed/);assert.equal(h.submitDisabled(),false);
  h=filled({resetPasswordForEmail:fail});h.click('Forgot password?');await h.submit();assert.match(h.text(),/Password reset could not be started/);assert.equal(h.submitDisabled(),false);
  h=filled({resetPasswordForEmail:async()=>({error:null})});h.click('Forgot password?');await h.submit();assert.match(h.text(),/If an account exists/);
  for(const url of ['?error=access_denied','?error_code=otp_expired']) {
    window.location.search=url;h=harness('app/reset-password/page.tsx',{getSession:async()=>success(session)},{effects:true});h.effect();await h.flush();h.render();assert.match(h.text(),/invalid or has expired/);assert.equal(h.submitDisabled(),true,'invalid URL cannot fall back to a stored login');
  }
  window.location.search='';window.location.hash='#error_code=otp_expired';h=harness('app/reset-password/page.tsx',{}, {effects:true});h.effect();await h.flush();h.render();assert.equal(h.submitDisabled(),true);
  window.location.hash='';window.location.search='?code=invalid';let lookedUp=false;
  h=harness('app/reset-password/page.tsx',{exchangeCodeForSession:async()=>({error:new Error('expired')}),getSession:async()=>{lookedUp=true;return success(session)}},{effects:true});h.effect();await h.flush();h.render();assert.equal(lookedUp,false);assert.equal(h.submitDisabled(),true);
  window.location.search='';
  for(const getSession of [fail,async()=>success(null)]){h=harness('app/reset-password/page.tsx',{getSession},{effects:true});h.effect();await h.flush();h.render();assert.equal(h.submitDisabled(),true);assert(!h.text().includes('Checking reset link'));}
  h=harness('app/reset-password/page.tsx',{getSession:async()=>success(session),updateUser:fail},{effects:true});h.effect();await h.flush();h.render();h.fill('newPassword','fixture-password');h.fill('confirmPassword','fixture-password');await h.submit();assert.equal(h.submitDisabled(),false);assert.match(h.text(),/could not be updated/);
  h=harness('app/reset-password/page.tsx',{getSession:async()=>success(session),updateUser:async()=>({error:null})},{effects:true});h.effect();await h.flush();h.render();h.fill('newPassword','fixture-password');h.fill('confirmPassword','fixture-password');await h.submit();assert.match(h.text(),/Password updated/);
  // The real entry hook must recover from rejection and retain newer auth events.
  h=harness('app/components/auth/useEntrySession.ts',{getSession:fail,onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})},{effects:true});h.effect();await h.flush();assert.equal(h.states[0],'unauthenticated');
  let resolveLookup,eventHandler,unsubscribed=false;
  h=harness('app/components/auth/useEntrySession.ts',{getSession:()=>new Promise(r=>resolveLookup=r),onAuthStateChange:fn=>{eventHandler=fn;return{data:{subscription:{unsubscribe(){unsubscribed=true}}}}}},{effects:true});const cleanup=h.effect();eventHandler('SIGNED_IN',session);resolveLookup(success(null));await h.flush();assert.equal(h.states[0],'authenticated','stale initial lookup cannot override a newer sign-in');cleanup();assert(unsubscribed);
  console.log('Actual auth form handlers and entry hook passed: both signup modes, rejection/retry, recovery errors, successful update, stale events and cleanup');
})().catch(e=>{console.error(e);process.exitCode=1});
