import {createHash,randomUUID} from 'node:crypto';
import {isDeepStrictEqual as same} from 'node:util';
import type {VisualMemoryObservation,VisualTransformationConfidence} from '@lifestream/contracts/visual-memory';
import type {VisualAppearanceAssessment} from '@lifestream/storage-sqlite';
import type {VisualScope} from '@lifestream/runtime/perception/port';
import type {CurrentAppearance} from '@lifestream/runtime/visual-memory/comparison';
import type {AutomaticMemory,MemoryScope} from './automatic-memory.ts';
import type {VisualActor} from './visual-input.ts';
import type {VisualMemoryPublication,VisualMemorySelection} from './visual-memory-intake.ts';
import {prepareVisualHistory,type VisualHistorySelection} from './visual-history.ts';

/** Opaque association input. No prompt, appearance prose or account name
 * enters the independent subject authority. */
export type ObservationReference=Readonly<{
 scope:VisualScope;leaseId:string;requestId:string;sourceRevision:number;observationId:string;observationRevision:1;
 earliestMs:number;latestMs:number;sourceDigest:string;
}>;
type SubjectPolicy=Readonly<{
 subjectRef:string;revision:number;calendarTimeZone:string;compare:boolean;allowConfirmation:boolean;
}>;
export type ObservationAssessment=Readonly<{
 reference:ObservationReference;sourceFamily:string;assessmentRef:string;
 association:{kind:'verifiedBinding'|'awaitingConfirmation';subjectRef:string;basisRef:string};
 visibility:VisualMemoryObservation['visibility'];headVisibility:VisualAppearanceAssessment['headVisibility'];
 hat:VisualAppearanceAssessment['hat'];reason:VisualMemorySelection['reason'];
 transformationConfidence?:VisualTransformationConfidence;
}>;
export type SubjectAuthority=Readonly<{
 policy:(scope:VisualScope)=>SubjectPolicy|null;
 /** Only already prepared structured evidence for this exact observation. */
 assessment:(source:ObservationReference)=>ObservationAssessment|null;
 current:(source:ObservationReference,evidence:ObservationAssessment)=>boolean;
}>;
type Ports={
 memory:()=>AutomaticMemory;
 privateAllowed:(scope:VisualScope)=>boolean;
 idle:()=>boolean;
 now?:()=>number;
};
type Slot={
 owner:MemoryScope;publication:VisualMemoryPublication;policy:SubjectPolicy;assessment:ObservationAssessment;
 authority:()=>boolean;reviewId:string;confirmed:boolean;expires:number;timer?:ReturnType<typeof setTimeout>;
 history?:VisualHistorySelection;epoch?:number;
};
const id=(value:unknown):value is string=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/u.test(value);
const digest=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const matches=(actor:VisualActor,scope:VisualScope)=>actor.principalId===scope.principalId&&actor.assistantId===scope.assistantId&&actor.sessionId===scope.sessionId;
function reference(publication:VisualMemoryPublication,index:number):ObservationReference{
 const batch=publication.batch,observation=batch.observations[index]!;
 return Object.freeze({scope:Object.freeze({...batch.scope}),leaseId:batch.leaseId,requestId:batch.requestId,sourceRevision:batch.sequence,
  observationId:observation.observationId,observationRevision:1,earliestMs:batch.capturedAtEarliestMs,
  latestMs:batch.capturedAtLatestMs,sourceDigest:digest([batch.scope,batch.provider,batch.leaseId,batch.sequence,batch.requestId,observation])});
}
function assessed(source:ObservationReference,evidence:ObservationAssessment,policy:SubjectPolicy){
 const subject=evidence.association;
 if(!same(source,evidence.reference)||!id(evidence.assessmentRef)||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u.test(evidence.sourceFamily)||!id(subject?.basisRef)||
    !['verifiedBinding','awaitingConfirmation'].includes(subject.kind)||subject.subjectRef!==policy.subjectRef||
    subject.kind==='awaitingConfirmation'&&!policy.allowConfirmation)return false;
 if(!['inView','partlyOccluded','outOfView','uncertain'].includes(evidence.visibility)||
    !['usable','occluded','outOfFrame','unknown'].includes(evidence.headVisibility)||
    !['present','notVisible','unknown'].includes(evidence.hat)||
    !['meaningfulEvent','meaningfulChange','conversationRelevance','appearanceContinuity'].includes(evidence.reason))return false;
 if(evidence.headVisibility==='usable'?evidence.visibility!=='inView':evidence.hat!=='unknown')return false;
 const estimate=evidence.transformationConfidence;
 return !estimate||Number.isFinite(estimate.value)&&estimate.value>=0&&estimate.value<=1&&
  id(estimate.policyRef)&&typeof estimate.basis==='string'&&!!estimate.basis.trim()&&Buffer.byteLength(estimate.basis)<=512;
}

