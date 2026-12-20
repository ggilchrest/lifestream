import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAuthorityBroker,authorityTransportProtocol as protocol} from '../owners/authority-broker.js';
import {unifiedDesktopConsumerPins as producerPins} from '../owners/unified-desktop-contracts.js';
const id=n=>String(n).padStart(8,'0')+'-1111-4111-8111-111111111111';
const OWNER={actorId:id(1),sessionId:id(2),installationId:id(3),endpointId:id(7)};
const B={actorId:id(11),sessionId:id(12),installationId:id(13),endpointId:id(17)};
const flush=async()=>{for(let n=0;n<100;n++)await Promise.resolve();};
// This port deliberately holds physical release after a close request. A logical
// source count cannot stand in for physical lifetime during subscriber churn.
 function fixture(){
  const sources=[],timeline=[],timers=new Map(),ports=[];let timerId=0,sequence=0,fetches=0,proofOwner={...OWNER},gate=null,status=200,peakPhysical=0;
  const physical=()=>sources.filter(s=>!s.physicalReleased).length;
  const log=(kind,fields={})=>{assert.ok(timeline.length<256);timeline.push({sequence:++sequence,kind,...fields});};
  class Source{
   constructor(path){assert.ok(sources.length<16);Object.assign(this,{id:sources.length+1,path,closeRequested:false,physicalReleased:false,listeners:new Map()});sources.push(this);peakPhysical=Math.max(peakPhysical,physical());log('physical-open',{id:this.id,path,physical:physical()});}
   close(){if(!this.closeRequested){this.closeRequested=true;log('close-requested',{id:this.id});}}
   release(){assert.equal(this.closeRequested,true);if(!this.physicalReleased){this.physicalReleased=true;log('physical-released',{id:this.id});}}
   addEventListener(type,fn){this.listeners.set(type,fn);}
   open(){this.onopen?.();}
   audience(){this.onmessage?.({data:JSON.stringify({transportOwner:{principalId:proofOwner.actorId,authenticatedSessionId:proofOwner.sessionId,endpointId:proofOwner.endpointId},syntheticMarker:true})});}
   malformed(){this.onmessage?.({data:'{'});}
  }
  const broker=createAuthorityBroker({fetch:async(path,options)=>{assert.equal(path,'/api/auth/v1/user-context');assert.equal(options.credentials,'same-origin');assert.equal(options.cache,'no-store');fetches++;log('finite-proof-request',{fetches});if(gate)await gate.promise;return {ok:status===200,status,text:async()=>JSON.stringify({producerPin:producerPins['effective-subject'],contextRef:id(8),context:{actorId:proofOwner.actorId,authenticatedSessionId:proofOwner.sessionId,installationId:proofOwner.installationId,generation:1,authorityRevision:1}})};},EventSource:Source,setTimeout:(fn,delay)=>{assert.ok(timers.size<64);const key=++timerId;timers.set(key,{fn,delay});return key;},clearTimeout:key=>timers.delete(key),now:()=>0,newEpoch:()=>id(50+fetches)});
  const port=()=>{const p={messages:[],closed:false,start(){},postMessage(value){assert.ok(p.messages.length<512);p.messages.push(value);},close(){p.closed=true;},send(value){assert.equal(p.closed,false);p.onmessage({data:{protocol,...value}});}};ports.push(p);broker.attach(p);p.send({op:'hello'});return p;};
  const subscribe=(p,key,channel,owner=OWNER)=>p.send({op:'subscribe',id:key,channel,owner:{...owner},...(channel==='urgent'?{path:'/api/runtime/v1/urgent/events?assistantId='+id(20)}:{})});
  const events=(p,key)=>p.messages.filter(m=>m.op==='event'&&(!key||m.id===key)).length;
  return {broker,port,subscribe,sources,timeline,physical,events,logical:()=>broker.readStatus().upstreams.total,peak:()=>peakPhysical,fetches:()=>fetches,hold(){assert.equal(gate,null);let release;gate={promise:new Promise(r=>release=r),release:()=>release()};},release(){assert.ok(gate);const old=gate;gate=null;old.release();},status:value=>status=value,owner:value=>proofOwner={...value},async cleanup(){if(gate){const old=gate;gate=null;old.release();}await flush();broker.dispose();await flush();assert.ok(sources.every(s=>s.closeRequested));for(const s of sources)s.release();assert.equal(physical(),0);assert.equal(timers.size,0);assert.ok(ports.every(p=>p.closed));assert.equal(broker.readStatus().upstreams.total,0);log('owned-fixture-clean',{sources:sources.length,ports:ports.length,timers:timers.size});}};
 }
 const scenarios=[
 ['same-owner-Audience-churn-keeps-original-physical2',async f=>{
  const p=f.port();f.subscribe(p,'uc','user-context');f.subscribe(p,'old','audience');await flush();assert.equal(f.physical(),2);f.sources.forEach(s=>s.open());const old=f.sources.find(s=>s.path.includes('/audience/'));
  p.send({op:'unsubscribe',id:'old'});const afterRemove={closeRequested:old.closeRequested,physicalReleased:old.physicalReleased,logical:f.logical(),physical:f.physical()};
  f.hold();f.subscribe(p,'new','audience');await flush();assert.equal(f.physical(),2);assert.equal(f.events(p,'new'),0);f.release();await flush();const afterReadd={sameSource:f.sources.filter(s=>s.path.includes('/audience/')).length===1,closeRequested:old.closeRequested,physical:f.physical(),logical:f.logical()};logObservation(f,{afterRemove,afterReadd});
  assert.equal(afterReadd.physical,2,'same-owner churn must not add a third physical source while prior close release is held');assert.equal(afterRemove.closeRequested,false);assert.equal(afterReadd.sameSource,true);assert.equal(afterReadd.logical,2);assert.equal(f.peak(),2);
 }],
 ['UC-alone-does-not-eagerly-create-Audience',async f=>{const p=f.port();f.subscribe(p,'uc','user-context');await flush();assert.equal(f.sources.length,1);assert.ok(f.sources[0].path.includes('/user-context/'));assert.equal(f.broker.readStatus().upstreams.audience,0);}],
 ['new-Audience-finite-proof-checking-removed-no-fanout',async f=>{
  const p=f.port();f.subscribe(p,'uc','user-context');f.subscribe(p,'old','audience');await flush();f.sources.forEach(s=>s.open());const original=f.sources.find(s=>s.path.includes('/audience/'));original.audience();assert.equal(f.events(p,'old'),1);
  p.send({op:'unsubscribe',id:'old'});const count=f.events(p);original.audience();assert.equal(f.events(p),count,'Absent subscription receives nothing');
  const proofBefore=f.fetches();f.hold();f.subscribe(p,'new','audience');await flush();assert.equal(f.fetches(),proofBefore+1);original.audience();assert.equal(f.events(p,'new'),0,'Checking subscriber gets no held-source fanout');assert.equal(f.events(p,'old'),1);
  f.release();await flush();const live=f.sources.filter(s=>s.path.includes('/audience/')&&!s.closeRequested);assert.equal(live.length,1);live[0].open();live[0].audience();assert.equal(f.events(p,'new'),1);assert.equal(f.events(p,'old'),1);p.send({op:'unsubscribe',id:'new'});live[0].audience();assert.equal(f.events(p,'new'),1);
 }],
 ['unavailable-UC-cannot-retain-unused-Audience',async f=>{const p=f.port();f.subscribe(p,'uc','user-context');f.subscribe(p,'aud','audience');await flush();const aud=f.sources.find(s=>s.path.includes('/audience/'));f.status(503);p.send({op:'recheck',id:'uc'});await flush();assert.ok(p.messages.some(m=>m.op==='unavailable'&&m.id==='uc'));p.send({op:'unsubscribe',id:'aud'});assert.equal(aud.closeRequested,true);assert.equal(f.broker.readStatus().upstreams.audience,0);assert.equal(aud.physicalReleased,false);}],
 ['only-Urgent-cannot-retain-unused-Audience',async f=>{const p=f.port();f.subscribe(p,'uc','user-context');f.subscribe(p,'aud','audience');f.subscribe(p,'urg','urgent');await flush();assert.equal(f.sources.length,3);const aud=f.sources.find(s=>s.path.includes('/audience/'));p.send({op:'unsubscribe',id:'uc'});p.send({op:'unsubscribe',id:'aud'});assert.equal(aud.closeRequested,true);assert.equal(f.broker.readStatus().upstreams.audience,0);assert.equal(f.broker.readStatus().upstreams.urgent,1);}],
 ['last-ready-removal-closes-authority-and-clears-owner',async f=>{const p=f.port();f.subscribe(p,'uc','user-context');f.subscribe(p,'aud','audience');await flush();p.send({op:'unsubscribe',id:'aud'});p.send({op:'unsubscribe',id:'uc'});assert.equal(f.logical(),0);assert.equal(f.broker.readStatus().ownerMetadata,null);assert.ok(f.sources.every(s=>s.closeRequested));assert.equal(f.physical(),2,'Close is not physical release acknowledgement');}],
 ['hard-owner-switch-closes-old-sources-no-authority-carry',async f=>{const p=f.port();f.subscribe(p,'uc','user-context');f.subscribe(p,'aud','audience');await flush();const old=[...f.sources],epoch=f.broker.readStatus().workerEpoch;f.owner(B);const b=f.port();f.subscribe(b,'buc','user-context',B);f.subscribe(b,'baud','audience',B);await flush();assert.ok(old.every(s=>s.closeRequested));assert.notEqual(f.broker.readStatus().workerEpoch,epoch);assert.equal(f.broker.readStatus().ownerMetadata.actorId,B.actorId);assert.ok(p.messages.some(m=>m.op==='unavailable'&&m.code==='owner_changed'));const count=f.events(p)+f.events(b);old.find(s=>s.path.includes('/audience/')).audience();assert.equal(f.events(p)+f.events(b),count);}],
 ['hard-invalid-source-closes-both-no-late-fanout',async f=>{const p=f.port();f.subscribe(p,'uc','user-context');f.subscribe(p,'aud','audience');await flush();const old=[...f.sources],aud=old.find(s=>s.path.includes('/audience/'));aud.malformed();assert.ok(old.every(s=>s.closeRequested));assert.equal(f.logical(),0);assert.ok(p.messages.some(m=>m.op==='unavailable'&&m.code==='invalid_authority'));const count=f.events(p);aud.audience();assert.equal(f.events(p),count);}],
 ['dispose-closes-retained-source-and-ports',async f=>{const p=f.port();f.subscribe(p,'uc','user-context');f.subscribe(p,'aud','audience');await flush();p.send({op:'unsubscribe',id:'aud'});f.broker.dispose();assert.ok(f.sources.every(s=>s.closeRequested));assert.equal(f.logical(),0);assert.equal(p.closed,true);assert.equal(f.physical(),2);}],
 ];
 function logObservation(f,details){f.details=details;}
for(const[name,run]of scenarios)test(name,async t=>{const f=fixture();t.after(()=>f.cleanup());await run(f);});
