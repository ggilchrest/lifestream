import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const owners=new URL(process.env.CT_DAILY_SOURCE_ROOT??'../owners/',import.meta.url);
const actualSource=readFileSync(new URL('auth.js',owners),'utf8');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const flush=async()=>{for(let i=0;i<8;i++)await new Promise(resolve=>setImmediate(resolve));};
const held=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};

async function boot({daily=true}={}){
 const nodes=new Map();class Node extends EventTarget{constructor(){super();this.value='';this.hidden=false;this.textContent='';this.classList={add(){},remove(){},toggle(){}};}querySelector(key){return node(key);}querySelectorAll(){return [];}prepend(){}before(){}after(){}append(){}setAttribute(){}focus(){}scrollIntoView(){}}
 const node=id=>{if(!nodes.has(id))nodes.set(id,new Node());return nodes.get(id);};
 const win=new EventTarget(),stored=new Map([['lifestream.endpoint-key.v1',id(8)]]),calls=[],hints=[],announcements=[];
 win.localStorage={getItem:key=>stored.get(key)??null,setItem:(key,value)=>stored.set(key,value)};
 const doc={body:{hasAttribute:()=>daily},createElement:()=>new Node(),getElementById:node,querySelector:node,hidden:false};
 class CustomEvent extends Event{constructor(type,options={}){super(type);this.detail=options.detail;}}
 const event=(type,detail)=>win.dispatchEvent(new CustomEvent(type,{detail}));
 win.addEventListener('lifestream-browser-resumed',event=>hints.push(event));win.addEventListener('lifestream-auth',event=>announcements.push(event));
 const session={principalId:id(1),sessionId:id(2),csrfToken:'synthetic-csrf'};
 let envelope={contextRef:id(4),context:{actorId:id(1),effectiveUserId:id(1),authenticatedSessionId:id(2),installationId:id(3),generation:1,authorityRevision:1}};
 let phase='ready',projectionReady=true,endpoint=id(7),sessionRevision=1,hook=null;
 const fetch=async(path,options={})=>{
  calls.push({path,options});
  if(path==='/api/auth/v1/status')return Response.json({mode:'local-password',setupRequired:false});
  if(path==='/api/auth/v1/session')return Response.json(session);
  if(path==='/api/auth/v1/user-context')return Response.json(envelope);
  if(path==='/api/runtime/v1/recovery')return Response.json({quarantined:false});
  if(path==='/api/auth/v1/resume-browser'){
   assert.equal(options.headers['x-lifestream-csrf'],session.csrfToken);assert.equal(options.headers['x-lifestream-user-context'],envelope.contextRef);
   return hook?await hook(options):Response.json({returning:{status:'restored'}});
  }
  throw Error('Unexpected synthetic request '+path);
 };
 const loader="void import('/daily/owners/my-channels.js')";assert.equal(actualSource.split(loader).length,2);
 const source=actualSource.replace(loader,'void Promise.resolve({installMyChannels:()=>({clear(){}})})');
 runInNewContext(source,{window:win,document:doc,fetch,CustomEvent,TextEncoder,URL,Response,AbortController,setTimeout,clearTimeout,console});
 await win.lifestreamAuth.ready;await flush();
 const uc={read:()=>phase==='ready'?envelope:null,readScopeState:()=>({phase,busy:false})};
 const projection={read:()=>projectionReady&&phase==='ready'?{authenticatedSessionId:win.lifestreamAuth.session?.sessionId,sessionRevision,scope:{actorId:envelope.context.actorId,effectiveUserId:envelope.context.effectiveUserId,endpointRef:endpoint},contextKey:JSON.stringify(envelope)}:null};
 win.lifestreamUserContext=uc;win.lifestreamShellScope=projection;
 event('lifestream-user-context',{phase:'ready',context:envelope});await flush();
 const start=calls.length;
 return {win,doc,stored,hints,announcements,session,auth:win.lifestreamAuth,calls,uc,projection,
  posts:()=>calls.slice(start).filter(call=>call.path==='/api/auth/v1/resume-browser'),
  event,hook:value=>{hook=value;},
  suspend(){phase='protected';projectionReady=false;event('lifestream-user-context',{phase,context:null});},
  async recover({projection=true}={}){phase='ready';envelope=structuredClone(envelope);projectionReady=projection;event('lifestream-user-context',{phase,context:envelope});await flush();},
  async project(){projectionReady=true;event('lifestream-shell-scope');await flush();},
  change(kind){if(kind==='session')win.lifestreamAuth.session={...win.lifestreamAuth.session};else if(kind==='account')envelope.context.actorId=id(50);else if(kind==='effectiveUser')envelope.context.effectiveUserId=id(51);else if(kind==='endpoint')endpoint=id(52);else if(kind==='generation')envelope.context.generation++;else if(kind==='authority')envelope.context.authorityRevision++;else if(kind==='sessionRevision')sessionRevision++;else if(kind==='contextRef')envelope.contextRef=id(53);else if(kind==='controller')win.lifestreamUserContext={...uc};else if(kind==='projection')win.lifestreamShellScope={...projection};},
  close(){event('pagehide');}};
}

