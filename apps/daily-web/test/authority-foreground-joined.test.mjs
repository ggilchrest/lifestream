import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

// Actual original broker and UC controller, actual proposed adapter. Only the
// browser port, clocks, network and workspace-apply output are declared synthetic.
const owners=new URL(process.env.CT_DAILY_OWNER_ROOT??'../owners/',import.meta.url);
const {createAuthorityBroker}=await import(new URL('authority-broker.js',owners));
const {unifiedDesktopConsumerPins}=await import(new URL('unified-desktop-contracts.js',owners));
const originalUc=readFileSync(new URL('user-context.js',owners),'utf8');
const ucSource=originalUc.replace("'/daily/owners/unified-desktop-contracts.js'",JSON.stringify(new URL('unified-desktop-contracts.js',owners).href));
assert.notEqual(ucSource,originalUc,'Only the browser import location is adapted');
const {createUserContextController}=await import('data:text/javascript,'+encodeURIComponent(ucSource));
const adapter=readFileSync(process.env.CT_AUTHORITY_TRANSPORT_SOURCE??new URL('../owners/authority-transport.js',import.meta.url),'utf8');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const flush=async()=>{for(let i=0;i<120;i++)await Promise.resolve();};

async function fixture(){
 const win=new EventTarget(),doc=new EventTarget(),workers=[],brokers=[],sources=[],timers=new Map();
 let time=10000,serial=0,tick=null,proofStatus=200,apiReads=0,proofReads=0,applies=0;
 doc.hidden=false;win.document=doc;win.CustomEvent=CustomEvent;win.location={pathname:'/daily/'};
 const auth={mode:'local-password',session:{principalId:id(1),sessionId:id(2)},ready:Promise.resolve()};win.lifestreamAuth=auth;
 const envelope=()=>({producerPin:unifiedDesktopConsumerPins['effective-subject'],contextRef:id(5),context:{schemaVersion:'1.0.0',actorId:id(1),effectiveUserId:id(1),authenticatedSessionId:id(2),installationId:id(3),authorityRevision:1,generation:1,issuedAt:'2026-10-18T00:00:00.000Z'},actor:{principalId:id(1),username:'Synthetic owner',owner:true,systemAdministrator:true},effectiveUser:{principalId:id(1),username:'Synthetic owner'},impersonating:false});
 class Clock extends Date{static now(){return time;}}
 class Source{
  constructor(path){this.path=path;this.closed=false;this.handlers=new Map();sources.push(this);queueMicrotask(()=>{if(!this.closed){this.onopen?.();this.handlers.get('effective-context')?.({data:JSON.stringify(envelope())});}});}
  close(){this.closed=true;}
  addEventListener(type,fn){this.handlers.set(type,fn);}
  audience(){this.onmessage?.({data:JSON.stringify({privateAllowed:true,transportOwner:{principalId:id(1),authenticatedSessionId:id(2),endpointId:id(4)}})});}
 }
 win.SharedWorker=class{
  constructor(url,options){
   this.url=url;this.options=options;this.muted=false;this.messages=[];
   const worker=this;
   this.port={postMessage(value){worker.messages.push(value);queueMicrotask(()=>{if(!worker.muted)peer.onmessage?.({data:value});});},start(){},close(){}};
   const peer={postMessage(value){queueMicrotask(()=>{if(!worker.muted)worker.port.onmessage?.({data:value});});},start(){},close(){}};
   this.broker=createAuthorityBroker({fetch:async path=>{assert.equal(path,'/api/auth/v1/user-context');proofReads++;return {ok:proofStatus===200,status:proofStatus,text:async()=>JSON.stringify(envelope())};},EventSource:Source,setTimeout:(fn,delay)=>{const key=++serial;timers.set(key,{fn,at:time+delay});return key;},clearTimeout:key=>timers.delete(key),now:()=>time,newEpoch:()=>id(50+serial++)});
   brokers.push(this.broker);this.broker.attach(peer);workers.push(this);
  }
 };
 runInNewContext(adapter,{window:win,Event,EventTarget,MessageEvent,crypto:globalThis.crypto,queueMicrotask,structuredClone,Date:Clock,setInterval:fn=>{tick=fn;return 1;},clearInterval:()=>{tick=null;}});
 const controller=createUserContextController({api:async path=>{assert.equal(path,'/api/auth/v1/user-context');apiReads++;return envelope();},authentication:()=>auth,protect(){},apply:async()=>{applies++;},watch:callbacks=>win.lifestreamAuthorityTransport.watchUserContext(callbacks),window:win});
 win.lifestreamUserContext=controller;await controller.ready;await flush();
 assert.equal(controller.readScopeState().phase,'ready');
 return {win,doc,workers,controller,auth,sources,elapse:ms=>{time+=ms;},tick:()=>tick?.(),applies:()=>applies,apiReads:()=>apiReads,proofReads:()=>proofReads,
  proofStatus(value){proofStatus=value;},
  failUpstream(){sources.find(source=>!source.closed&&source.path.includes('user-context')).onerror();},
  async advance(ms){
   const target=time+ms;let count=0;
   for(;;){const next=[...timers].filter(([,entry])=>entry.at<=target).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;
    assert.ok(++count<100,'Finite declared clock bound');time=next[1].at;timers.delete(next[0]);next[1].fn();await flush();
   }
   time=target;tick?.();await flush();
  },
  rejectProof(){proofStatus=401;},
  silentRetirement(){workers.at(-1).muted=true;workers.at(-1).broker.dispose();},
  async close(){controller.dispose();win.dispatchEvent(new Event('pagehide'));for(const broker of brokers)broker.dispose();await flush();}};
}