/** Only the latest pending observation per session can be confirmed. Raw
 * media never enters the owner, and all pending state ends with the lease. */
export class VisualAttribution{
 private readonly slots=new Map<string,Slot>();
 private readonly now:()=>number;
 private readonly ports:Ports;
 private readonly subject:SubjectAuthority;
 constructor(subject:SubjectAuthority,ports:Ports){
  if(!subject||![subject.policy,subject.assessment,subject.current].every(f=>typeof f==='function'))throw Error('Incomplete visual subject authority');
  this.subject=subject;this.ports=ports;this.now=ports.now??Date.now;
 }
 private current(slot:Slot){
  try{
   const ref=slot.assessment.reference;
   return this.slots.get(ref.scope.sessionId)===slot&&this.now()<slot.expires&&slot.authority()&&slot.publication.isCurrent();
  }catch{return false;}
 }
 private retire(slot:Slot){
  const key=slot.assessment.reference.scope.sessionId;
  if(this.slots.get(key)===slot)this.slots.delete(key);
  clearTimeout(slot.timer);
 }
 invalidate(sessionId:string){const slot=this.slots.get(sessionId);if(slot)this.retire(slot);}
 clear(){for(const slot of this.slots.values())this.retire(slot);}
 publish(publication:VisualMemoryPublication){
  const {batch}=publication,scope=batch.scope;
  this.invalidate(scope.sessionId);
  if(!scope.relationshipId||this.slots.size>=4)return;
  const owner={principalId:scope.principalId,assistantId:scope.assistantId,relationshipId:scope.relationshipId};
  try{
   const memory=this.ports.memory(),consent=memory.visualProcessing(owner);
   if(!consent||!publication.isCurrent()||!this.ports.privateAllowed(scope))return;
   const policy=structuredClone(this.subject.policy(scope));
   if(!policy||!id(policy.subjectRef)||!Number.isSafeInteger(policy.revision)||policy.revision<1||
      typeof policy.compare!=='boolean'||typeof policy.allowConfirmation!=='boolean'||
      typeof policy.calendarTimeZone!=='string'||!policy.calendarTimeZone||policy.calendarTimeZone.length>100)return;
   for(let i=0;i<batch.observations.length;i++){
    const source=reference(publication,i),assessment=structuredClone(this.subject.assessment(source));
    if(!assessment||!assessed(source,assessment,policy))continue;
    const first=this.now(),expires=Math.min(publication.freshUntilMs,source.earliestMs+6000);
    if(!Number.isSafeInteger(first)||!Number.isSafeInteger(expires)||first<source.earliestMs||first>=expires)return;
    let last=first,retired=false,checking=false;
    const deadline=performance.now()+expires-first;
    const authority=()=>{
     if(retired||checking){retired=true;return false;}
     checking=true;
     try{
      const time=this.now();
      if(!Number.isFinite(time)||time<last||time>=expires||performance.now()>=deadline||memory!==this.ports.memory()||
         !this.ports.privateAllowed(scope)||!same(consent,memory.visualProcessing(owner))||
         !same(policy,this.subject.policy(scope))||this.subject.current(source,structuredClone(assessment))!==true||
         !same(consent,memory.visualProcessing(owner))||!this.ports.privateAllowed(scope)||
         this.now()>=expires||performance.now()>=deadline)retired=true;
      last=time;return !retired;
     }catch{retired=true;return false;}finally{checking=false;}
    };
    if(!authority()||!publication.isCurrent())return;
    const slot:Slot={owner,publication,policy,assessment,authority,expires,reviewId:randomUUID(),confirmed:false};
    this.slots.set(scope.sessionId,slot);
    if(assessment.association.kind==='verifiedBinding'&&!this.confirm(slot))return;
    this.schedule(slot,1);
    return;
   }
  }catch{this.invalidate(scope.sessionId);}
 }
 private schedule(slot:Slot,wait:number){
  clearTimeout(slot.timer);
  if(this.slots.get(slot.assessment.reference.scope.sessionId)!==slot)return;
  slot.timer=setTimeout(()=>{
   try{
    if(!this.current(slot)){this.retire(slot);return;}
    if(this.ports.idle())this.refresh(slot);
    this.schedule(slot,Math.min(250,Math.max(1,slot.expires-this.now())));
   }catch{this.retire(slot);}
  },wait);
  slot.timer.unref();
 }
 supportsReview(scope:VisualScope){
  try{
   if(!scope.relationshipId||!this.ports.privateAllowed(scope))return false;
   const owner={principalId:scope.principalId,assistantId:scope.assistantId,relationshipId:scope.relationshipId};
   return !!this.ports.memory().visualProcessing(owner)&&this.subject.policy(scope)?.allowConfirmation===true&&this.ports.privateAllowed(scope);
  }catch{return false;}
 }
 review(actor:VisualActor){
  const slot=this.slots.get(actor.sessionId);
  if(!slot||!matches(actor,slot.assessment.reference.scope)||slot.confirmed||!this.current(slot))return null;
  const source=slot.assessment.reference;
  const observed=slot.publication.batch.observations.find(o=>o.observationId===source.observationId);
  if(!observed||!this.ports.memory().visualReviewAllowed(slot.owner,observed.appearance)||!this.current(slot))return null;
  return {reviewId:slot.reviewId,observationId:source.observationId,sourceRevision:source.sourceRevision,
   capturedAt:new Date(source.earliestMs).toISOString(),expiresAt:new Date(slot.expires).toISOString(),description:observed.appearance};
 }
 confirmSubject(actor:VisualActor,request:{reviewId:string;observationId:string;sourceRevision:number}){
  const slot=this.slots.get(actor.sessionId),review=this.review(actor);
  if(!slot||!review||slot.confirmed||slot.assessment.association.kind!=='awaitingConfirmation'||
   request.reviewId!==review.reviewId||request.observationId!==review.observationId||request.sourceRevision!==review.sourceRevision||!this.current(slot))return false;
  if(!this.confirm(slot))return false;
  this.schedule(slot,1);return true;
 }
 private confirm(slot:Slot){
  if(slot.confirmed||!this.current(slot))return false;
  const e=slot.assessment,ref=e.reference,verified=e.association.kind==='verifiedBinding';
  slot.confirmed=true;
  const basisRefs=[e.association.basisRef,e.assessmentRef];
  if(!verified)basisRefs.push('confirmed:'+slot.reviewId);
  const selection:VisualMemorySelection={
   reason:e.reason,independenceKey:e.sourceFamily,
   ...(e.transformationConfidence?{transformationConfidence:structuredClone(e.transformationConfidence)}:{}),
   appearance:{observationId:ref.observationId,observationRevision:ref.observationRevision,headVisibility:e.headVisibility,hat:e.hat},
   observations:[{observationId:ref.observationId,visibility:e.visibility,subject:{subjectRef:slot.policy.subjectRef,
    binding:verified?'authenticatedParticipant':'userConfirmed',basisRefs,limitations:['Association applies only to the selected observation.']}}]};
  const admission=this.ports.memory().queueVisualPublication({...slot.publication,isCurrent:()=>this.current(slot)},selection);
  if(admission.state!=='queued'||!this.current(slot)){this.retire(slot);return false;}
  return true;
 }
 private refresh(slot:Slot){
  const e=slot.assessment,ref=e.reference;
  if(!slot.confirmed||!slot.policy.compare||e.hat!=='notVisible'||e.headVisibility!=='usable')return;
  const memory=this.ports.memory(),epoch=memory.visualAppearanceEpoch(slot.owner);
  if(epoch===null||epoch===slot.epoch)return;
  slot.epoch=epoch;
  const current:CurrentAppearance={scope:{...slot.owner,subjectRef:slot.policy.subjectRef},sourceFamily:e.sourceFamily,sessionId:ref.scope.sessionId,
   capturedAtMs:ref.earliestMs,attribution:e.association.kind==='verifiedBinding'?'verifiedBinding':'userConfirmed',
   headVisibility:e.headVisibility,hat:e.hat,limitations:['Current sampled view only.'],observationId:ref.observationId,freshUntilMs:slot.expires};
  const history=prepareVisualHistory(memory,slot.owner,current,slot.policy.calendarTimeZone,slot.authority,this.now);
  if(history&&this.current(slot))slot.history=history;
  else delete slot.history;
 }
 /** Foreground reads never construct a history window or await a provider. */
 select(scope:VisualScope,leaseId:string){
  const slot=this.slots.get(scope.sessionId);
  if(!slot||!slot.history||!same(scope,slot.assessment.reference.scope)||leaseId!==slot.assessment.reference.leaseId||
    !this.current(slot)||!slot.history.current())return null;
  return slot.history.result;
 }
}