test('same retained UC owner waits for shell projection, resumes once, and publishes only a content-free audience refresh hint',async t=>{
 const f=await boot();t.after(f.close);const original=f.auth.session,announced=f.announcements.length;
 f.suspend();await f.recover({projection:false});assert.equal(f.posts().length,0);
 await f.project();assert.equal(f.posts().length,1);assert.equal(f.hints.length,1);assert.equal(f.hints[0].detail,undefined);
 assert.equal(f.auth.session,original);assert.equal(f.announcements.length,announced,'No lifestream-auth event or draftContinuity reset');
 assert.deepEqual(JSON.parse(f.posts()[0].options.body),{bindingKey:id(8),pendingLock:false});
 assert.equal(f.calls.some(call=>/sign-in|personal-session|session-context/.test(call.path)),false);
});
test('focus and ordinary visibility alone never POST resume',async t=>{
 const f=await boot();t.after(f.close);for(let i=0;i<4;i++){f.event('focus');f.event('visibilitychange');f.event('lifestream-shell-scope');}await flush();assert.equal(f.posts().length,0);
});
test('duplicate current-owner readmission signals coalesce while the original request is pending',async t=>{
 const f=await boot();t.after(f.close);const gate=held();f.hook(()=>gate.promise);f.suspend();await f.recover();
 for(let i=0;i<8;i++)f.event('lifestream-shell-scope');await flush();assert.equal(f.posts().length,1);
 gate.resolve(Response.json({returning:{status:'restored'}}));await flush();assert.equal(f.hints.length,1);assert.equal(f.posts().length,1);
});
test('pending or unreadable global deny state carries only a negative signal and never publishes restoration',async t=>{
 for(const raw of ['[{"operationId":"older synthetic Lock"}]','not json']){
  const f=await boot();t.after(f.close);f.stored.set('lifestream.personal-session.pending-locks.v1',raw);f.hook(()=>Response.json({returning:{status:'protected'}}));f.suspend();await f.recover();
  assert.equal(f.posts().length,1);assert.equal(JSON.parse(f.posts()[0].options.body).pendingLock,true);assert.equal(f.hints.length,0);
 }
});
test('manual Lock during recovery suppresses a stale success even after pending-deny storage clears',async t=>{
 const f=await boot();t.after(f.close);const gate=held();f.hook(()=>gate.promise);f.suspend();await f.recover();assert.equal(f.posts().length,1);
 f.stored.set('lifestream.personal-session.pending-locks.v1','[{}]');f.event('lifestream-audience',{cause:'manualLock'});f.stored.delete('lifestream.personal-session.pending-locks.v1');
 gate.resolve(Response.json({returning:{status:'restored'}}));await flush();assert.equal(f.hints.length,0);assert.equal(f.posts().length,1);
});
test('account, endpoint, scope, context or controller changes cannot borrow prior same-owner readmission',async t=>{
 for(const kind of ['session','account','effectiveUser','endpoint','generation','authority','sessionRevision','contextRef','controller','projection']){
  const f=await boot();t.after(f.close);f.suspend();f.change(kind);await f.recover();assert.equal(f.posts().length,0,kind);assert.equal(f.hints.length,0,kind);
 }
});
test('a response from a no-longer-current owner cannot publish a restoration hint',async t=>{
 for(const kind of ['session','endpoint','generation','sessionRevision','contextRef','controller','projection']){
  const f=await boot();t.after(f.close);const gate=held();f.hook(()=>gate.promise);f.suspend();await f.recover();assert.equal(f.posts().length,1);f.change(kind);
  gate.resolve(Response.json({returning:{status:'restored'}}));await flush();assert.equal(f.hints.length,0,kind);assert.equal(f.posts().length,1,kind);
 }
});
test('missing preference, denied saved policy and revoked authentication never become restored UI authority',async t=>{
 const missing=await boot();t.after(missing.close);missing.stored.delete('lifestream.endpoint-key.v1');missing.suspend();await missing.recover();assert.equal(missing.posts().length,0);assert.equal(missing.hints.length,0);
 for(const status of [200,403,401]){
  const f=await boot();t.after(f.close);f.hook(()=>status===200?Response.json({returning:{status:'protected'}}):Response.json({code:status===401?'authentication_required':'returning_context_unavailable'},{status}));f.suspend();await f.recover();assert.equal(f.hints.length,0);
  assert.equal(f.auth.session===null,status===401,'Original real-401 retirement is preserved');
 }
});
test('retired documents never resume after later UC or shell notifications',async()=>{
 const f=await boot();f.close();f.suspend();await f.recover();await f.project();assert.equal(f.posts().length,0);assert.equal(f.hints.length,0);
});

