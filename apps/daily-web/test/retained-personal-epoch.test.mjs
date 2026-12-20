import {isPersonalDailyPersistentSession} from '../owners/personal-session-policy.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {Element,id,settle} from './fixtures/daily-owners.mjs';
const source=readFileSync(new URL('audience.js',new URL(process.env.CT_DAILY_SOURCE_ROOT??'../owners/',import.meta.url)),'utf8');
async function boot({persistent=false,focused=true}={}){
 const doc=new Element('document'),win=new EventTarget();doc.ownerDocument=doc;doc.hidden=false;doc.hasFocus=()=>focused;
 doc.documentElement=new Element('html',doc);doc.documentElement.dataset.audienceEnforced='true';doc.body=new Element('body',doc);doc.body.setAttribute('data-native-daily-product');doc.append(doc.documentElement);doc.documentElement.append(doc.body);const host=new Element('section',doc);host.setAttribute('data-daily-privacy-host');doc.body.append(host);doc.createElement=tag=>new Element(tag,doc);
 class CustomEvent extends Event{constructor(type,options){super(type);this.detail=options?.detail;}}
 const causes=[];win.addEventListener('lifestream-audience',event=>causes.push(event.detail?.cause));const stored=new Map();win.localStorage={getItem:k=>stored.get(k)??null,setItem:(k,v)=>stored.set(k,v)};
 let nextSession=2,revision=0,personalEpoch=id(20),current={enforced:true,revision:0,privateAllowed:false,classification:'unknown',personalSessionState:'locked',personalSessionId:null,personalSessionEpoch:personalEpoch};
 const calls=[];win.lifestreamAuth={mode:'local-password',session:{principalId:id(1),sessionId:id(nextSession)},ready:Promise.resolve(),async request(path,body){calls.push({path,body});if(path==='/api/runtime/v1/session-context')return {revision:1,contextGeneration:1,ended:false,endpoint:{endpointId:id(7),configurationRevision:1,endpointClass:'desktopCompanion',privacyClass:'personal',ownership:'personal',health:'healthy'}};if(path==='/api/runtime/v1/audience/personal-session'){if(body){current={...current,revision:++revision,privateAllowed:body.operation==='unlock',classification:body.operation==='unlock'?'solo-supported':'unknown',personalSessionState:body.operation==='unlock'?'unlocked':'locked',personalSessionId:body.operation==='unlock'?body.declarationId:null,personalSessionBasis:'explicitUnlock',expiresAt:null,leaseId:null};}return structuredClone(current);}return {enforced:true,...current};}};
 if(persistent)Object.assign(win.lifestreamAuth.session,{owner:true,adminExpiresAt:null,sessionPolicy:{schemaVersion:'personal-daily-session-policy/1',scope:'installationOwner',expiration:'untilRevoked',windowFocusRequired:false}});
 let envelope;const updateEnvelope=()=>envelope={contextRef:id(nextSession+30),context:{actorId:id(1),effectiveUserId:id(1),authenticatedSessionId:id(nextSession),installationId:id(3),generation:nextSession,authorityRevision:1}};updateEnvelope();
 win.lifestreamUserContext={read:()=>win.lifestreamAuth.session?envelope:null,readScopeState:()=>({phase:win.lifestreamAuth.session?'ready':'protected',busy:false})};win.lifestreamShellScope={read:()=>win.lifestreamAuth.session?{authenticatedSessionId:id(nextSession),sessionRevision:1,scope:{actorId:id(1),effectiveUserId:id(1),endpointRef:id(7)}}:null};
 class EventSource{close(){}}
 win.lifestreamAuthorityTransport={openAudience:()=>new EventSource()};
 runInNewContext(source.replace(/^import .*personal-session-policy\.js';\n/m,''),{isPersonalDailyPersistentSession,document:doc,window:win,CustomEvent,EventSource,crypto:globalThis.crypto,performance:{now:()=>10},setInterval:()=>0,clearInterval(){},setTimeout,clearTimeout,AbortController,console});await settle();
 const event=name=>win.dispatchEvent(new Event(name));
 return {doc,win,stored,calls,causes,
 async restartSnapshot({basis='savedPreference',allowed=true,epochChanged=true}={}){if(epochChanged)personalEpoch=id(200);current={enforced:true,revision:0,classification:allowed?'solo-supported':'shared',privateAllowed:allowed,personalSessionState:allowed?'unlocked':'locked',personalSessionId:allowed?id(201):null,personalSessionEpoch:personalEpoch,personalSessionBasis:basis,expiresAt:null,leaseId:null};await host.querySelector('[data-audience-refresh]').onclick();await settle();},
 changeOwner(kind){if(kind==='session')win.lifestreamAuth.session={...win.lifestreamAuth.session};if(kind==='generation')envelope.context.generation++;if(kind==='endpoint')win.lifestreamShellScope.read=()=>({authenticatedSessionId:id(nextSession),sessionRevision:1,scope:{actorId:id(1),effectiveUserId:id(1),endpointRef:id(99)}});},
 dialog(){const dialog=new Element('dialog',doc);dialog.setAttribute('open');dialog.open=true;dialog.closedCount=0;dialog.close=()=>{dialog.closedCount++;dialog.removeAttribute('open');dialog.open=false;};doc.body.append(dialog);return dialog;},
async unlock(trusted=true){host.querySelector('[data-audience-unlock]').onclick({isTrusted:trusted});await settle();},lock:()=>host.querySelector('[data-audience-lock]').onclick(),async returnAs(basis='savedPreference',allowed=true){win.lifestreamAuth.session=null;event('lifestream-auth');await settle();nextSession++;updateEnvelope();personalEpoch=id(nextSession+40);current={enforced:true,revision:++revision,classification:allowed?'solo-supported':'unknown',privateAllowed:allowed,personalSessionState:allowed?'unlocked':'locked',personalSessionId:allowed?id(nextSession+50):null,personalSessionEpoch:personalEpoch,personalSessionBasis:basis,expiresAt:null,leaseId:null};win.lifestreamAuth.session={principalId:id(1),sessionId:id(nextSession)};event('lifestream-auth');await settle();},close(){event('pagehide');}};
}
test('one fresh saved-preference snapshot after a changed process epoch preserves the same active manual intent',async()=>{
 const f=await boot();try{
  await f.unlock();assert.equal(f.doc.documentElement.dataset.audienceProtected,'false');const commands=f.calls.filter(call=>call.body).length,mark=f.causes.length,dialog=f.dialog();
  await f.restartSnapshot();
  assert.equal(f.doc.documentElement.dataset.audienceProtected,'false','The first fresh saved-policy snapshot must preserve same-owner continuity');
  assert.equal(dialog.closedCount,0);assert.equal(f.causes.slice(mark).includes('scopeRestricted'),false);assert.equal(f.causes.at(-1),'temporaryRestored');
  assert.equal(f.calls.filter(call=>call.body).length,commands,'No Unlock, cleanup Lock, new operation, or command replay');
 }finally{f.close();}
});
test('fresh process epoch cannot borrow old active intent for unrelated explicit or restricted audience snapshots',async()=>{
 for(const options of [{basis:'explicitUnlock'},{allowed:false}]){
  const f=await boot();try{await f.unlock();const commands=f.calls.filter(call=>call.body).length;await f.restartSnapshot(options);assert.equal(f.doc.documentElement.dataset.audienceProtected,'true');assert.equal(f.calls.filter(call=>call.body).length,commands);}finally{f.close();}
 }
});
test('changed durable active owner cannot take the completed-operation continuity transition',async()=>{
 for(const kind of ['session','generation','endpoint']){
  const f=await boot();try{await f.unlock();f.changeOwner(kind);await f.restartSnapshot();assert.equal(f.doc.documentElement.dataset.audienceProtected,'true',kind);assert.notEqual(f.causes.at(-1),'temporaryRestored',kind);}finally{f.close();}
 }
});
test('pending manual Lock continues to block a fresh saved-preference snapshot',async()=>{
 const f=await boot();try{await f.unlock();const original=f.win.lifestreamAuth.request;f.win.lifestreamAuth.request=async()=>{throw Error('Declared offline Lock');};f.lock();await settle();f.win.lifestreamAuth.request=original;await f.restartSnapshot();assert.equal(f.doc.documentElement.dataset.audienceProtected,'true');}finally{f.close();}
});
test('the content-free browser-resumed hint causes only an ordinary fresh read, never permission from event data',async()=>{
 const f=await boot();try{
  const before=f.calls.length,event=new Event('lifestream-browser-resumed');Object.defineProperty(event,'detail',{value:{privateAllowed:true}});f.win.dispatchEvent(event);await settle();
  assert.ok(f.calls.length>before);assert.equal(f.doc.documentElement.dataset.audienceProtected,'true');assert.equal(f.calls.filter(call=>call.body).length,0);
 }finally{f.close();}
});

test('persistent exact owner can explicitly Unlock while unfocused, keeps intent across tab return and process reproof, and manual Lock still wins',async()=>{
 const f=await boot({persistent:true,focused:false});try{
  await f.unlock(false);assert.equal(f.calls.some(c=>c.body?.operation==='unlock'),false,'Untrusted action never grants permission');
  f.doc.hidden=true;await f.unlock();assert.equal(f.calls.some(c=>c.body?.operation==='unlock'),false,'Hidden document cannot declare a fresh Unlock');
  f.doc.hidden=false;await f.unlock();assert.equal(f.doc.documentElement.dataset.audienceProtected,'false');const commands=f.calls.filter(c=>c.body).length;
  for(let i=0;i<4;i++){f.doc.hidden=true;f.doc.dispatchEvent(new Event('visibilitychange'));f.doc.hidden=false;f.doc.dispatchEvent(new Event('visibilitychange'));f.win.dispatchEvent(new Event('focus'));}await settle();
  assert.equal(f.calls.filter(c=>c.body).length,commands);await f.restartSnapshot();assert.equal(f.doc.documentElement.dataset.audienceProtected,'false');assert.equal(f.calls.filter(c=>c.body).length,commands);
  f.lock();await settle();assert.equal(f.doc.documentElement.dataset.audienceProtected,'true');await f.restartSnapshot();assert.equal(f.doc.documentElement.dataset.audienceProtected,'true');
 }finally{f.close();}
});
test('default or malformed nullable policy keeps the prior Unlock focus fence',async()=>{
 for(const malformed of [false,true]){const f=await boot({persistent:malformed,focused:false});try{if(malformed)f.win.lifestreamAuth.session.sessionPolicy.windowFocusRequired=true;await f.unlock();assert.equal(f.calls.some(c=>c.body?.operation==='unlock'),false);}finally{f.close();}}
});
