import {isPersonalDailyPersistentSession} from '../owners/personal-session-policy.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {Element,id,settle} from './fixtures/daily-owners.mjs';
const source=readFileSync(new URL('../owners/audience.js',import.meta.url),'utf8');
async function boot(){
 const doc=new Element('document'),win=new EventTarget();doc.ownerDocument=doc;doc.hidden=false;doc.hasFocus=()=>true;
 doc.documentElement=new Element('html',doc);doc.documentElement.dataset.audienceEnforced='true';doc.body=new Element('body',doc);doc.body.setAttribute('data-native-daily-product');doc.append(doc.documentElement);doc.documentElement.append(doc.body);const host=new Element('section',doc);host.setAttribute('data-daily-privacy-host');doc.body.append(host);doc.createElement=tag=>new Element(tag,doc);
 class CustomEvent extends Event{constructor(type,options){super(type);this.detail=options?.detail;}}
 const stored=new Map();win.localStorage={getItem:k=>stored.get(k)??null,setItem:(k,v)=>stored.set(k,v)};
 let nextSession=2,revision=0,personalEpoch=id(20),current={enforced:true,revision:0,privateAllowed:false,classification:'unknown',personalSessionState:'locked',personalSessionId:null,personalSessionEpoch:personalEpoch};
 const calls=[];win.lifestreamAuth={mode:'local-password',session:{principalId:id(1),sessionId:id(nextSession)},ready:Promise.resolve(),async request(path,body){calls.push({path,body});if(path==='/api/runtime/v1/audience/desktop'){
   const resume=body.operation==='resume';
   current={...current,revision:++revision,classification:resume?'solo-supported':'shared',privateAllowed:resume,personalSessionState:resume?'unlocked':'locked',personalSessionId:resume?id(77):null,personalSessionBasis:resume?'desktopDefault':undefined,basis:resume?'desktopDefault':'manual'};
   return structuredClone(current);
  }
  if(path==='/api/runtime/v1/session-context')return {revision:1,contextGeneration:1,ended:false,endpoint:{endpointId:id(7),configurationRevision:1,endpointClass:'desktopCompanion',privacyClass:'personal',ownership:'personal',health:'healthy'}};if(path==='/api/runtime/v1/audience/personal-session'){if(body){current={...current,revision:++revision,privateAllowed:body.operation==='unlock',classification:body.operation==='unlock'?'solo-supported':'unknown',personalSessionState:body.operation==='unlock'?'unlocked':'locked',personalSessionId:body.operation==='unlock'?body.declarationId:null,personalSessionBasis:'explicitUnlock',expiresAt:null,leaseId:null};}return structuredClone(current);}return {enforced:true,...current};}};
 let envelope;const updateEnvelope=()=>envelope={contextRef:id(nextSession+30),context:{actorId:id(1),effectiveUserId:id(1),authenticatedSessionId:id(nextSession),installationId:id(3),generation:nextSession,authorityRevision:1}};updateEnvelope();
 win.lifestreamUserContext={read:()=>win.lifestreamAuth.session?envelope:null,readScopeState:()=>({phase:win.lifestreamAuth.session?'ready':'protected',busy:false})};win.lifestreamShellScope={read:()=>win.lifestreamAuth.session?{authenticatedSessionId:id(nextSession),sessionRevision:1,scope:{actorId:id(1),effectiveUserId:id(1),endpointRef:id(7)}}:null};
 class EventSource{close(){}}
 win.lifestreamAuthorityTransport={openAudience:()=>new EventSource()};
 runInNewContext(source.replace(/^import .*personal-session-policy\.js';\n/m,''),{isPersonalDailyPersistentSession,document:doc,window:win,CustomEvent,EventSource,crypto:globalThis.crypto,performance:{now:()=>10},setInterval:()=>0,clearInterval(){},setTimeout,clearTimeout,AbortController,console});await settle();
 const event=name=>win.dispatchEvent(new Event(name));
 return {doc,win,stored,calls,async unlock(){host.querySelector('[data-audience-unlock]').onclick({isTrusted:true});await settle();},lock:()=>host.querySelector('[data-audience-lock]').onclick(),async returnAs(basis='savedPreference',allowed=true){win.lifestreamAuth.session=null;event('lifestream-auth');await settle();nextSession++;updateEnvelope();personalEpoch=id(nextSession+40);current={enforced:true,revision:++revision,classification:allowed?'solo-supported':'unknown',privateAllowed:allowed,personalSessionState:allowed?'unlocked':'locked',personalSessionId:allowed?id(nextSession+50):null,personalSessionEpoch:personalEpoch,personalSessionBasis:basis,expiresAt:null,leaseId:null};win.lifestreamAuth.session={principalId:id(1),sessionId:id(nextSession)};event('lifestream-auth');await settle();},close(){event('pagehide');}};
}
test('actual audience owner accepts fresh server saved-preference provenance after the previous login retires',async()=>{
 const f=await boot();try{await f.unlock();assert.equal(f.doc.documentElement.dataset.audienceProtected,'false',JSON.stringify(f.calls));const commands=f.calls.filter(c=>c.body).length;await f.returnAs();assert.equal(f.doc.documentElement.dataset.audienceProtected,'false');assert.equal(f.calls.filter(c=>c.body).length,commands,'Returning login never sends a browser Unlock');}finally{f.close();}
});
test('returning server Lock or an unrelated explicit declaration cannot clear the previous local cover',async()=>{
 for(const [basis,allowed] of [['savedPreference',false],['explicitUnlock',true]]){const f=await boot();try{await f.unlock();await f.returnAs(basis,allowed);assert.equal(f.doc.documentElement.dataset.audienceProtected,'true');}finally{f.close();}}
});
test('unconfirmed Lock remains protected even when a server saved-preference snapshot arrives',async()=>{
 const f=await boot();try{await f.unlock();const request=f.win.lifestreamAuth.request;f.win.lifestreamAuth.request=async()=>{throw Error('Synthetic offline Lock');};f.lock();await settle();assert.equal(f.doc.documentElement.dataset.audienceProtected,'true');assert.match(f.stored.get('lifestream.personal-session.pending-locks.v1'),/operationId/);f.win.lifestreamAuth.request=request;await f.returnAs();assert.equal(f.doc.documentElement.dataset.audienceProtected,'true');}finally{f.close();}
});
test('an older-session Lock arriving from another tab immediately covers an already-restored session',async()=>{
 const f=await boot();try{
  await f.unlock();await f.returnAs();assert.equal(f.doc.documentElement.dataset.audienceProtected,'false');
  const commands=f.calls.filter(c=>c.body).length,key='lifestream.personal-session.pending-locks.v1';
  f.stored.set(key,JSON.stringify([{actorId:id(1),authenticatedSessionId:id(2),endpointId:id(7),operationId:id(99),declarationId:id(98),expectedAudienceRevision:1,expectedSessionRevision:1,expectedEndpointRevision:1,expectedPersonalSessionEpoch:id(20)}]));
  const event=new Event('storage');Object.defineProperty(event,'key',{value:key});f.win.dispatchEvent(event);await settle();
  assert.equal(f.doc.documentElement.dataset.audienceProtected,'true');assert.equal(f.calls.filter(c=>c.body).length,commands,'An old command is never replayed as the new login');
 }finally{f.close();}
});

test('a personal desktop has two actions and no extra setup, refresh or unlock step',async t=>{
 const f=await boot();t.after(()=>f.close());
 f.stored.set('lifestream.endpoint-key.v1',id(88));
 await f.returnAs('desktopDefault');
 const action=name=>f.doc.querySelector('[data-audience-'+name+']');
 const available=()=>['lock','shared','unlock','refresh'].filter(name=>!action(name).hidden);
 assert.equal(f.doc.documentElement.dataset.audienceProtected,'false');
 assert.deepEqual(available(),['lock','shared']);
 assert.equal(action('status').hidden,true);
 assert.equal(action('clear'),null);
 action('shared').onclick({isTrusted:false});await settle();
 assert.equal(f.calls.filter(c=>c.body).length,0);
 action('shared').onclick({isTrusted:true});
 assert.equal(f.doc.documentElement.dataset.audienceProtected,'true','cover synchronously');
 await settle();
 assert.deepEqual(available(),['unlock']);
 assert.equal(action('unlock').textContent,'Resume private session');
 assert.equal(f.calls.at(-1).body.operation,'share');
 assert.match(action('status').textContent,/paused/);
 await f.unlock();
 assert.equal(f.doc.documentElement.dataset.audienceProtected,'false');
 assert.deepEqual(available(),['lock','shared']);
 assert.deepEqual(f.calls.filter(c=>c.body).map(c=>c.body.operation),['share','resume']);
 assert.ok(f.calls.filter(c=>c.body).every(c=>c.path==='/api/runtime/v1/audience/desktop'&&c.body.browser.bindingKey===id(88)));
 f.lock();await settle();
 assert.equal(f.doc.documentElement.dataset.audienceProtected,'true');
 assert.deepEqual(available(),['unlock']);
 assert.equal(f.calls.at(-1).body.operation,'lock','explicit Lock keeps its normal durable path');
});

test('a desktop default stays covered when an older pending lock arrives',async t=>{
 const f=await boot();t.after(()=>f.close());
 await f.returnAs('desktopDefault');
 const key='lifestream.personal-session.pending-locks.v1';
 f.stored.set(key,JSON.stringify([{actorId:id(1),authenticatedSessionId:id(2),endpointId:id(7),operationId:id(99),declarationId:id(98),expectedAudienceRevision:1,expectedSessionRevision:1,expectedEndpointRevision:1,expectedPersonalSessionEpoch:id(20)}]));
 const event=new Event('storage');Object.defineProperty(event,'key',{value:key});f.win.dispatchEvent(event);await settle();
 assert.equal(f.doc.documentElement.dataset.audienceProtected,'true');
 assert.equal(f.calls.filter(c=>c.body).length,0);
});