test('shared Console auth does not participate in Daily retained resume',async t=>{
 const f=await boot({daily:false});t.after(f.close);f.suspend();await f.recover();await f.project();assert.equal(f.posts().length,0);assert.equal(f.hints.length,0);
});
test('replaced original owner objects cannot become a new baseline on a second recovery cycle',async t=>{
 for(const kind of ['controller','projection','endpoint','generation']){
  const f=await boot();t.after(f.close);f.suspend();f.change(kind);await f.recover();f.suspend();await f.recover();await f.project();assert.equal(f.posts().length,0,kind);
 }
});
test('replaced original reader methods are rejected before any alternate reader is invoked',async t=>{
 for(const [kind,key] of [['uc','read'],['uc','readScopeState'],['projection','read']]){
  const f=await boot();t.after(f.close);f.suspend();let invoked=0;const original=f[kind][key];f[kind][key]=function(...args){invoked++;return original.apply(this,args);};
  await f.recover();f.suspend();await f.recover();await f.project();assert.equal(invoked,0,kind+'.'+key);assert.equal(f.posts().length,0);
 }
});

test('replacing and restoring original sources while UC remains ready never arms recovery',async t=>{
 for(const kind of ['missingContext','missingProjection','replacedContext','replacedProjection','contextRead','contextScope','projectionRead']){
  const f=await boot();t.after(f.close);const uc=f.win.lifestreamUserContext,projection=f.win.lifestreamShellScope,read=uc.read,scope=uc.readScopeState,project=projection.read;
  if(kind==='missingContext')f.win.lifestreamUserContext=null;
  if(kind==='missingProjection')f.win.lifestreamShellScope=null;
  if(kind==='replacedContext')f.win.lifestreamUserContext={...uc};
  if(kind==='replacedProjection')f.win.lifestreamShellScope={...projection};
  if(kind==='contextRead')uc.read=()=>{throw Error('Alternate context reader must not run');};
  if(kind==='contextScope')uc.readScopeState=()=>{throw Error('Alternate scope reader must not run');};
  if(kind==='projectionRead')projection.read=()=>{throw Error('Alternate projection reader must not run');};
  f.event('lifestream-shell-scope');await flush();
  f.win.lifestreamUserContext=uc;f.win.lifestreamShellScope=projection;uc.read=read;uc.readScopeState=scope;projection.read=project;
  assert.equal(scope().phase,'ready');f.event('lifestream-shell-scope');await flush();
  assert.equal(f.posts().length,0,kind);assert.equal(f.hints.length,0,kind);
 }
});
