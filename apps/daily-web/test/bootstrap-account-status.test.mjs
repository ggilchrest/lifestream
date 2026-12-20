import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createContext,Script,SourceTextModule} from 'node:vm';
import {installDailyAccountSessionProjection} from '../owners/account-session-projection.js';
const source=readFileSync(new URL('../owners/auth.js',import.meta.url),'utf8');
const dependency=readFileSync(new URL('../owners/my-channels.js',import.meta.url),'utf8');
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function gate(){let release;const promise=new Promise(resolve=>release=resolve);return {promise,release};}
function fixture(options={}){
 const nodes=new Map();let created=0;
 class Node extends EventTarget{constructor(){super();this.value='';this.hidden=false;this.textContent='';this.dataset={};this.classList={add(){},remove(){},toggle(){}};}querySelector(id){return node(id);}querySelectorAll(){return [];}prepend(){}before(){}after(){}append(){}replaceChildren(){}setAttribute(){}remove(){}focus(){}scrollIntoView(){}}
 const node=selector=>{const id=/^#[A-Za-z0-9_-]+$/.test(selector)?selector.slice(1):selector;if(!nodes.has(id))nodes.set(id,new Node());return nodes.get(id);};
 const win=new EventTarget(),doc=Object.assign(new EventTarget(),{hidden:false,body:{hasAttribute:()=>true},createElement:()=>node('created'+created++),getElementById:node,querySelector:node});
 class CustomEvent extends Event{constructor(type,options={}){super(type);this.detail=options.detail;}}
 const f={nodes,win,doc,options,calls:[],statusGate:gate(),sessionGate:gate(),ordinaryGate:gate(),state:{phase:'unavailable',busy:false},envelope:null,listeners:new Set(),dependencies:[]};
 const session={principalId:'public-synthetic-owner',sessionId:'public-synthetic-session',owner:true,adminExpiresAt:'2020-01-01T00:00:00Z',csrfToken:'FIXTURE-ONLY'};
 const fetch=async(path,init={})=>{
  f.calls.push({path,method:init.method??'GET'});
  if(path==='/api/auth/v1/status'){if(options.holdStatus)await f.statusGate.promise;return Response.json({mode:'local-password',setupRequired:false});}
  if(path==='/api/auth/v1/session'){if(options.holdSession)await f.sessionGate.promise;if(options.network)throw Error('Synthetic transport failure');if(options.malformed)return new Response('{not JSON');return options.sessionStatus?Response.json({code:options.sessionCode??'authentication_required'},{status:options.sessionStatus}):Response.json(session);}
  if(path==='/api/auth/v1/user-context')return options.denied?Response.json({code:'authentication_required'},{status:401}):Response.json({contextRef:'public-current-context'});
  if(path==='/api/auth/v1/daily-session')return Response.json(session);
  if(path==='/api/auth/v1/resume-browser')return Response.json({returning:{status:'protected'}});
  if(path==='/api/auth/v1/sign-in')return Response.json({session:{...session,sessionId:'public-new-signin'}});
  if(path==='/ordinary-test'){await f.ordinaryGate.promise;return Response.json({code:'authentication_required'},{status:401});}
  throw Error('Unexpected native Auth request '+path);
 };
 const context=createContext({window:win,document:doc,fetch,CustomEvent,Response,URL,TextEncoder,setTimeout,clearTimeout,console});
 // The original complete Auth IIFE and complete dependency are evaluated byte
 // unchanged. Minimal DOM and HTTP ports make this a component unit, not a browser proof.
 new Script(source,{importModuleDynamically:async specifier=>{assert.equal(specifier,'/daily/owners/my-channels.js');const module=new SourceTextModule(dependency,{context});const ready=(async()=>{await module.link(()=>{throw Error('Unexpected dependency import');});await module.evaluate();return module;})();f.dependencies.push(ready);return ready;}}).runInContext(context);
 f.auth=win.lifestreamAuth;f.dialog={open:false,closes:0,showModal(){this.open=true;},close(){this.open=false;this.closes++;}};
 f.name={};f.initial={};f.detail={};f.status=node('auth-status');f.status.after=button=>{f.retry=button;};
 f.controller={read:()=>f.envelope,readScopeState:()=>f.state,subscribeScope(listener){f.listeners.add(listener);listener();return ()=>f.listeners.delete(listener);},refresh(){f.contextRetries=(f.contextRetries??0)+1;return false;}};
 f.project=installDailyAccountSessionProjection({authentication:f.auth,controller:f.controller,dialog:f.dialog,name:f.name,initial:f.initial,detail:f.detail,status:f.status,document:doc,window:win});
 f.update=()=>{for(const listener of f.listeners)listener();};
 f.finish=async()=>{await f.auth.ready;await Promise.all(f.dependencies);await settle();return f;};
 f.admit=()=>{f.envelope={context:{actorId:session.principalId,authenticatedSessionId:session.sessionId},effectiveUser:{username:'Synthetic account'},impersonating:false};f.state={phase:'ready',busy:false};f.update();};
 f.owned={entries:[{id:'saved1',text:'Synthetic retained entry',revision:3}],metadata:{conversationId:'conversation',revision:7,retention:'untilDeleted'},draft:{text:'Synthetic draft',scroll:12}};
 f.ownerRefs={history:{},room:{},projection:{}};win.lifestreamShell={history:{snapshot:()=>structuredClone(f.owned)}};
 f.dispose=()=>f.project.dispose();return f;
}
test('original index starts with neutral checking account instead of an unauthenticated verdict',()=>{
 const index=readFileSync(new URL('../index.html',import.meta.url),'utf8');assert.match(index,/<small id="account-detail">Checking account…<\/small>/);
});
for(const hold of ['holdStatus','holdSession'])test('original Auth '+hold+' stays Checking without opening sign-in, then admits its genuine returned session',async t=>{
 const f=fixture({[hold]:true});t.after(f.dispose);await settle();assert.equal(f.auth.session,null);assert.equal(f.detail.textContent,'Checking account…');assert.equal(f.auth.authenticationStatus,'checking');assert.equal(f.dialog.open,false);assert.equal(f.nodes.get('auth-form').hidden,true);
 f[hold==='holdStatus'?'statusGate':'sessionGate'].release();await f.finish();assert.equal(f.auth.authenticationStatus,'authenticated');assert.ok(f.auth.session);f.admit();assert.equal(f.detail.textContent,'Signed in');
});
for(const kind of ['network','malformed'])test('completed '+kind+' is unavailable and one explicit connection retry uses no credentials',async t=>{
 const f=fixture({[kind]:true});t.after(f.dispose);await f.finish();assert.equal(f.auth.session,null);assert.equal(f.detail.textContent,'Connection unavailable');assert.equal(f.auth.authenticationStatus,'unavailable');assert.equal(f.dialog.open,false);assert.equal(f.nodes.get('auth-form').hidden,true);assert.equal(f.retry.textContent,'Retry connection');assert.equal(f.retry.hidden,false);
 const before=structuredClone(f.owned),refs={...f.ownerRefs};f.options[kind]=false;await f.retry.onclick();await settle();assert.equal(f.auth.authenticationStatus,'authenticated');assert.ok(f.auth.session);assert.deepEqual(f.owned,before);for(const key of Object.keys(refs))assert.equal(f.ownerRefs[key],refs[key]);assert.ok(f.calls.every(x=>!['/api/auth/v1/sign-in','/api/auth/v1/setup','/api/auth/v1/sign-out'].includes(x.path)));
});
test('concurrent explicit retries issue only one new original handshake',async t=>{
 const f=fixture({network:true});t.after(f.dispose);await f.finish();assert.equal(typeof f.auth.retryConnection,'function');f.options.network=false;f.options.holdStatus=true;const a=f.auth.retryConnection(),b=f.auth.retryConnection();await settle();assert.equal(f.calls.filter(x=>x.path==='/api/auth/v1/status').length,2);f.statusGate.release();await Promise.all([a,b]);assert.ok(f.auth.session);
});
test('known ordinary unauthenticated401 opens Sign in, while unrelated403 remains unavailable',async t=>{
 const denied=fixture({sessionStatus:401,denied:true});t.after(denied.dispose);await denied.finish();assert.equal(denied.detail.textContent,'Sign in');assert.equal(denied.dialog.open,true);
 const foreign=fixture({sessionStatus:403,sessionCode:'assistant_scope_denied'});t.after(foreign.dispose);await foreign.finish();assert.equal(foreign.detail.textContent,'Connection unavailable');assert.equal(foreign.auth.authenticationStatus,'unavailable');assert.equal(foreign.dialog.open,false);
});
test('aged administration403 recovers ordinary session without renewal; private/context protection preserves it',async t=>{
 const f=fixture({sessionStatus:403,sessionCode:'administration_freshness_required'});t.after(f.dispose);await f.finish();assert.ok(f.calls.some(x=>x.path==='/api/auth/v1/daily-session'));const session=f.auth.session;f.admit();f.state={phase:'protected',busy:false};f.envelope=null;f.update();assert.equal(f.auth.session,session);assert.match(f.detail.textContent,/Signed in.*Reconnecting/);assert.equal(f.retry.textContent,'Try again');assert.ok(f.calls.every(x=>x.method==='GET'||x.path==='/api/auth/v1/resume-browser'));
});
test('retired-context401 cannot clear or reclassify a current admitted session',async t=>{
 const f=fixture();t.after(f.dispose);await f.finish();f.admit();const session=f.auth.session,before=structuredClone(f.owned),refs={...f.ownerRefs};const pending=f.auth.request('/ordinary-test');await settle();f.win.dispatchEvent(new (class extends Event{constructor(){super('lifestream-user-context');this.detail={phase:'protected',context:null};}})());f.ordinaryGate.release();await assert.rejects(pending,error=>error.code==='authentication_context_changed');assert.equal(f.auth.session,session);assert.deepEqual(f.owned,before);for(const key of Object.keys(refs))assert.equal(f.ownerRefs[key],refs[key]);
});
test('a retired initial session read cannot overwrite a later explicit native sign-in',async t=>{
 const f=fixture({holdSession:true});t.after(f.dispose);await settle();f.doc.getElementById('auth-username').value='synthetic';f.doc.getElementById('auth-password').value='synthetic password only';await f.nodes.get('auth-form').onsubmit({preventDefault(){}});assert.equal(f.auth.session.sessionId,'public-new-signin');f.sessionGate.release();await f.finish();assert.equal(f.auth.session.sessionId,'public-new-signin');assert.equal(f.nodes.get('auth-password').value,'');assert.equal(f.calls.filter(x=>x.path==='/api/auth/v1/sign-in').length,1);
});
test('retired bootstrap context ends unavailable rather than remaining checking or asserting sign-out',async t=>{
 const f=fixture({holdSession:true});t.after(f.dispose);await settle();const before=structuredClone(f.owned);f.win.dispatchEvent(new (class extends Event{constructor(){super('lifestream-user-context');this.detail={phase:'protected',context:null};}})());f.sessionGate.release();await f.finish();assert.equal(f.auth.session,null);assert.equal(f.detail.textContent,'Connection unavailable');assert.equal(f.dialog.open,false);assert.equal(f.retry.hidden,false);assert.deepEqual(f.owned,before);
});

const historySource=readFileSync(new URL('../owners/conversation-history.js',import.meta.url),'utf8');
function originalHistoryBootstrap(auth){
 const start=historySource.indexOf(' const refresh=run('),end=historySource.indexOf(';for(const name',start)+1;
 const statements=[historySource.match(/^ const run=.*$/m)[0],historySource.slice(start,end),historySource.match(/^ void Promise.resolve\(win.lifestreamAuth\?\.ready\)\.then\(async\(\)=>\{await refresh\(\);.*\}\);$/m)[0]];
 let chain,refreshes=0;
 const nodes=new Map(),get=name=>{if(!nodes.has(name))nodes.set(name,{});return nodes.get(name);};
 const observedPromise={resolve:value=>({then:callback=>{chain=Promise.resolve(value).then(callback);void chain.catch(()=>{});return chain;}})};
 const ctx=createContext({win:{lifestreamAuth:auth},Promise:observedPromise,scope:()=>null,dailyView:false,model:{readInputBinding:()=>null,refresh:()=>{refreshes++;}},renameDrafts:new Map(),get,disposed:false,requestedConversation:null});
 new Script("let inputScope='';\n"+statements.join('\n')).runInContext(ctx);
 return {chain,refreshes:()=>refreshes};
}

// The public initial ready Promise is a void notification, not an action result.
// These statements are selected verbatim from the original History owner;
// model/DOM/Promise-observation ports isolate this ABI, not whole History UI.
test('public initial Auth ready resolves void and original History bootstrap refresh accepts it',async t=>{
 const f=fixture();t.after(f.dispose);const observed=originalHistoryBootstrap(f.auth);assert.equal(await f.auth.ready,undefined);await observed.chain;await Promise.all(f.dependencies);assert.equal(observed.refreshes(),1);
});
test('unavailable initial Auth ready also stays void for original History bootstrap',async t=>{
 const f=fixture({network:true});t.after(f.dispose);const observed=originalHistoryBootstrap(f.auth);assert.equal(await f.auth.ready,undefined);await observed.chain;await Promise.all(f.dependencies);assert.equal(observed.refreshes(),1);assert.equal(f.auth.authenticationStatus,'unavailable');assert.equal(f.auth.session,null);
});
test('pending retry stays coalesced with internal Boolean outcome while original ready identity stays void',async t=>{
 const f=fixture({holdSession:true});t.after(f.dispose);const initial=f.auth.ready,a=f.auth.retryConnection(),b=f.auth.retryConnection();assert.equal(a,b);await settle();f.sessionGate.release();assert.equal(await a,true);assert.equal(await initial,undefined);assert.equal(f.auth.ready,initial);await Promise.all(f.dependencies);assert.equal(f.calls.filter(x=>x.path==='/api/auth/v1/status').length,1);assert.equal(f.calls.filter(x=>x.path==='/api/auth/v1/session').length,1);
});
test('explicit retry after initial unavailable keeps its Boolean result without replacing public ready',async t=>{
 const f=fixture({network:true});t.after(f.dispose);const initial=f.auth.ready;assert.equal(await initial,undefined);f.options.network=false;assert.equal(await f.auth.retryConnection(),true);assert.equal(f.auth.ready,initial);assert.equal(await initial,undefined);await Promise.all(f.dependencies);assert.ok(f.auth.session);
});
