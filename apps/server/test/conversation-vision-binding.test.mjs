import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {UnderstandingWorkCoordinator} from '@lifestream/runtime/understanding/coordinator';
import {fixtureVisualProvider} from '@lifestream/runtime/perception/fixture';
import {VisualInputHost} from '../src/runtime/visual-input.ts';
import {bindConversationVision} from '../src/runtime/conversation-vision-binding.ts';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4//8/AwAI/AL+5gz/qwAAAABJRU5ErkJggg==','base64');
function fixture(t){
 let mono=5000;
 const now=()=>Date.UTC(2026,8,1)+mono;
 const leases=new Map(),events=[],control={permission:'granted',connected:true,allowed:true,visible:true,remote:false,failRenew:false,busy:false};
 const broker={
  resource:resourceId=>({resourceId,kind:'camera',health:control.connected?'healthy':'lost',permissionStatus:control.permission,capabilities:['capture']}),
  acquireLease(input){
   if(control.busy||[...leases.values()].some(l=>l.resourceId===input.resourceId&&l.status==='active'))throw Error('busy');
   const lease={...input,leaseId:randomUUID(),fencingToken:randomUUID(),expiresAt:now()+input.ttlMs,status:'active'};
   leases.set(lease.leaseId,lease);events.push('acquire');return structuredClone(lease);
  },
  lease:id=>structuredClone(leases.get(id)),
  assertLease(l,fence){
   const current=leases.get(l.leaseId);
   assert.equal(current.status,'active');assert.equal(fence,current.fencingToken);assert.ok(current.expiresAt>now());
  },
  renewLease(input){
   if(control.failRenew)throw Error('denied');
   const current=leases.get(input.leaseId);
   this.assertLease(current,input.fencingToken);current.expiresAt=now()+input.ttlMs;events.push('renew');return structuredClone(current);
  },
  releaseLease(input){
   const current=leases.get(input.leaseId);
   this.assertLease(current,input.fencingToken);current.status='released';events.push('release');
  }
 };
 const actor={principalId:randomUUID(),assistantId:randomUUID(),sessionId:randomUUID()};
 const base={relationshipId:null,conversationId:randomUUID(),endpointId:randomUUID(),environmentId:randomUUID(),sessionRevision:1,scopeGeneration:2,audienceRevision:1};
 const source={resourceId:'resource-a',bindingRef:'opaque-ref',deviceDigest:'c'.repeat(64),label:'Test source',revision:1};
 const coordinator=new UnderstandingWorkCoordinator({now,pressureAllowsWork:()=>true});
 const provider=fixtureVisualProvider(request=>{
  events.push('provider');
  return {requestId:request.requestId,status:'complete',observations:[{observationId:randomUUID(),frameIds:[request.frames[0].frameId],appearance:'Synthetic fixture',inference:null,confidence:null,limitations:['synthetic']}],reason:null};
 });
 const config={broker,provider,purpose:'conversation',priority:{sharedInference:false},
  selected:()=>source,policy:()=>({interpretationAllowed:control.allowed,foregroundVisible:control.visible,remoteEgressAllowed:control.remote})};
 const start=()=>{
  const options=bindConversationVision(config,{scopeFor:who=>({...who,...base}),run:work=>coordinator.run(work),idle:()=>coordinator.isIdle(),monotonicMs:()=>mono,utcMs:now});
  const visual=new VisualInputHost(options);
  t.after(()=>visual.close());
  const offer=()=>visual.browserOffer(actor,['1.0.0']);
  const command=(action='enable',prior=offer())=>{
   mono+=5;
   const input={action,expectedRevision:prior.capabilities.camera.revision,idempotencyKey:randomUUID(),
    ...(action==='renew'?{leaseId:prior.capabilities.camera.leaseId}:{}),challengeId:prior.capabilities.negotiation.challenge.id,
    endpointClockId:'test-browser',endpointReceivedMonotonicMs:mono};
   return {input,run:()=>visual.camera(actor,input)};
  };
  const stop=camera=>visual.camera(actor,{action:'stop',expectedRevision:0,idempotencyKey:randomUUID(),leaseId:camera.leaseId});
  const batch=(camera,sequence=0)=>{
   const frameId=randomUUID();
   return visual.batch(actor,{leaseId:camera.leaseId,endpointClockId:'test-browser',correlationId:randomUUID(),frames:[{
    frameId,sequence,capturedMonotonicMs:mono,clockMappingId:camera.clockMappingId,mediaType:'image/png',sha256:createHash('sha256').update(png).digest('hex')
   }]},new Map([[frameId,png]]));
  };
  return {visual,offer,command,stop,batch};
 };
 return {config,broker,base,actor,events,leases,control,source,start,coordinator,advance:ms=>mono+=ms};
}
test('checking camera does not acquire it, exact grants adopt one resource and clock renewal changes epoch',async t=>{
 const f=fixture(t),v=f.start(),offer=v.offer();
 assert.equal(offer.source.label,'Test source');
 assert.equal(offer.source.deviceDigest,f.source.deviceDigest);
 assert.equal(JSON.stringify(offer).includes('resource-a'),false);
 assert.deepEqual(f.events,[]);
 const enable=v.command(),first=enable.run();
 assert.equal(first.captureActive,true);assert.equal(first.activeForSession,false);
 assert.deepEqual(enable.run(),first);
 assert.deepEqual(f.events,['acquire']);
 assert.equal((await v.batch(first)).result.status,'complete');
 f.advance(20000);
 const next=v.command('renew').run();
 assert.equal(next.leaseId,first.leaseId);
 assert.notEqual(next.clockMappingId,first.clockMappingId);
 assert.equal(next.currentObservationUsable,false);
 assert.equal((await v.batch(next,1)).result.status,'complete');
 v.stop(first);v.stop(next);
 assert.deepEqual(f.events,['acquire','provider','renew','provider','release']);
 const successor=v.command().run();
 assert.throws(()=>enable.run(),/stale_lease/);
 assert.equal(v.stop(first).leaseId,successor.leaseId);
 v.visual.close();
 assert.deepEqual(f.events.slice(-2),['acquire','release']);
});
for(const reason of ['busy','permission','interpretation','hidden','remote'])test('unavailable admission never borrows a resource for '+reason,t=>{
 const f=fixture(t);
 if(reason==='remote')f.config.provider={...f.config.provider,dataEgressClass:'configuredRemote'};
 const v=f.start(),attempt=v.command();
 if(reason==='busy')f.control.busy=true;
 if(reason==='permission')f.control.permission='denied';
 if(reason==='interpretation')f.control.allowed=false;
 if(reason==='hidden')f.control.visible=false;
 assert.throws(attempt.run);
 assert.deepEqual(f.events,[]);
 assert.equal(v.visual.state(f.actor).captureActive,false);
});
for(const reason of ['source','revoke','hidden','expiry','renew','session','shutdown'])test('the exact acquired resource retires on '+reason,t=>{
 const f=fixture(t),v=f.start(),first=v.command().run();
 if(reason==='source')f.source.revision++;
 if(reason==='revoke')f.control.permission='denied';
 if(reason==='hidden')f.control.visible=false;
 if(reason==='expiry')f.advance(60001);
 if(reason==='renew'){f.control.failRenew=true;assert.throws(()=>v.command('renew').run());}
 if(reason==='session')f.base.sessionRevision++;
 if(reason==='shutdown')v.visual.close();
 assert.equal(v.visual.state(f.actor).captureActive,false);
 assert.equal(f.events.filter(e=>e==='release').length,reason==='expiry'?0:1);
 assert.equal(v.stop(first).captureActive,false);
 assert.ok(!f.events.includes('provider'));
});
test('a failed challenge releases the new reservation before a different session can acquire',t=>{
 const f=fixture(t),v=f.start(),offer=v.offer();
 f.source.revision++;
 assert.throws(()=>v.command('enable',offer).run());
 assert.deepEqual(f.events,['acquire','release']);
 const second=v.command().run();
 assert.equal(second.captureActive,true);v.stop(second);
});
test('the existing foreground owner and shared inference bounds control access to the provider',async t=>{
 const f=fixture(t);f.config.priority={sharedInference:true,providerPreemptionBoundMs:11,providerSlotReleaseBoundMs:100};
 const v=f.start(),camera=v.command().run();
 const release=f.coordinator.foregroundStarted();
 try{await assert.rejects(v.batch(camera),/foreground_priority/);}finally{release();}
 f.advance(1100);
 const reply=await v.batch(camera,1);
 assert.notEqual(reply.result.status,'complete');
 assert.ok(!f.events.includes('provider'));
});