test('actual broker and UC readmit only after original fresh proof when foreground precedes the timer',async()=>{
 const f=await fixture();try{
  const old=f.workers[0],applies=f.applies(),proofs=f.proofReads();f.silentRetirement();f.elapse(6000);
  f.win.dispatchEvent(new Event('focus'));await flush();
  assert.equal(f.workers.length,2);assert.equal(f.workers[1].url,old.url);assert.deepEqual({...f.workers[1].options},{...old.options});
  assert.ok(f.proofReads()>proofs,'Original broker performed fresh authenticated-owner proof');
  assert.ok(f.applies()>applies,'Original UC controller reapplied current workspace before readiness');
  assert.equal(f.controller.readScopeState().phase,'ready');assert.ok(f.controller.read());
  f.tick();await flush();assert.equal(f.controller.readScopeState().phase,'ready');
 }finally{await f.close();}
});

test('actual backend proof rejection preserves protection instead of admitting on foreground',async()=>{
 const f=await fixture();try{
  const applies=f.applies();f.silentRetirement();f.rejectProof();f.elapse(6000);f.win.dispatchEvent(new Event('focus'));await flush();
  assert.equal(f.workers.length,2);assert.equal(f.controller.readScopeState().phase,'protected');assert.equal(f.controller.read(),null);
  assert.equal(f.applies(),applies);assert.equal(f.auth.session.principalId,id(1),'No sign-in/account substitution');
 }finally{await f.close();}
});

test('original broker exhausts a 30-second backend outage and foreground reproof readmits UC',async()=>{
 const f=await fixture();try{
  const applies=f.applies(),proofs=f.proofReads();f.proofStatus(503);f.failUpstream();await flush();
  await f.advance(30000);
  assert.equal(f.controller.readScopeState().phase,'protected');assert.equal(f.controller.read(),null);
  assert.equal(f.applies(),applies);assert.equal(f.proofReads()-proofs,3,'Original finite retry budget is unchanged');
  assert.equal(f.workers.length,1,'Healthy worker liveness remains separate from failed backend authority');
  const exhausted=f.proofReads();f.proofStatus(200);f.win.dispatchEvent(new Event('focus'));await flush();
  assert.ok(f.proofReads()>exhausted);assert.ok(f.applies()>applies);assert.equal(f.controller.readScopeState().phase,'ready');
  assert.equal(f.workers.length,1,'Recovery uses original live worker and source proof');
  assert.equal(f.workers[0].broker.readStatus().upstreams.total,1);
 }finally{await f.close();}
});

test('same-owner audience churn retains the two original physical sources and never replays closed views',async()=>{
 const f=await fixture();try{
  let messages=0;
  for(let i=0;i<4;i++){
   const view=f.win.lifestreamAuthorityTransport.openAudience({auth:f.auth,session:f.auth.session,actorId:id(1),installationId:id(3),endpointId:id(4)});
   view.onmessage=()=>messages++;await flush();
   const audience=f.sources.find(source=>!source.closed&&source.path.includes('/audience/'));assert.ok(audience);
   audience.audience();await flush();assert.equal(messages,i+1);
   assert.equal(f.sources.filter(source=>!source.closed).length,2);
   view.close();await flush();audience.audience();await flush();assert.equal(messages,i+1);
  }
  assert.equal(f.sources.filter(source=>source.path.includes('/audience/')).length,1);
  assert.equal(f.workers[0].broker.readStatus().upstreams.total,2);
  assert.equal(f.controller.readScopeState().phase,'ready');
 }finally{await f.close();}
});
