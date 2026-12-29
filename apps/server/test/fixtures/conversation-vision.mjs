import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {fixtureVisualProvider} from '@lifestream/runtime/perception/fixture';

// Synthetic input only. No device discovery, database fixtures or provider
// credentials. All camera commands use the normal authenticated routes.
export function cameraFixture(){
 const events=[],leases=new Map(),buffers=[];
 const source={resourceId:'exclusive-resource',bindingRef:'source-reference',label:'Sample camera',revision:1,
  deviceDigest:createHash('sha256').update('synthetic-canvas').digest('hex')};
 const control={permission:'granted',allowed:true,foreground:true,connected:true,drop:false,hold:null};
 const broker={
  resource:resourceId=>({resourceId,kind:'camera',health:control.connected?'healthy':'unavailable',permissionStatus:control.permission,capabilities:['capture']}),
  acquireLease(input){
   if([...leases.values()].some(l=>l.resourceId===input.resourceId&&l.status==='active'&&l.expiresAt>Date.now()))throw Error('busy');
   const lease={...input,leaseId:randomUUID(),fencingToken:randomUUID(),expiresAt:Date.now()+input.ttlMs,status:'active'};
   leases.set(lease.leaseId,lease);events.push('reserved');return structuredClone(lease);
  },
  lease:id=>structuredClone(leases.get(id)),
  assertLease(l,fence){
   const current=leases.get(l.leaseId);
   assert.equal(current.status,'active');assert.equal(fence,current.fencingToken);assert.ok(current.expiresAt>Date.now());
  },
  renewLease(input){
   const current=leases.get(input.leaseId);
   this.assertLease(current,input.fencingToken);current.expiresAt=Date.now()+input.ttlMs;events.push('renewed');return structuredClone(current);
  },
  releaseLease(input){
   const current=leases.get(input.leaseId);
   this.assertLease(current,input.fencingToken);current.status='released';events.push('released');
  }
 };
 const provider=fixtureVisualProvider(request=>{
  for(const frame of request.frames){
   assert.equal(createHash('sha256').update(frame.bytes).digest('hex'),frame.sha256);
   buffers.push(frame.bytes);
  }
  events.push('interpreted');
  return {requestId:request.requestId,status:'complete',reason:null,observations:[{observationId:randomUUID(),frameIds:[request.frames[0].frameId],appearance:'A generated shape.',inference:null,confidence:null,limitations:['Synthetic input test.']}]};
 });
 const config={broker,purpose:'conversation',selected:()=>source,priority:{sharedInference:false},
  policy:()=>({foregroundVisible:control.foreground,interpretationAllowed:control.allowed,remoteEgressAllowed:false}),
  provider:{...provider,healthy:()=>!control.drop,interpret:async(request,signal)=>{
   if(control.hold){control.hold.started.resolve();await control.hold.gate.promise;}
   return provider.interpret(request,signal);
  }}};
 return {server:{conversationVision:config,sessionEnvironmentId:randomUUID(),audiencePrivacy:{sourceIds:[]}},control,source,events,leases,buffers};
}

export function attributedCamera({manual=false}={}){
 const f=cameraFixture(),subjectRef=randomUUID(),eventFamily=randomUUID();
 const state={manual,allowed:true,authorized:true,head:'usable',hat:'notVisible',compare:true,policyRevision:1,zone:'America/Chicago'};
 const known=new Set();
 const model=f.server.conversationVision.provider;
 const interpret=model.interpret;
 model.interpret=async(request,signal)=>{
  const answer=await interpret(request,signal);
  if(answer.status!=='complete')return answer;
  const observationId=answer.observations[0].observationId;
  known.add(observationId);
  return {...answer,observations:[{...answer.observations[0],appearance:'The head is in view in this generated sample.',inference:'Unverified fixture inference.'}]};
 };
 f.server.visualAppearanceSchemaPlan='visual-appearance/1';
 f.server.conversationVision.subjectAuthority={
  policy:()=>state.allowed?{subjectRef,revision:state.policyRevision,calendarTimeZone:state.zone,compare:state.compare,allowConfirmation:true}:null,
  assessment:reference=>{
   if(!known.has(reference.observationId))return null;
   return {reference,sourceFamily:eventFamily,assessmentRef:'controlled:assessment',
    association:{kind:state.manual?'awaitingConfirmation':'verifiedBinding',basisRef:'controlled:association',subjectRef},
    visibility:state.head==='usable'?'inView':'partlyOccluded',headVisibility:state.head,hat:state.hat,reason:'appearanceContinuity'};
  },
  current:(reference,evidence)=>state.authorized&&known.has(reference.observationId)&&reference.observationId===evidence.reference.observationId
 };
 return {...f,subjectRef,state};
}
