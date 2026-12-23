import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
const actualSource=readFileSync(new URL('../owners/auth.js',import.meta.url),'utf8');
async function boot({status=401,code='authentication_required',proxy=false,failDaily=false,failContext=false,network=false,recoveryGuard=true,daily=true,storage=null,signInStatus=200,resumeStatus=200,onResume=null}={}){
 const nodes=new Map(),created=[];class Node extends EventTarget{constructor(){super();this.value='';this.hidden=false;this.textContent='';this.classList={add(){},remove(){},toggle(){}};}querySelector(key){return node(key);}querySelectorAll(){return [];}prepend(){}before(){}after(){}append(){}setAttribute(){}focus(){}scrollIntoView(){}}
 const node=id=>{if(!nodes.has(id))nodes.set(id,new Node());return nodes.get(id);};const win=new EventTarget();const announcements=[];win.addEventListener('lifestream-auth',()=>announcements.push(win.lifestreamAuth?.session??null));win.localStorage=storage;const doc={body:{hasAttribute:()=>daily},createElement:()=>{const value=new Node();created.push(value);return value;},getElementById:node,querySelector:node};const calls=[],session={principalId:'physical-owner',owner:true,sessionId:'actual-session',adminExpiresAt:'2020-01-01T00:00:00Z',csrfToken:'own-test-csrf'},envelope={contextRef:'actual-current-generation-2',context:{actorId:'physical-owner',effectiveUserId:proxy?'target':'physical-owner',generation:2}};
 class CustomEvent extends Event{constructor(type,options={}){super(type);this.detail=options.detail;}}
 const fetch=async(path,options={})=>{calls.push({path,options});if(path==='/api/runtime/v1/audience/desktop')return Response.json({privateAllowed:true,personalSessionBasis:'desktopDefault'});
 if(path==='/api/auth/v1/resume-browser'){assert.equal(options.headers['x-lifestream-user-context'],envelope.contextRef);assert.equal(options.headers['x-lifestream-csrf'],session.csrfToken);if(onResume)await onResume({announcements,session:win.lifestreamAuth.session,body:JSON.parse(options.body)});return resumeStatus===200?Response.json({returning:{status:'protected'}}):Response.json({code:resumeStatus===401?'authentication_required':'returning_context_unavailable'},{status:resumeStatus});}if(path==='/api/auth/v1/sign-in')return signInStatus===200?Response.json({session}):Response.json({code:'authentication_required'},{status:signInStatus});if(path==='/api/auth/v1/status')return Response.json({mode:'local-password',setupRequired:false});if(path==='/api/auth/v1/session'){if(network)throw Error('Synthetic network failure');return status===200?Response.json(session):Response.json({code},{status});}if(path==='/api/auth/v1/user-context')return failContext?Response.json({code:'authentication_required'},{status:401}):Response.json(envelope);if(path==='/api/auth/v1/daily-session'){assert.equal(options.headers['x-lifestream-user-context'],envelope.contextRef);return failDaily?Response.json({code:'daily_private_scope_required'},{status:403}):Response.json(session);}if(path==='/api/runtime/v1/recovery')return status===200?Response.json({quarantined:false}):Response.json({code:'authentication_required'},{status:401});if(path==='/synthetic-ordinary-401')return Response.json({code:'authentication_required'},{status:401});if(path==='/synthetic-admin-freshness')return Response.json({code:'administration_freshness_required'},{status:403});throw Error('Unexpected original IIFE request '+path);};
 // Only the unrelated dynamic dependency loader is inert. The whole actual
 // authentication IIFE, native request, ready, render and events run unchanged.
 const loader="void import('/daily/owners/my-channels.js')";assert.equal(actualSource.split(loader).length,2);let source=actualSource.replace(loader,'void Promise.resolve({installMyChannels:()=>({clear(){}})})');
 const guard="if(state.session===ordinaryBootstrapSession){recoveryNotice.hidden=false;recoveryNotice.textContent='Recovery status requires fresh administration. Your ordinary conversation remains available.';return;}";assert.equal(source.split(guard).length,2);if(!recoveryGuard)source=source.replace(guard,'');
 runInNewContext(source,{window:win,document:doc,localStorage:storage,crypto:globalThis.crypto,fetch,CustomEvent,TextEncoder,URL,Response,console});await win.lifestreamAuth.ready;for(let i=0;i<4;i++)await new Promise(resolve=>setImmediate(resolve));return {auth:win.lifestreamAuth,calls,nodes,created,envelope,async signIn(){node('auth-username').value='synthetic-user';node('auth-password').value='synthetic password only';await node('auth-form').onsubmit({preventDefault(){}});}};
}
test('actual Daily Auth IIFE recovers aged ordinary session with one current UC read and no automatic privileged recovery/logout',async()=>{
 const predecessor=await boot({recoveryGuard:false,daily:false});assert.equal(predecessor.auth.session,null);assert(predecessor.calls.some(c=>c.path==='/api/runtime/v1/recovery'));
 const f=await boot();assert.equal(f.auth.session.sessionId,'actual-session');assert.deepEqual(f.calls.map(c=>c.path),['/api/auth/v1/status','/api/auth/v1/session','/api/auth/v1/user-context','/api/auth/v1/daily-session','/api/auth/v1/resume-browser']);assert.equal(f.calls.slice(0,-1).some(c=>c.options.method!=='GET'||c.options.credentials!=='same-origin'),false);assert.equal(f.calls.at(-1).options.method,'POST');assert.deepEqual(JSON.parse(f.calls.at(-1).options.body),{bindingKey:null,pendingLock:true});assert.equal(f.created.find(n=>n.id==='restore-quarantine-notice')?.hidden,true);assert.equal(f.nodes.get('auth-form').hidden,true);await assert.rejects(f.auth.request('/synthetic-ordinary-401'),error=>error.status===401);assert.equal(f.auth.session,null,'Generic real401 still retires authentication');
});
test('Daily fresh authentication performs no privileged recovery probe or self-only fallback',async()=>{
 const f=await boot({status:200,proxy:true});assert.equal(f.auth.session.sessionId,'actual-session');assert.deepEqual(f.calls.map(c=>c.path),['/api/auth/v1/status','/api/auth/v1/session','/api/auth/v1/user-context','/api/auth/v1/resume-browser']);
});
test('Daily fallback never converts unrelated denial/network/current-scope failure into restored authentication',async()=>{
 for(const options of [{status:403,code:'assistant_scope_denied'},{network:true},{status:401,code:'different_authentication_denial'},{failDaily:true},{failContext:true}]){const f=await boot(options);assert.equal(f.auth.session,null);if(options.status===403||options.network||options.code==='different_authentication_denial')assert.equal(f.calls.some(c=>c.path==='/api/auth/v1/daily-session'||c.path==='/api/auth/v1/user-context'),false);}
});

