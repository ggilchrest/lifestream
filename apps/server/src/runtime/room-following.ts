import {performance} from 'node:perf_hooks';
import type {LocalContext} from '../auth/local-auth.ts';
import type {SessionHandoffService} from '@lifestream/runtime/endpoints/handoff';
import {AuthenticatedSessionHandoff,HandoffError,type HandoffScope} from './session-handoff.ts';
import {RoomDwell} from './room-policy.ts';
import {roomReader,resolveRoom,fingerprint,type RoomDeployment,type RoomBinding,type RoomOwner,type RoomReader} from './room-location.ts';

type View={context:LocalContext;owner:RoomOwner;binding:RoomBinding;session:HandoffScope;aliveUntil:number};
type Receiver=View & {readinessId:string;expiresAt:string};
type Review=ReturnType<AuthenticatedSessionHandoff['prepare']>;
type Transfer={
 origin:View;receiver:Receiver;review:Review;policyDigest:string;stop:AbortController;
 stage:'review'|ReturnType<RoomDwell['observe']>;timer?:NodeJS.Timeout;reader?:RoomReader;
 dwell:RoomDwell;started:number;monotonic:number;
};
type Host={deployment:RoomDeployment;handoff:AuthenticatedSessionHandoff;audio:SessionHandoffService;
 scope:(context:LocalContext,assistantId:string,relationshipId?:string)=>HandoffScope;
 permit:(context:LocalContext,assistantId:string)=>boolean;changed:()=>void};
const grace=6000;
const denied=()=>new HandoffError(409,'Room following is unavailable or a selection changed. Refresh both endpoints.');
const currentTime=()=>Date.now();
const same=(a:View,b:View)=>a.owner.principalId===b.owner.principalId&&a.owner.assistantId===b.owner.assistantId&&
 a.session.scope.relationshipId===b.session.scope.relationshipId&&a.binding.externalEntityId===b.binding.externalEntityId&&
 a.binding.siteRef===b.binding.siteRef&&a.binding.sourceRef===b.binding.sourceRef&&a.binding.revision===b.binding.revision;
const pair=(a:View,b:View)=>same(a,b)&&a.owner.sessionId!==b.owner.sessionId&&a.owner.endpointId!==b.owner.endpointId&&
 a.binding.spaceRef!==b.binding.spaceRef;
const sameSession=(a:View,b:View)=>same(a,b)&&a.owner.sessionId===b.owner.sessionId&&a.owner.endpointId===b.owner.endpointId&&
 a.context.contextRef===b.context.contextRef;
const receipt=(v:Receiver)=>({readinessId:v.readinessId,endpointId:v.owner.endpointId,label:v.binding.label,expiresAt:v.expiresAt});

