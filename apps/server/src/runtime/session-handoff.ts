import {invalidateCanonicalSessionCustody,sessionDeadline} from '../auth/local-auth.ts';
import {createHash,randomUUID} from 'node:crypto';
import type {Database} from '@lifestream/storage-sqlite';
import {createContractValidator} from '@lifestream/contracts';
import type {HandoffRequest,HandoffResponse} from '@lifestream/contracts/provider-messages';
import type {LocalContext} from '../auth/local-auth.ts';
import {ConversationHistory,type ConversationScope,type ConversationTransfer} from './conversation.ts';

import type {endpointRoute} from './session-context.ts';
export type HandoffScope={route?:ReturnType<typeof endpointRoute>;scope:ConversationScope;endpointId:string;revision:number;mode:'message'|'voiceCall';current:()=>boolean;dialogueCurrent:()=>boolean};
type UncertainMove={principal:string;assistant:string;from:string;to:string;conversation:string;
  previousDestination:string;key:string;inputDigest:string};
type Readiness='manual'|'following';
type FollowingCommit={transferId:string;policyDigest:string;evidenceDigest:string;current:()=>boolean};
type Ready={kind:Readiness;id:string;context:LocalContext;scope:HandoffScope;expires:number};
type Plan={id:string;context:LocalContext;source:HandoffScope;ready:Ready;dialogue:ConversationTransfer|undefined;request:HandoffRequest;expires:number};
const canonical=(value:unknown):string=>JSON.stringify(value&&typeof value==='object'?Array.isArray(value)?value.map(v=>JSON.parse(canonical(v))):Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,JSON.parse(canonical(v))])):value);
const digest=(value:unknown)=>createHash('sha256').update(canonical(value)).digest('hex');
const reference='https://lifestream.dev/contracts/runtime-api/1.0.0#/$defs/';
const validator=createContractValidator();
export class HandoffError extends Error {readonly status:number;constructor(status:number,message:string){super(message);this.status=status;}}
export const handoffLimits={readiness:32,plans:8,planBytes:524288,ttlMs:120000,receipts:1024} as const;

/** Local domain transition only. No capability grants, credentials, capture consent,
 * persistent transcript or physical-world identity are created by this service. */