test('Daily admin freshness rejection preserves ordinary auth, while actual session expiry retires it',async()=>{
 const f=await boot({status:200});const session=f.auth.session;await assert.rejects(f.auth.request('/synthetic-admin-freshness'),error=>error.status===403&&error.code==='administration_freshness_required');assert.equal(f.auth.session,session);f.auth.expired({code:'administration_freshness_required',status:403});assert.equal(f.auth.session,session);assert.equal(f.nodes.get('auth-form').hidden,true);f.auth.expired({code:'authentication_required',status:401});assert.equal(f.auth.session,null);assert.equal(f.nodes.get('auth-form').hidden,false);assert.match(f.nodes.get('auth-status').textContent,/sign-in expired or was revoked/);
});

test('saved-device bootstrap recovers exact administrator-freshness403 through original current self scope, and denies missing or revoked scope',async()=>{
 const f=await boot({status:403,code:'administration_freshness_required'});assert.equal(f.auth.session.sessionId,'actual-session');assert.deepEqual(f.calls.map(c=>c.path),['/api/auth/v1/status','/api/auth/v1/session','/api/auth/v1/user-context','/api/auth/v1/daily-session','/api/auth/v1/resume-browser']);assert.equal(f.nodes.get('auth-form').hidden,true);
 for(const options of [{failContext:true},{failDaily:true}]){const denied=await boot({status:403,code:'administration_freshness_required',...options});assert.equal(denied.auth.session,null);}
});

test('genuine Daily sign-in selects existing browser preferences without client consent values or setup writes',async()=>{
 const key='10203040-1111-4111-8111-111111111111',writes=[];
 const storage={getItem:name=>name==='lifestream.endpoint-key.v1'?key:null,setItem:(...args)=>writes.push(args)};
 const f=await boot({failDaily:true,storage});assert.equal(f.auth.session,null);await f.signIn();
 const request=f.calls.find(c=>c.path==='/api/auth/v1/sign-in');assert(request);assert.equal(request.options.method,'POST');
 assert.deepEqual(JSON.parse(request.options.body),{username:'synthetic-user',password:'synthetic password only',totp:'',returningBrowser:{bindingKey:key,pendingLock:false}});
 assert.equal(f.auth.session.sessionId,'actual-session');assert.equal(writes.length,0);
 assert.equal(f.calls.some(c=>/session-context|personal-session/.test(c.path)),false,'Sign-in cannot synthesize Save or Unlock');
 assert.equal(f.nodes.get('auth-password').value,'');
});

