import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createContext,runInContext} from 'node:vm';
import {installDailyMemoryPolicy} from '../owners/memory-policy.js';
import {createSettingsDraftCoordinator} from '../owners/settings-draft.js';
import {admitUnifiedDesktopProducer,unifiedDesktopConsumerPins as pins} from '../owners/unified-desktop-contracts.js';

const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const held=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
// Evaluate the complete original API/helper bodies. Only module declarations
// are relocated; unused shell bookmark helpers are not invoked by this port.
const transportSource=readFileSync(new URL('../owners/workspace-context.js',import.meta.url),'utf8');
const transportContext=createContext({admitUnifiedDesktopProducer,JSON,Error,Date,Number,globalThis});
runInContext(transportSource.replace(/^import .*;$/gm,'').replace(/export /g,''),transportContext);
const createContextBoundApi=transportContext.createContextBoundApi;
const settle=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
function fixture({realCoordinator=false,persistent=false}={}){
 const document=new EventTarget(),window=new EventTarget();document.hidden=false;document.documentElement={dataset:{audienceProtected:'false'}};
 class Element extends EventTarget{
  constructor(tag){super();this.tagName=tag;this.children=[];this.hidden=false;this.disabled=false;this.inert=false;this.text='';this.attributes={};this.dataset={};this.ownerDocument=document;}
  get isConnected(){return this===document.body||!!this.parent?.isConnected;}
  append(...nodes){for(const n of nodes){n.remove();n.parent=this;this.children.push(n);}}
  replaceChildren(...nodes){for(const n of this.children)n.parent=null;this.children=[];this.append(...nodes);}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);this.parent=null;}
  set textContent(value){this.text=String(value);this.replaceChildren();}
  get textContent(){return this.text+this.children.map(n=>n.textContent).join(' ');}
  setAttribute(name,value){this.attributes[name]=String(value);}
  closest(){for(let n=this;n;n=n.parent)if(n.hidden||n.inert)return n;return null;}
  find(tag){return this.children.flatMap(n=>[...(n.tagName===tag?[n]:[]),...n.find(tag)]);}
  focus(){document.activeElement=this;}
  scrollIntoView(){this.scrolled=true;}
  getClientRects(){return this.isConnected?[{}]:[];}
  showModal(){this.open=true;}
 }
 document.createElement=tag=>new Element(tag);document.body=new Element('body');const anchor=document.createElement('div');document.body.append(anchor);
 const controller={read(){},readScopeState(){}},projection={readBindingMetadata(){}},session={principalId:id(1),sessionId:id(2),owner:true,csrfToken:'SYNTHETIC-ONLY',adminExpiresAt:'2099-01-01T00:00:00Z'};
 if(persistent)Object.assign(session,{adminExpiresAt:null,sessionPolicy:{schemaVersion:'personal-daily-session-policy/1',scope:'installationOwner',expiration:'untilRevoked',windowFocusRequired:false}});
 window.lifestreamAuth={mode:'local-password',session};window.lifestreamUserContext=controller;window.lifestreamShellScope=projection;
 const owner={binding:{controller,session,envelope:{}},projection,principalId:id(1),sessionId:id(2),effectiveUserId:id(1),assistantId:id(3),profileId:id(4),profileRevision:1,endpointId:id(5),endpointRevision:1,sessionRevision:1,contextRef:id(6),contextGeneration:1,authorityRevision:1,epoch:0,relationship:{id:id(7),userId:id(1),status:'active',revision:1}};
 let captureCalls=0,live=true,value={policy:{enabled:false,revision:0}},hook=null,registered,unregistered=false;const calls=[];
 const coordinator=realCoordinator?createSettingsDraftCoordinator({document,window}):{register(o){registered=o;return()=>{unregistered=true;};}};
 const view=installDailyMemoryPolicy({anchor,document,window,authentication:window.lifestreamAuth,controller,projection,draftCoordinator:coordinator,capture:()=>{captureCalls++;return owner;},isCurrentOwner:()=>live,api:async(path,options)=>{calls.push({path,options});if(hook)return hook(path,options);if(options.method==='POST'){const b=JSON.parse(options.body);value={policy:{enabled:b.enabled,revision:b.expectedRevision+1}};}return value;}});
 const f={view,anchor,document,window,owner,calls,coordinator,get captureCalls(){return captureCalls;},get registered(){return registered;},get unregistered(){return unregistered;},get value(){return value;},set value(v){value=v;},set live(v){live=v;},set hook(v){hook=v;},get input(){return anchor.find('input')[0];},button(label){const n=anchor.find('button').find(n=>n.textContent===label);assert.ok(n,label);return n;},get text(){return anchor.textContent;},change(value){this.input.checked=value;this.input.onchange();},check(){return this.button('Check current memory policy').onclick();},review(){return this.button('Review memory policy change').onclick();},confirm(){return this.button('Apply reviewed memory policy').onclick();},dispose(){view.dispose();if(realCoordinator)coordinator.dispose();}};
 return f;
}