export class AuthenticatedSessionHandoff {
 private timer:ReturnType<typeof setTimeout>|undefined;
 // Keep opaque IDs only. No audio can start from an indeterminate write
 // until an authorized refresh reads the durable outcome or the rollback.
 private readonly uncertain=new Map<string,UncertainMove>();
 audioBlocked(sessionId:string){return this.uncertain.has(sessionId);}
 private releaseMove(move:UncertainMove){
  for(const id of [move.from,move.to])if(this.uncertain.get(id)===move)this.uncertain.delete(id);
 }
 private reconcile(context:LocalContext,assistantId:string){
  const move=this.uncertain.get(context.sessionId);
  if(!move)return false;
  if(move.assistant!==assistantId||move.principal!==context.principalId||!this.authorized(context,assistantId))
   throw new HandoffError(403,'A private handoff review is required.');
  const known=this.database.transaction(tx=>{
   const receipt=tx.get<{response_json:string}>('SELECT response_json FROM session_handoff_records WHERE principal_id=? AND idempotency_key=? AND input_digest=?',move.principal,move.key,move.inputDigest);
   const session=(id:string)=>tx.get<{status:string;conversation_id:string}>('SELECT status,conversation_id FROM sessions WHERE id=?',id);
   const from=session(move.from),to=session(move.to);
   if(!from||!to)return false;
   if(receipt&&JSON.parse(receipt.response_json).status==='succeeded')
    return from.status==='ended'&&to.conversation_id===move.conversation;
   return from.status==='active'&&from.conversation_id===move.conversation&&
    to.status==='active'&&to.conversation_id===move.previousDestination;
  });
  if(!known)throw new HandoffError(503,'Playback is held until the handoff outcome is confirmed.');
  this.releaseMove(move);
  return true;
 }
 private readonly ready=new Map<string,Ready>();private readonly plans=new Map<string,Plan>();
 private readonly database:Database;private readonly history:ConversationHistory;private readonly environmentId:string;
 private readonly scope:(context:LocalContext,assistantId:string,relationshipId?:string)=>HandoffScope;
 private readonly authorized:(context:LocalContext,assistantId:string)=>boolean;private readonly busy:(sessionId:string)=>boolean;private readonly now:()=>number;
 constructor(input:{database:Database;history:ConversationHistory;environmentId:string;scope:AuthenticatedSessionHandoff['scope'];busy:AuthenticatedSessionHandoff['busy'];authorized:AuthenticatedSessionHandoff['authorized'];now?:()=>number}){this.authorized=input.authorized;this.database=input.database;this.history=input.history;this.environmentId=input.environmentId;this.scope=input.scope;this.busy=input.busy;this.now=input.now??Date.now;}
 close():void{clearTimeout(this.timer);this.timer=undefined;this.ready.clear();this.plans.clear();this.uncertain.clear();}
 private current(scope:HandoffScope):boolean{try{return !this.audioBlocked(scope.scope.sessionId)&&scope.current()&&!this.busy(scope.scope.sessionId);}catch{return false;}}
 private unused(sessionId:string):boolean{return !this.database.connection.prepare('SELECT 1 FROM session_handoff_usage WHERE session_id=?').get(sessionId);}
 prune():void{const now=this.now();for(const [id,r] of this.ready)if(r.expires<=now||!this.current(r.scope)||!this.unused(r.context.sessionId))this.ready.delete(id);for(const [id,p] of this.plans){if(p.expires+handoffLimits.ttlMs<=now){this.plans.delete(id);continue;}if(p.expires<=now||!this.current(p.source)||this.ready.get(p.ready.id)!==p.ready||!p.dialogue||!this.history.transferCurrent(p.dialogue))p.dialogue=undefined;}this.schedule();}
 private schedule():void{clearTimeout(this.timer);this.timer=undefined;const expiry=Math.min(Infinity,...[...this.ready.values()].map(r=>r.expires),...[...this.plans.values()].map(p=>p.dialogue?p.expires:p.expires+handoffLimits.ttlMs));if(Number.isFinite(expiry)){this.timer=setTimeout(()=>this.prune(),Math.max(1,expiry-this.now()));this.timer.unref();}}
 inspect(context:LocalContext,assistantId:string,relationshipId?:string){
  const ownershipReconciled=this.reconcile(context,assistantId);
  this.prune();const records=this.database.connection.prepare('SELECT response_json FROM session_handoff_records WHERE principal_id=? AND assistant_id=? ORDER BY occurred_at DESC LIMIT 20').all(context.principalId,assistantId) as Array<{response_json:string}>;
  if(this.database.connection.prepare("SELECT 1 FROM sessions WHERE id=? AND status!='active'").get(context.sessionId))return {ownershipReconciled,sessionId:context.sessionId,ended:true,endpointId:null,canReceive:false,ready:null,destinations:[],records:records.map(r=>JSON.parse(r.response_json) as HandoffResponse),grantsTransferred:false};
  const current=this.scope(context,assistantId,relationshipId),same=(r:Ready)=>r.context.principalId===context.principalId&&r.scope.scope.assistantId===assistantId&&r.scope.scope.relationshipId===current.scope.relationshipId;
  const destinations=[...this.ready.values()].filter(r=>r.kind==='manual'&&same(r)&&r.context.sessionId!==context.sessionId&&r.scope.endpointId!==current.endpointId).map(r=>({readinessId:r.id,sessionId:r.context.sessionId,endpointId:r.scope.endpointId,route:r.scope.route,expiresAt:new Date(r.expires).toISOString()}));
  const own=[...this.ready.values()].find(r=>r.kind==='manual'&&r.context.sessionId===context.sessionId&&same(r));
  return {ownershipReconciled,sessionId:context.sessionId,endpointId:current.endpointId,canReceive:this.unused(context.sessionId)&&this.current(current),ready:own?{readinessId:own.id,expiresAt:new Date(own.expires).toISOString()}:null,destinations,records:records.map(r=>JSON.parse(r.response_json) as HandoffResponse),scope:'betweenTurnsLinkedSession',dialogueRetention:'volatileOriginalExpiry',grantsTransferred:false};
 }
 receive(context:LocalContext,assistantId:string,relationshipId?:string,kind:Readiness='manual'){
  this.prune();const scope=this.scope(context,assistantId,relationshipId);
  if(!this.current(scope)||!this.unused(context.sessionId))throw new HandoffError(409,'Use a fresh unused sign-in, choose private disclosure and Only me, and close its microphone and output before marking it ready.');
  this.cancel(context);if(this.ready.size>=handoffLimits.readiness)throw new HandoffError(429,'Handoff readiness is full. Wait for an existing readiness to expire.');
  const id=randomUUID(),expires=Math.min(this.now()+handoffLimits.ttlMs,sessionDeadline(context.expiresAt));this.ready.set(id,{kind,id,context,scope,expires});this.schedule();return {readinessId:id,expiresAt:new Date(expires).toISOString()};
 }
 cancel(context:LocalContext):void{for(const [id,r] of this.ready)if(r.context.sessionId===context.sessionId&&r.context.principalId===context.principalId)this.ready.delete(id);this.prune();}
 mayReceive(scope:HandoffScope){
  return this.current(scope)&&this.unused(scope.scope.sessionId);
 }
 followingReady(id:string){
  const ready=this.ready.get(id);
  return ready?.kind==='following'&&this.now()<ready.expires&&this.current(ready.scope)&&this.unused(ready.context.sessionId);
 }
 followingCurrent(id:string){
  const plan=this.plans.get(id);
  return !!plan?.dialogue&&this.now()<plan.expires&&this.followingReady(plan.ready.id)&&
    this.current(plan.source)&&this.history.transferCurrent(plan.dialogue);
 }
 discardFollowing(id:string){
  if(this.plans.get(id)?.ready.kind==='following')this.plans.delete(id);
  this.schedule();
 }
 prepare(context:LocalContext,assistantId:string,relationshipId:string|undefined,destinationReadinessId:string,kind:Readiness='manual'){
  this.prune();const source=this.scope(context,assistantId,relationshipId),ready=this.ready.get(destinationReadinessId);
  if(!this.current(source)||!ready||ready.kind!==kind||ready.context.principalId!==context.principalId||ready.context.sessionId===context.sessionId||ready.scope.endpointId===source.endpointId||ready.scope.scope.assistantId!==assistantId||ready.scope.scope.relationshipId!==source.scope.relationshipId)throw new HandoffError(409,'The source or destination is no longer ready for this Assistant and relationship. Refresh both endpoints.');
  for(const [id,p] of this.plans)if(p.context.sessionId===context.sessionId)this.plans.delete(id);
  const dialogue=this.history.prepareTransfer(source.scope);
  if(this.plans.size>=handoffLimits.plans||[...this.plans.values()].reduce((n,p)=>n+Buffer.byteLength(p.dialogue?.content??''),Buffer.byteLength(dialogue.content))>handoffLimits.planBytes)throw new HandoffError(429,'Handoff review capacity is full. Wait for a review to expire.');
  const id=randomUUID(),expires=Math.min(ready.expires,this.now()+handoffLimits.ttlMs,sessionDeadline(context.expiresAt),dialogue.expiresAt);
  const contextBoundary={reference:'lifestream:handoff-review:'+id,sha256:digest([source.scope,source.route??null,ready.scope.route??null,dialogue.content]),mediaType:'application/json',schemaRef:'lifestream:volatile-conversation-boundary:1',byteLength:Buffer.byteLength(dialogue.content)};
  const request:HandoffRequest={schemaVersion:'1.0.0',requestId:randomUUID(),correlationId:randomUUID(),idempotencyKey:kind==='following'?id:randomUUID(),payload:{sessionId:context.sessionId,expectedRevision:source.revision,destinationEndpointId:ready.scope.endpointId,contextBoundary,reason:kind==='following'?{code:'reviewed_room_following',summary:'One reviewed move after a supported transition. Conversation only. No grant or capture consent transfers.'}:{code:'reviewed_between_turn_handoff',summary:'Continue bounded dialogue at the independently ready destination; end source conversation. No authority or capture consent transfers.'}}};
  this.plans.set(id,{id,context,source,ready,dialogue,request,expires});this.schedule();
  return {reviewId:id,request,expiresAt:new Date(expires).toISOString(),destinationSessionId:ready.context.sessionId,sourceRoute:source.route,destinationRoute:ready.scope.route,dialogueEntries:dialogue.entries,dialogueBytes:contextBoundary.byteLength,grantsTransferred:false,sourceEnds:true,retention:'Original volatile dialogue expiry is preserved. Restart does not restore the transcript.'};
 }
 execute(context:LocalContext,sessionId:string,body:unknown,move?:FollowingCommit):{status:number;body:HandoffResponse;replayed?:boolean}{
  if(!validator.validate(reference+'HandoffRequest',body).valid)throw new HandoffError(422,'A closed, reviewed HandoffRequest is required.');
  const request=body as HandoffRequest,inputDigest=digest(request);
  if(request.payload.sessionId!==sessionId||sessionId!==context.sessionId)throw new HandoffError(403,'Handoff must originate at the reviewed source sign-in.');
  const saved=this.database.connection.prepare('SELECT input_digest,response_json,assistant_id FROM session_handoff_records WHERE principal_id=? AND idempotency_key=?').get(context.principalId,request.idempotencyKey) as {input_digest:string;response_json:string;assistant_id:string}|undefined;
  if(saved){if(!this.authorized(context,saved.assistant_id))throw new HandoffError(403,'Current private administration scope is required to inspect this receipt.');if(saved.input_digest!==inputDigest)throw new HandoffError(409,'Handoff idempotency key conflicts with the recorded request.');const value=JSON.parse(saved.response_json) as HandoffResponse;return {status:value.status==='succeeded'?200:409,body:value,replayed:true};}
  const plan=[...this.plans.values()].find(p=>p.context.sessionId===context.sessionId&&p.context.principalId===context.principalId&&digest(p.request)===inputDigest);
  if(!plan)throw new HandoffError(409,'Review the current source boundary before committing a handoff.');
  if((plan.ready.kind==='following')!==!!move||move&&(move.transferId!==plan.id||
   ![move.policyDigest,move.evidenceDigest].every(v=>/^[a-f0-9]{64}$/.test(v))||!move.current()))
   throw new HandoffError(409,'The selected handoff authorization is unavailable.');
  if(!this.authorized(context,plan.source.scope.assistantId))throw new HandoffError(403,'Current private administration scope is required.');
  if(this.uncertain.size>=handoffLimits.receipts||this.audioBlocked(sessionId)||this.audioBlocked(plan.ready.context.sessionId))
   throw new HandoffError(503,'Refresh the pending handoff before starting a new transfer.');
  const count=this.database.connection.prepare('SELECT count(*) AS n FROM session_handoff_records').get() as {n:number};if(count.n>=handoffLimits.receipts)throw new HandoffError(507,'Handoff audit capacity is full. No session changed.');
  const occurredAt=new Date(this.now()).toISOString(),handoffId=move?.transferId??randomUUID();
  const save=(value:HandoffResponse)=>this.database.connection.prepare('INSERT INTO session_handoff_records VALUES(?,?,?,?,?,?,?,?,?)').run(handoffId,context.principalId,plan.source.scope.assistantId,sessionId,plan.ready.context.sessionId,request.idempotencyKey,inputDigest,JSON.stringify(value),occurredAt);
  try{
   this.prune();if(!plan.dialogue||this.plans.get(plan.id)!==plan||!this.current(plan.source)||!this.current(plan.ready.scope)||!this.unused(plan.ready.context.sessionId))throw Error('Handoff scope changed');
   const destinationScope={...plan.source.scope,sessionId:plan.ready.context.sessionId};
   let result:HandoffResponse|undefined;
   this.history.withTransfer(plan.dialogue,destinationScope,Math.min(plan.dialogue.expiresAt,sessionDeadline(plan.ready.context.expiresAt)),install=>this.database.transaction(tx=>{
    if(!this.current(plan.source)||!this.current(plan.ready.scope)||!this.unused(plan.ready.context.sessionId))throw Error('Handoff scope changed');
    if(move&&!move.current())throw Error('Following authority expired');
    invalidateCanonicalSessionCustody(this.database);tx.run("UPDATE sessions SET status='ended',revision=revision+1 WHERE id=? AND revision=? AND status='active'",sessionId,plan.source.revision);
    if(tx.get<{n:number}>('SELECT changes() AS n')?.n!==1)throw Error('Source revision changed');
    tx.run("UPDATE sessions SET conversation_id=?,revision=revision+1,interaction_id=? WHERE id=? AND revision=? AND status='active'",plan.source.scope.conversationId,randomUUID(),plan.ready.context.sessionId,plan.ready.scope.revision);
    if(tx.get<{n:number}>('SELECT changes() AS n')?.n!==1)throw Error('Destination revision changed');
    tx.run('INSERT OR IGNORE INTO session_handoff_usage VALUES(?,?)',plan.ready.context.sessionId,occurredAt);
    const destination=this.scope(plan.ready.context,plan.source.scope.assistantId,plan.source.scope.relationshipId??undefined);
    if(destination.endpointId!==plan.ready.scope.endpointId||destination.scope.conversationId!==plan.source.scope.conversationId||
        destination.mode!==plan.ready.scope.mode||digest(destination.route??null)!==digest(plan.ready.scope.route??null)||
        !this.current(destination)||move&&!move.current())throw Error('Destination changed before transfer');
    install(destination.dialogueCurrent);
    result={schemaVersion:'1.0.0',requestId:request.requestId,correlationId:request.correlationId,status:'succeeded',sourceRevision:{providerRef:'lifestream:local-session',revision:String(plan.source.revision+1),highWaterMark:handoffId},error:null,result:{handoffId,sourceSessionId:sessionId,destinationSession:{sessionId:destination.scope.sessionId,conversationId:destination.scope.conversationId,assistantId:destination.scope.assistantId,endpointId:destination.endpointId,environmentId:this.environmentId,revision:destination.revision,mode:destination.mode,state:'active',authorityContextRef:null,audioOwnerEndpointId:null,createdAt:occurredAt,endedAt:null},sourceEndpointId:plan.source.endpointId,destinationEndpointId:destination.endpointId,initiatorRef:context.principalId,authorization:{schemaVersion:'1.0.0',kind:'authenticatedSessionHandoff',disposition:'authorized',grantsTransferred:false,decisionId:randomUUID(),principalId:context.principalId,assistantId:destination.scope.assistantId,sourceSessionId:sessionId,destinationSessionId:destination.scope.sessionId,sourceEndpointId:plan.source.endpointId,destinationEndpointId:destination.endpointId,sourceReviewId:plan.id,destinationReadinessId:plan.ready.id,sourceRevision:plan.source.revision,destinationRevision:plan.ready.scope.revision,inputDigest,scopeDigest:digest([plan.source.scope,plan.ready.scope.scope,plan.source.revision,plan.ready.scope.revision,plan.source.route??null,plan.ready.scope.route??null,...(move?[move.transferId,move.policyDigest,move.evidenceDigest]:[])]),evaluatedAt:occurredAt},contextBoundary:request.payload.contextBoundary,redactedReferences:[],oldLeaseId:null,newLease:null,occurredAt,outcome:'completed',reason:request.payload.reason}};
    if(!validator.validate(reference+'HandoffResponse',result).valid)throw Error('Invalid handoff result');save(result);
    if(move&&!move.current())throw Error('Following reservation expired');
   }));
   this.plans.delete(plan.id);this.ready.delete(plan.ready.id);this.prune();return {status:200,body:result!};
  }catch{
   const move:UncertainMove={principal:context.principalId,assistant:plan.source.scope.assistantId,
    from:sessionId,to:plan.ready.context.sessionId,conversation:plan.source.scope.conversationId,
    previousDestination:plan.ready.scope.scope.conversationId,key:request.idempotencyKey,inputDigest};
   this.uncertain.set(move.from,move);this.uncertain.set(move.to,move);
   const committed=this.database.connection.prepare('SELECT response_json FROM session_handoff_records WHERE principal_id=? AND idempotency_key=? AND input_digest=?').get(context.principalId,request.idempotencyKey,inputDigest) as {response_json:string}|undefined;
   if(committed){const value=JSON.parse(committed.response_json) as HandoffResponse;this.releaseMove(move);return {status:value.status==='succeeded'?200:409,body:value};}
   const value:HandoffResponse={schemaVersion:'1.0.0',requestId:request.requestId,correlationId:request.correlationId,status:'failed',sourceRevision:null,result:null,error:{code:'handoff_not_committed',message:'The handoff was not committed. Refresh both endpoints and review again; the source session remains unchanged.',retryable:false,correlationId:request.correlationId,details:[]}};
   // If audit persistence itself fails, report an infrastructure failure, never a
   // durable outcome. The transaction and volatile-history rollback already ran.
   try{save(value);this.releaseMove(move);}catch{throw new HandoffError(503,'Handoff persistence could not be confirmed. Inspect receipts before retrying.');}finally{this.plans.delete(plan.id);}
   return {status:409,body:value};
  }
 }
}