// One short-lived, explicitly approved transfer between idle signed-in sessions.
// Neither room is a credential. The receiver and origin renew independently.
export class RoomFollowing {
 readonly #host:Host;
 readonly #receivers=new Map<string,Receiver>();
 readonly #plans=new Map<string,Transfer>();
 readonly #retiring=new Set<Promise<void>>();
 readonly #cooldown=new Map<string,number>();
 #timer?:NodeJS.Timeout;
 #closed=false;
 constructor(host:Host){this.#host=host;}
 #view(context:LocalContext,assistantId:string,relationshipId?:string):View|null{
  if(this.#closed||!this.#host.permit(context,assistantId))return null;
  const session=this.#host.scope(context,assistantId,relationshipId);
  const owner={principalId:context.principalId,sessionId:context.sessionId,endpointId:session.endpointId,assistantId};
  const binding=resolveRoom(this.#host.deployment,owner);
  return binding?{context,owner,binding,session,aliveUntil:currentTime()+grace}:null;
 }
 #bound(view:View){
  return !this.#closed&&currentTime()<view.aliveUntil&&
   fingerprint(resolveRoom(this.#host.deployment,view.owner))===fingerprint(view.binding);
 }
 #usable(view:View){
  try{return this.#bound(view)&&this.#host.permit(view.context,view.owner.assistantId)&&view.session.current();}
  catch{return false;}
 }
 #fresh(plan:Transfer){
  const {origin,receiver,review}=plan;
  return !plan.stop.signal.aborted&&this.#plans.get(review.reviewId)===plan&&
    this.#receivers.get(receiver.readinessId)===receiver&&this.#usable(origin)&&this.#usable(receiver)&&
    Math.abs((currentTime()-plan.started)-(performance.now()-plan.monotonic))<500&&
    this.#host.handoff.followingCurrent(review.reviewId);
 }
 #finish(plan:Transfer){
  if(this.#plans.get(plan.review.reviewId)!==plan)return;
  this.#plans.delete(plan.review.reviewId);
  clearTimeout(plan.timer);plan.stop.abort();
  this.#host.handoff.discardFollowing(plan.review.reviewId);
  if(plan.reader){
   const pending=plan.reader.close().catch(()=>{}).finally(()=>this.#retiring.delete(pending));
   this.#retiring.add(pending);
  }
 }
 #drop(receiver:Receiver){
  this.#receivers.delete(receiver.readinessId);
  for(const plan of this.#plans.values())if(plan.receiver===receiver)this.#finish(plan);
  if(this.#host.handoff.followingReady(receiver.readinessId))this.#host.handoff.cancel(receiver.context);
 }
 withdraw(sessionId:string,leaseId?:string){
  for(const plan of this.#plans.values())if(plan.origin.owner.sessionId===sessionId&&(!leaseId||plan.review.reviewId===leaseId))this.#finish(plan);
  for(const receiver of this.#receivers.values())if(receiver.owner.sessionId===sessionId&&(!leaseId||receiver.readinessId===leaseId))this.#drop(receiver);
 }
 prune(){
  for(const receiver of this.#receivers.values())
   if(!this.#usable(receiver)||!this.#host.handoff.followingReady(receiver.readinessId))this.#drop(receiver);
  for(const plan of this.#plans.values())if(!this.#fresh(plan))this.#finish(plan);
  for(const [id,deadline]of this.#cooldown)if(currentTime()>=deadline)this.#cooldown.delete(id);
  if(!this.#receivers.size&&!this.#plans.size)clearInterval(this.#timer);
 }
 async close(){
  this.#closed=true;clearInterval(this.#timer);
  for(const plan of this.#plans.values())this.#finish(plan);
  for(const receiver of this.#receivers.values())this.#drop(receiver);
  await Promise.allSettled([...this.#retiring]);
 }
 perform(context:LocalContext,assistantId:string,relationshipId:string|undefined,operation:string,ref?:string){
  this.prune();
  if(operation==='withdraw'){this.withdraw(context.sessionId,ref);return {enabled:false,withdrawn:true};}
  const origin=this.#view(context,assistantId,relationshipId);
  if(!origin){
   if(operation==='status')return {available:false,enabled:false};
   throw denied();
  }
  const {deployment,handoff}=this.#host;
  const own=()=>[...this.#receivers.values()].find(v=>sameSession(origin,v));
  const active=()=>[...this.#plans.values()].find(p=>sameSession(origin,p.origin));
  if(operation==='receive'){
   if(active())throw denied();
   this.withdraw(context.sessionId);
   const ready=handoff.receive(context,assistantId,relationshipId,'following');
   this.#receivers.set(ready.readinessId,{...origin,...ready});
   clearInterval(this.#timer);
   this.#timer=setInterval(()=>this.prune(),500);this.#timer.unref();
  }else if(operation==='review'){
   const receiver=this.#receivers.get(ref!);
   if(!receiver||!pair(origin,receiver)||own()||active()||this.#cooldown.has(context.principalId)||
     [...this.#plans.values()].some(p=>p.receiver===receiver||p.origin.owner.principalId===context.principalId))
    throw denied();
   const review=handoff.prepare(context,assistantId,relationshipId,receiver.readinessId,'following');
   const policyDigest=fingerprint([review.reviewId,review.request.payload.contextBoundary.sha256,
    origin.binding,receiver.binding,origin.session.revision,receiver.session.revision,deployment.rules]);
   this.#plans.set(review.reviewId,{origin,receiver,review,policyDigest,stage:'review',stop:new AbortController(),
    started:currentTime(),monotonic:performance.now(),
    dwell:new RoomDwell(deployment.rules,origin.binding.spaceRef,receiver.binding.spaceRef)});
  }else if(operation==='enable'){
   const plan=active();
   if(!plan||!ref||plan.review.reviewId!==ref||plan.stage!=='review'||!this.#fresh(plan))throw denied();
   plan.origin.aliveUntil=origin.aliveUntil;
   plan.stage='awaitingSource';
   plan.reader=roomReader(deployment,origin.binding,{assistantRef:assistantId,endpointRef:origin.owner.endpointId,
    participantRefs:[context.principalId],audienceRef:'private.'+plan.policyDigest},()=>this.#fresh(plan));
   void this.#tick(plan);
  }else if(operation==='keep'){
   const pending=active(),receiver=own();
   if(receiver&&receiver.readinessId===ref)receiver.aliveUntil=origin.aliveUntil;
   else if(pending&&pending.review.reviewId===ref)pending.origin.aliveUntil=origin.aliveUntil;
   else throw denied();
  }else if(operation!=='status')throw denied();
  const plan=active(),receiver=own();
  return {available:true,person:origin.binding.personLabel,label:origin.binding.label,rules:{...deployment.rules},
   enabled:!!plan&&plan.stage!=='review',stage:plan?.stage??'off',
   cooldownUntil:this.#cooldown.get(context.principalId)??null,
   canReceive:handoff.mayReceive(origin.session),receiving:receiver?receipt(receiver):null,
   destinations:[...this.#receivers.values()].filter(v=>pair(origin,v)).map(receipt),
   review:plan?{transferId:plan.review.reviewId,expiresAt:plan.review.expiresAt,destination:receipt(plan.receiver),
     dialogueEntries:plan.review.dialogueEntries,dialogueBytes:plan.review.dialogueBytes,sourceEnds:true,grantsTransferred:false,
     sourceRevision:plan.origin.session.revision,destinationRevision:plan.receiver.session.revision}:null};
 }
 async #sample(plan:Transfer,requery:boolean){
  const timeout=AbortSignal.timeout(Math.min(3000,Math.max(1000,this.#host.deployment.rules.pollMs*3)));
  const signal=AbortSignal.any([plan.stop.signal,timeout]);
  if(signal.aborted)throw denied();
  let abort!:()=>void;
  const lost=new Promise<never>((_,reject)=>{abort=()=>reject(denied());signal.addEventListener('abort',abort,{once:true});});
  try{return await Promise.race([lost,plan.reader!.sample(requery,signal)]);}
  finally{signal.removeEventListener('abort',abort);}
 }
 async #tick(plan:Transfer){
  try{
   if(!this.#fresh(plan))throw denied();
   const nextPoll=performance.now()+this.#host.deployment.rules.pollMs;
   const sample=await this.#sample(plan,false);
   if(!this.#fresh(plan))throw denied();
   plan.stage=plan.dwell.observe(sample,currentTime());
   if(plan.stage==='ready'){
    await this.#move(plan);
    this.#finish(plan);return;
   }
   // Time spent reading the source already counts toward this interval.
   // Keep a single in-flight read. After an overrun schedule at most one
   // new poll, never synthetic observations for missed intervals. Dwell
   // still uses the actual observation times and rejects real gaps.
   const delay=Math.max(1,Math.ceil(nextPoll-performance.now()));
   plan.timer=setTimeout(()=>void this.#tick(plan),delay);
   plan.timer.unref();
  }catch{this.#finish(plan);}
 }
 async #move(plan:Transfer){
  const {deployment,handoff,audio}=this.#host;
  const {origin,receiver,review,policyDigest}=plan;
  const transferId=review.reviewId;
  if(!this.#fresh(plan))throw denied();
  const reservation=deployment.reserve({transferId,source:{...origin.owner},destination:{...receiver.owner},revision:origin.binding.revision});
  if(!reservation)throw denied();
  let submitted=false;
  try{
   if(!reservation.current()||!this.#fresh(plan))throw denied();
   const verified=await this.#sample(plan,true);
   if(!this.#fresh(plan)||!verified||!plan.dwell.confirms(verified,currentTime())||!reservation.current())throw denied();
   const fenced=audio.fenceIdlePair(origin.owner.sessionId,receiver.owner.sessionId);
   if(!fenced)throw denied();
   // Scope, dialogue, caller and both revisions are checked by the existing
   // handoff transaction. The external reservation stays silent through it.
   const current=()=>fenced()&&!plan.stop.signal.aborted&&this.#bound(origin)&&this.#bound(receiver)&&
    currentTime()<Date.parse(review.expiresAt)&&plan.dwell.confirms(verified,currentTime())&&reservation.current()===true;
   if(!current())throw denied();
   submitted=true;
   const result=handoff.execute(origin.context,origin.owner.sessionId,review.request,
    {transferId,policyDigest,evidenceDigest:verified.basisDigest,current});
   if(result.status===200)this.#cooldown.set(origin.owner.principalId,currentTime()+deployment.rules.cooldownMs);
  }finally{
   try{reservation.release();}finally{
    if(submitted){this.#finish(plan);this.#drop(receiver);this.#host.changed();}
   }
  }
 }
}