test('pending Locks from any older sign-in and unreadable deny storage remain negative at new authentication',async()=>{
 const key='10203040-1111-4111-8111-111111111111';
 for(const raw of ['[]','[{"authenticatedSessionId":"older-session"}]','{}','not json',' '.repeat(32769)]){
  const f=await boot({failDaily:true,storage:{getItem:name=>name==='lifestream.endpoint-key.v1'?key:raw}});await f.signIn();
  const body=JSON.parse(f.calls.find(c=>c.path==='/api/auth/v1/sign-in').options.body);
  assert.deepEqual(body.returningBrowser,{bindingKey:key,pendingLock:raw!=='[]'});
  assert.equal(f.calls.some(c=>c.path==='/api/runtime/v1/audience/desktop'),raw==='[]','unconfirmed locks preclude desktop admission');
 }
 const unavailable=await boot({failDaily:true,storage:{getItem:name=>{if(name==='lifestream.endpoint-key.v1')return key;throw Error('unavailable');}}});await unavailable.signIn();
 assert.deepEqual(JSON.parse(unavailable.calls.find(c=>c.path==='/api/auth/v1/sign-in').options.body).returningBrowser,{bindingKey:key,pendingLock:true});
});

test('a new Daily desktop binds only after sign-in and never overwrites malformed, denied or non-Daily storage',async()=>{
 for(const key of [null,'not a browser key']){
  const writes=[];
  const storage={getItem:name=>name==='lifestream.endpoint-key.v1'?key:null,setItem:(name,value)=>writes.push({name,value})};
  const f=await boot({failDaily:true,storage});
  assert.equal(writes.length,0);
  await f.signIn();
  assert.equal(JSON.parse(f.calls.find(c=>c.path==='/api/auth/v1/sign-in').options.body).returningBrowser.bindingKey,null);
  const requests=f.calls.filter(c=>c.path==='/api/runtime/v1/audience/desktop');
  assert.equal(writes.length,key===null?1:0);assert.equal(requests.length,writes.length);
  if(key===null){
   assert.equal(writes[0].name,'lifestream.endpoint-key.v1');
   assert.match(writes[0].value,/^[0-9a-f-]{36}$/);
   assert.deepEqual(JSON.parse(requests[0].options.body),{operation:'start',browser:{bindingKey:writes[0].value,pendingLock:false}});
  }
 }
 const writes=[],storage={getItem:()=>null,setItem:(...args)=>writes.push(args)};
 const nonDaily=await boot({daily:false,storage});await nonDaily.signIn();
 assert.equal(Object.hasOwn(JSON.parse(nonDaily.calls.find(c=>c.path==='/api/auth/v1/sign-in').options.body),'returningBrowser'),false);
 const denied=await boot({failDaily:true,signInStatus:401,storage});await denied.signIn();assert.equal(denied.auth.session,null);assert.equal(denied.nodes.get('auth-password').value,'');
 assert.equal(writes.length,0);
});

test('cached-cookie readiness checks saved choices before starting a personal desktop without Save or Unlock',async()=>{
 const key='10203040-1111-4111-8111-111111111111';let observed=false;
 const f=await boot({status:200,storage:{getItem:name=>name==='lifestream.endpoint-key.v1'?key:'[]'},onResume:async({announcements,session,body})=>{observed=true;assert.equal(announcements.length,0);assert.equal(session.sessionId,'actual-session');assert.deepEqual(body,{bindingKey:key,pendingLock:false});}});
 assert.equal(observed,true);assert.equal(f.auth.session.sessionId,'actual-session');const writes=f.calls.filter(c=>c.options.method==='POST');
 assert.deepEqual(writes.map(c=>c.path),['/api/auth/v1/resume-browser','/api/runtime/v1/audience/desktop']);
 assert.deepEqual(JSON.parse(writes[1].options.body),{operation:'start',browser:{bindingKey:key,pendingLock:false}});
 assert.equal(writes[1].options.headers['x-lifestream-csrf'],f.auth.session.csrfToken);
 assert.equal(f.calls.some(c=>/personal-session|session-context/.test(c.path)),false);
});
test('cached-cookie private-context refusal retains valid authentication, while real revoked-cookie401 retires it',async()=>{
 const protectedSession=await boot({status:200,resumeStatus:403});assert.equal(protectedSession.auth.session.sessionId,'actual-session');
 const revoked=await boot({status:200,resumeStatus:401});assert.equal(revoked.auth.session,null);
});