test('unknown is not Off: inert mount has no GET or POST and cannot save an assumed unchecked value',async t=>{
 const f=fixture();t.after(()=>f.dispose());assert.equal(f.calls.length,0);assert.match(f.text,/has not been checked/);assert.equal(f.input.checked,false);assert.equal(f.input.disabled,true);assert.equal(f.review(),false);assert.equal(await f.confirm(),false);assert.equal(f.calls.length,0);assert.equal(f.registered.destination,'settings');assert.equal(f.registered.save,undefined);assert.equal(f.registered.preserve,undefined);
 assert.equal(await f.check(),true);assert.equal(f.input.checked,false);assert.match(f.text,/Saved automatic memory: off/);assert.equal(f.review(),false);assert.equal(await f.confirm(),false);assert.equal(f.calls.length,1);
});
test('explicit GET retains only policy scalars and never renders jobs, visual records or claims authority',async t=>{
 const f=fixture();t.after(()=>f.dispose());f.value={policy:{enabled:true,revision:4},get jobs(){throw Error('must not inspect jobs');},get visual(){throw Error('must not inspect visual');}};
 assert.equal(await f.check(),true);assert.equal(f.input.checked,true);assert.equal(f.calls[0].path,'/api/runtime/v1/memory?assistantId='+id(3)+'&relationshipId='+id(7));assert.equal(f.calls[0].options.method,'GET');assert.equal(f.calls[0].options.body,undefined);assert.doesNotMatch(f.text,/must not inspect/);assert.equal(f.document.documentElement.dataset.audienceProtected,'false');
});
test('only reviewed changed mode sends one exact original CAS, with original effects visible before commit',async t=>{
 const f=fixture();t.after(()=>f.dispose());await f.check();f.change(true);assert.equal(f.review(),true);assert.equal(f.calls.length,1);assert.match(f.text,/cancels unfinished background memory work/);assert.match(f.text,/eligible future automatic memory/);assert.equal(await f.confirm(),true);
 assert.deepEqual(JSON.parse(f.calls[1].options.body),{assistantId:id(3),relationshipId:id(7),enabled:true,expectedRevision:0});assert.equal(f.calls[1].path,'/api/runtime/v1/memory');assert.equal(f.calls[1].options.method,'POST');assert.equal(await f.confirm(),false);assert.equal(f.review(),false);assert.equal(f.calls.length,2);
 f.change(false);f.review();assert.match(f.text,/disables visual memory/);assert.match(f.text,/removes retained visual observations/);assert.match(f.text,/game-derived experience/);assert.match(f.text,/does not delete saved chat text/);f.button('Keep editing').onclick();assert.equal(await f.confirm(),false);assert.equal(f.calls.length,2);
});
test('changing the choice after review invalidates that review; unchanged settings never cancel queued work',async t=>{
 const f=fixture();t.after(()=>f.dispose());await f.check();f.change(true);f.review();f.change(false);assert.equal(await f.confirm(),false);assert.equal(f.calls.length,1);assert.equal(f.view.isDirty(),false);
});
test('409 keeps local intent but cannot reapply until an explicit GET and new review',async t=>{
 const f=fixture();t.after(()=>f.dispose());await f.check();f.change(true);f.review();f.hook=()=>{throw Object.assign(Error('private server detail'),{status:409});};assert.equal(await f.confirm(),false);assert.equal(f.input.checked,true);assert.match(f.text,/saved memory policy changed/);assert.doesNotMatch(f.text,/private server detail/);assert.equal(f.view.isDirty(),true);assert.equal(f.review(),false);assert.equal(await f.confirm(),false);assert.equal(f.calls.length,2);
 f.hook=null;f.value={policy:{enabled:false,revision:8}};await f.check();assert.equal(f.calls.length,3);assert.equal(f.input.checked,true);f.review();await f.confirm();assert.equal(JSON.parse(f.calls[3].options.body).expectedRevision,8);assert.equal(f.calls.length,4);
});
test('network failure or malformed dispatched success is outcome unknown, never automatic read or resubmission',async t=>{
 for(const response of ['network',{policy:{enabled:'yes',revision:1}},{policy:{enabled:false,revision:1}},{policy:{enabled:true,revision:8}}])await t.test(JSON.stringify(response),async t=>{
  const f=fixture();t.after(()=>f.dispose());await f.check();f.change(true);f.review();f.hook=()=>{if(response==='network')throw Error('secret path');return response;};assert.equal(await f.confirm(),false);assert.match(f.text,/result of this policy change is unknown/);assert.equal(f.input.checked,true);assert.equal(f.review(),false);assert.equal(await f.confirm(),false);assert.equal(f.calls.length,2);assert.doesNotMatch(f.text,/secret path/);
  f.hook=()=>{throw Error('synthetic read failure');};assert.equal(await f.check(),false);assert.equal(f.input.checked,true);assert.equal(f.view.isDirty(),true);
 });
});
test('invalid or unavailable owner cannot read, review or submit, including aged administrative permission',async t=>{
 const changes=[f=>f.live=false,f=>f.document.hidden=true,f=>f.anchor.hidden=true,f=>f.anchor.inert=true,f=>f.anchor.remove(),f=>f.document.documentElement.dataset.audienceProtected='true',f=>f.owner.effectiveUserId=id(99),f=>f.owner.relationship.userId=id(99),f=>f.owner.relationship.status='skipped',f=>f.owner.binding.session.adminExpiresAt='2000-01-01T00:00:00Z',f=>delete f.owner.binding.session.adminExpiresAt,f=>f.owner.binding.session=null];
 for(const change of changes){const f=fixture();t.after(()=>f.dispose());change(f);assert.equal(await f.check(),false);assert.equal(f.review(),false);assert.equal(await f.confirm(),false);assert.equal(f.calls.length,0);}
});
test('typed administrative-expiry403 through original context-bound API does not sign out or protect ordinary Daily',async t=>{
 const f=fixture();t.after(()=>f.dispose());let expired=0,protectedCount=0,sends=0;
 const authentication={mode:'local-password',ready:Promise.resolve(),session:{principalId:id(1),sessionId:id(2),csrfToken:'synthetic-csrf'}};
 const envelope={producerPin:pins['effective-subject'],contextRef:id(6),context:{schemaVersion:'1.0.0',actorId:id(1),effectiveUserId:id(1),authenticatedSessionId:id(2),installationId:id(8),authorityRevision:1,generation:1,issuedAt:'2026-10-17T00:00:00Z'}};
 const originalSession=authentication.session;
 const api=createContextBoundApi({authentication:()=>authentication,context:()=>envelope,onExpired:()=>expired++,onScopeRejected:()=>protectedCount++,fetch:async(_path,options)=>{sends++;assert.equal(options.headers['x-lifestream-csrf'],'synthetic-csrf');return {ok:false,status:403,json:async()=>({code:'administration_freshness_required',message:'synthetic denied'})};}});
 f.hook=api;assert.equal(await f.check(),false);assert.equal(sends,1);assert.equal(expired,0);assert.equal(protectedCount,0);assert.equal(authentication.session,originalSession);assert.equal(f.input.disabled,true);assert.equal(f.calls.length,1);assert.match(f.text,/could not be checked/);
});
test('read failure never labels Off or exposes server detail; a deliberate later check is required',async t=>{
 for(const value of [null,{policy:{enabled:true,revision:-1}},{policy:{enabled:true,revision:1.5}},{policy:{enabled:'false',revision:1}}]){const f=fixture();t.after(()=>f.dispose());f.value=value;assert.equal(await f.check(),false);assert.match(f.text,/could not be checked/);assert.doesNotMatch(f.text,/Saved automatic memory: off/);assert.equal(f.input.disabled,true);assert.equal(f.calls.length,1);}
});
test('every source event clears controls/review and aborts an old read without automatic GET',async t=>{
 for(const name of ['lifestream-auth','lifestream-user-context','lifestream-effective-subject','lifestream-assistant','lifestream-relationship','lifestream-session-context','lifestream-shell-scope','lifestream-audience']){
  const f=fixture();t.after(()=>f.dispose());await f.check();f.change(true);f.review();const h=held();f.hook=()=>h.promise;const old=f.check();await settle();f.window.dispatchEvent(new Event(name));assert.equal(f.calls[1].options.signal.aborted,true);assert.equal(f.input.disabled,true);assert.equal(f.input.checked,false);h.resolve({policy:{enabled:true,revision:9}});assert.equal(await old,false);assert.equal(f.input.checked,false);assert.equal(f.calls.length,2);assert.equal(await f.confirm(),false);
 }
});
test('unannounced scalar, owner and method changes fence delayed read publication',async t=>{
 const changes=[f=>f.owner.profileRevision++,f=>f.owner.endpointRevision++,f=>f.owner.authorityRevision++,f=>f.owner.contextGeneration++,f=>f.owner.sessionRevision++,f=>f.owner.relationship.revision++,f=>f.owner.relationship.id=id(99),f=>f.owner.binding.session={},f=>f.owner.binding.envelope={},f=>f.owner.binding.controller={},f=>f.owner.binding.controller.read=()=>{},f=>f.owner.binding.controller.readScopeState=()=>{},f=>f.owner.projection={},f=>f.owner.projection.readBindingMetadata=()=>{}];
 for(const change of changes){const f=fixture();t.after(()=>f.dispose());const h=held();f.hook=()=>h.promise;const old=f.check();await settle();change(f);h.resolve({policy:{enabled:true,revision:9}});assert.equal(await old,false);assert.equal(f.input.checked,false);assert.equal(f.input.disabled,true);assert.equal(f.calls.length,1);}
});
test('an old dispatched reply cannot overwrite or clear a replacement owner’s fresh read',async t=>{
 const f=fixture();t.after(()=>f.dispose());await f.check();f.change(true);f.review();const h=held();f.hook=()=>h.promise;const old=f.confirm();await settle();f.window.dispatchEvent(new Event('lifestream-user-context'));f.hook=null;f.value={policy:{enabled:false,revision:7}};await f.check();assert.match(f.text,/Saved automatic memory: off/);h.resolve({policy:{enabled:true,revision:1}});assert.equal(await old,false);assert.match(f.text,/Saved automatic memory: off/);assert.equal(f.input.disabled,false);assert.equal(f.input.checked,false);assert.equal(f.calls.length,3);
});
test('original administrative expiry retires pending writes; no activity or authority is refreshed',async t=>{
 t.mock.timers.enable({apis:['Date','setTimeout'],now:1000000});
 for(const field of ['adminExpiresAt']){
  const f=fixture();t.after(()=>f.dispose());f.owner.binding.session[field]=new Date(Date.now()+100).toISOString();await f.check();f.change(true);f.review();const h=held();f.hook=()=>h.promise;const old=f.confirm();await settle();t.mock.timers.tick(101);assert.equal(f.calls[1].options.signal.aborted,true);assert.equal(f.input.disabled,true);h.resolve({policy:{enabled:true,revision:1}});assert.equal(await old,false);assert.equal(f.input.checked,false);assert.equal(f.document.documentElement.dataset.audienceProtected,'false');assert.equal(f.calls.length,2);
 }
});
test('finite POST deadline leaves outcome unknown and needs an explicit successful check before review',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=fixture();t.after(()=>f.dispose());await f.check();f.change(true);f.review();const h=held();f.hook=()=>h.promise;const old=f.confirm();await settle();t.mock.timers.tick(6001);assert.equal(await old,false);assert.equal(f.calls[1].options.signal.aborted,true);assert.match(f.text,/result of this policy change is unknown/);assert.equal(f.review(),false);assert.equal(await f.confirm(),false);assert.equal(f.calls.length,2);h.resolve({policy:{enabled:true,revision:1}});await settle();assert.match(f.text,/result of this policy change is unknown/);
});
test('real settings coordinator sees this owner, keeps its scope during inert isolation and never saves implicitly',async t=>{
 const f=fixture({realCoordinator:true});t.after(()=>f.dispose());await f.check();f.change(true);let proceeded=0;const nav=f.coordinator.requestNavigation({from:'settings',to:'conversation',proceed:()=>proceeded++});assert.equal(f.anchor.inert,true);assert.equal(f.view.isDirty(),true);assert.equal(await f.check(),false);assert.equal(f.calls.length,1);
 const dialog=f.document.body.find('dialog')[0];assert.ok(dialog);assert.equal(dialog.find('button').some(n=>/Save draft|Keep draft/.test(n.textContent)),false);const keep=dialog.find('button').find(n=>n.dataset.settingsDraftAction==='keep');keep.dispatchEvent(new Event('click'));assert.equal(await nav,false);assert.equal(proceeded,0);assert.equal(f.anchor.inert,false);assert.equal(f.input.checked,true);
 const next=f.coordinator.requestNavigation({from:'settings',to:'conversation',proceed:()=>proceeded++});const discard=f.document.body.find('dialog')[0].find('button').find(n=>n.dataset.settingsDraftAction==='discard');discard.dispatchEvent(new Event('click'));await next;assert.equal(proceeded,1);assert.equal(f.input.checked,false);assert.equal(f.view.isDirty(),false);assert.equal(f.calls.length,1);
});
test('privacy/visibility/disposal clear pending decisions and return never reloads or replays',async t=>{
 const f=fixture();await f.check();f.change(true);f.review();f.document.hidden=true;f.document.dispatchEvent(new Event('visibilitychange'));assert.equal(f.input.checked,false);assert.equal(await f.confirm(),false);f.document.hidden=false;f.document.dispatchEvent(new Event('visibilitychange'));assert.equal(f.calls.length,1);f.view.dispose();assert.equal(f.unregistered,true);assert.equal(f.anchor.children.length,0);assert.equal(await f.view.refresh(),false);assert.equal(f.calls.length,1);
});
test('actual App selected Close/cancel route uses original settings navigation without a Save capability',async()=>{
 const source=readFileSync(new URL('../app.js',import.meta.url),'utf8'),start=source.indexOf('async function requestCloseSettings(){'),end=source.indexOf('\nasync function readCheckedSetupFacts',start),selected=source.slice(start,end);
 let request,closes=0;const dialog=new EventTarget();dialog.close=()=>closes++;dialog.contains=()=>false;const context=createContext({$:()=>null,settingsDialog:dialog,getSettingsDraftCoordinator:()=>({discardAndNavigate:r=>{request=r;return Promise.resolve(false);}})});runInContext(selected,context);
 let prevented=false;const event=new Event('cancel',{cancelable:true});dialog.dispatchEvent(event);prevented=event.defaultPrevented;assert.equal(prevented,true);assert.equal(request.from,'settings');assert.equal('save' in request,false);assert.equal(closes,0);request.proceed();assert.equal(closes,1);
 assert.match(source,/\[data-close-settings\]'\)\.onclick=\(\)=>void requestCloseSettings\(\)/);assert.match(source,/settingsDialog\.addEventListener\('close',\(\)=>\{if\(!settingsDialog.open\)memoryPolicy\?\.invalidate\(\)/);
});

test('discarding an unknown or conflicted choice cannot remove the explicit reconciliation barrier',async t=>{
 for(const status of [undefined,409,403]){const f=fixture();t.after(()=>f.dispose());await f.check();f.change(true);f.review();f.hook=()=>{throw Object.assign(Error('synthetic save failure'),{status});};await f.confirm();f.registered.discard();assert.equal(f.input.disabled,true);assert.equal(f.view.isDirty(),false);f.change(true);assert.equal(f.review(),false);assert.equal(await f.confirm(),false);assert.equal(f.calls.length,2);}
});
test('duplicate calls and dirty navigation cannot race an in-flight CAS or its reviewed owner',async t=>{
 const f=fixture();t.after(()=>f.dispose());await f.check();f.change(true);f.review();const h=held();f.hook=()=>h.promise;const pending=f.confirm();await settle();assert.equal(await f.confirm(),false);assert.equal(await f.check(),false);assert.equal(f.registered.discard(),false);assert.equal(f.view.isDirty(),true);assert.equal(f.calls.length,2);h.resolve({policy:{enabled:true,revision:1}});assert.equal(await pending,true);assert.equal(f.view.isDirty(),false);
});
test('review confirmation cannot cross owner, method or permission changes even without an event',async t=>{
 for(const change of [f=>f.owner.binding.controller.read=()=>{},f=>f.owner.profileRevision++,f=>f.owner.binding.session.adminExpiresAt='2000-01-01T00:00:00Z',f=>f.document.documentElement.dataset.audienceProtected='true']){const f=fixture();t.after(()=>f.dispose());await f.check();f.change(true);f.review();change(f);assert.equal(await f.confirm(),false);assert.equal(f.calls.length,1);}
});

test('real coordinator same-dialog Discard and return cannot reopen uncertain or conflicted CAS',async t=>{
 for(const status of [undefined,409]){const f=fixture({realCoordinator:true});t.after(()=>f.dispose());await f.check();f.change(true);f.review();f.hook=()=>{throw Object.assign(Error('synthetic save failure'),{status});};await f.confirm();let sessionOpened=0;const navigation=f.coordinator.requestNavigation({from:'settings',to:'session',proceed:()=>sessionOpened++});const discard=f.document.body.find('dialog')[0].find('button').find(n=>n.dataset.settingsDraftAction==='discard');discard.dispatchEvent(new Event('click'));assert.equal(await navigation,true);assert.equal(sessionOpened,1);assert.equal(f.view.open(),true);assert.equal(f.input.disabled,true);f.change(true);assert.equal(f.review(),false);assert.equal(await f.confirm(),false);assert.equal(f.calls.length,2);f.hook=null;f.value={policy:{enabled:false,revision:9}};assert.equal(await f.check(),true);f.change(true);f.review();assert.equal(await f.confirm(),true);assert.equal(f.calls.length,4);assert.equal(JSON.parse(f.calls[3].options.body).expectedRevision,9);}
});
test('constructor-pinned original readers reject swaps before the first or a later explicit GET',async t=>{
 for(const change of [f=>f.owner.binding.controller.read=()=>{},f=>f.owner.binding.controller.readScopeState=()=>{},f=>f.owner.projection.readBindingMetadata=()=>{},f=>f.window.lifestreamUserContext={},f=>f.window.lifestreamShellScope={},f=>f.window.lifestreamAuth={}]){const f=fixture();t.after(()=>f.dispose());const captured=f.captureCalls;change(f);assert.equal(await f.check(),false);assert.equal(f.calls.length,0);assert.equal(f.captureCalls,captured);}
 const f=fixture();t.after(()=>f.dispose());await f.check();f.owner.projection.readBindingMetadata=()=>{};assert.equal(await f.check(),false);assert.equal(f.calls.length,1);assert.equal(f.input.disabled,true);
});

test('actual App open callbacks retire synchronously, before unrelated delayed search, and never clear a new choice afterward',async t=>{
 const f=fixture();t.after(()=>f.dispose());const source=readFileSync(new URL('../app.js',import.meta.url),'utf8'),start=source.indexOf(' prepareOpen:()=>{'),end=source.indexOf(' owners:{',start),callbacks=source.slice(start,end);const c=createContext({accountSaving:{async refresh(){}},memoryPolicy:f.view,learningPolicy:null,memoryJobRetry:null,initiativeControls:null,settingsDialog:{querySelector:()=>({})},privateDisplayBinding:()=>null,closeNavigation(){},retireLibraryIntent(){},themeSelect:{},shell:{preferences:{snapshot:()=>({values:{theme:'system'}})}}});const ports=runInContext('({'+callbacks+'})',c);
 await f.check();f.change(true);const unrelated=held();ports.prepareOpen();ports.onOpen();const completion=unrelated.promise;assert.equal(f.input.checked,false);assert.equal(f.input.disabled,true);await f.check();f.change(true);f.review();unrelated.resolve(true);await completion;assert.equal(f.input.checked,true);assert.equal(f.view.isDirty(),true);assert.equal(await f.confirm(),true);assert.equal(f.calls.length,3);
 assert.doesNotMatch(source.slice(source.indexOf("$('open-settings').onclick="),source.indexOf('async function openSessionSetupSettings')),/memoryPolicy.invalidate/);
});

test('original session DTO with adminExpiresAt only supports explicit read and CAS without an invented expiry field',async t=>{
 const f=fixture();t.after(()=>f.dispose());const server=readFileSync(new URL('../../server/src/index.ts',import.meta.url),'utf8'),line=server.split('\n').find(line=>line.trim().startsWith('const result={principalId:context.principalId,owner:context.owner,sessionId:context.sessionId,'));assert.ok(line,'original Daily session response expression');
 const actual=runInContext('(()=>{'+line+'return result;})()',createContext({context:{principalId:id(1),owner:true,sessionId:id(2),expiresAt:'2099-01-01T00:00:00Z'},auth:{sessionMetadata:context=>({adminExpiresAt:context.expiresAt}),renewCsrf:()=> 'SYNTHETIC-ONLY'}}));f.owner.binding.session=JSON.parse(JSON.stringify(actual));f.window.lifestreamAuth.session=f.owner.binding.session;assert.deepEqual(Object.keys(f.owner.binding.session).sort(),['adminExpiresAt','csrfToken','owner','principalId','sessionId'].sort());assert.equal('expiresAt' in f.owner.binding.session,false);assert.equal(await f.check(),true);f.change(true);assert.equal(f.review(),true);assert.equal(await f.confirm(),true);assert.equal(f.calls.length,2);
});

test('original privacy and UC retirement dismiss this owner’s real dirty dialog and release inert isolation immediately',async t=>{
 for(const name of ['lifestream-audience','lifestream-user-context']){const f=fixture({realCoordinator:true});t.after(()=>f.dispose());await f.check();f.change(true);let proceeded=0;const navigation=f.coordinator.requestNavigation({from:'settings',to:'conversation',proceed:()=>proceeded++});assert.equal(f.anchor.inert,true);if(name==='lifestream-audience')f.document.documentElement.dataset.audienceProtected='true';else f.live=false;f.window.dispatchEvent(new Event(name));assert.equal(await navigation,false);assert.equal(f.document.body.find('dialog').length,0);assert.equal(f.anchor.inert,false);assert.equal(proceeded,0);assert.equal(f.input.checked,false);assert.equal(f.calls.length,1);}
});

test('confirmed disable sends one exact false CAS only after complete effects review and an optional cancel',async t=>{
 const f=fixture();t.after(()=>f.dispose());f.value={policy:{enabled:true,revision:12}};await f.check();f.change(false);assert.equal(f.review(),true);assert.match(f.text,/cancels unfinished background memory work/);assert.match(f.text,/disables visual memory/);assert.match(f.text,/removes retained visual observations/);assert.match(f.text,/game-derived experience/);assert.equal(f.calls.length,1);f.button('Keep editing').onclick();assert.equal(await f.confirm(),false);assert.equal(f.calls.length,1);f.review();assert.equal(await f.confirm(),true);assert.deepEqual(JSON.parse(f.calls[1].options.body),{assistantId:id(3),relationshipId:id(7),enabled:false,expectedRevision:12});assert.equal(f.calls.length,2);assert.equal(f.input.checked,false);assert.match(f.text,/Saved automatic memory: off/);assert.ok(f.calls.every(c=>c.path.startsWith('/api/runtime/v1/memory')&&!JSON.parse(c.options.body??'{}').operation));
});

test('exact persistent owner has no expiry timer after long idle; scope withdrawal still aborts without automatic requests',async t=>{
 const f=fixture({persistent:true});t.after(()=>f.dispose());let now=Date.parse('2026-01-01T00:00:00Z');t.mock.method(Date,'now',()=>now);
 const delays=[],original=setTimeout;t.mock.method(globalThis,'setTimeout',(fn,delay,...args)=>{delays.push(delay);return original(fn,delay,...args);});
 for(const days of [0,1,30,366,3650]){now=Date.parse('2026-01-01T00:00:00Z')+days*86400000;assert.equal(await f.check(),true);}
 assert.equal(delays.includes(2147483647),false);assert.equal(delays.includes(0),false);const count=f.calls.length;
 f.document.hidden=true;f.document.dispatchEvent(new Event('visibilitychange'));assert.equal(f.calls.length,count);assert.equal(f.input.disabled,true);
 f.document.hidden=false;f.document.dispatchEvent(new Event('visibilitychange'));assert.equal(f.calls.length,count);assert.equal(await f.check(),true);
 f.window.lifestreamAuth.session=null;f.window.dispatchEvent(new Event('lifestream-auth'));assert.equal(await f.check(),false);assert.equal(f.calls.length,count+1);
});
test('null expiry without exact installed-owner policy cannot inspect or schedule work',async t=>{
 for(const mutate of [s=>delete s.sessionPolicy,s=>s.owner=false,s=>s.sessionPolicy.scope='other',s=>s.sessionPolicy.windowFocusRequired=true]){const f=fixture({persistent:true});t.after(()=>f.dispose());mutate(f.owner.binding.session);assert.equal(await f.check(),false);assert.equal(f.calls.length,0);}
});
