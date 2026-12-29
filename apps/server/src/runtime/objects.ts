import type {Database,MemoryRepository} from '@lifestream/storage-sqlite';
import {preAdmissionChange,PwceObjectClient,PwceTransportError,type PwceObjectSession,type PwceObjectIdentity,type PwceObjectOptions,
 type ObjectReview,type ObjectEffect,type ObjectStatus} from '@lifestream/providers-pwce';
import {AuthenticationError} from '../auth/local-auth.ts';
import {ObjectApprovals,assertObjectOwner,digest,summary,type ObjectOwner} from './object-approval.ts';
import {dispatchHeld} from '../admin/recovery-hold.ts';
import {ObjectMemory} from './object-memory.ts';

export type PrivateObjectOwner=ObjectOwner & {identity:PwceObjectIdentity};
type Session={client:PwceObjectSession;reviews:Map<string,ObjectReview>};
type Request=Record<string,unknown>;
const invalid=():never=>{throw new AuthenticationError(422,'invalid_object_request');};
const changed=():never=>{throw new AuthenticationError(409,'object_review_changed');};
function exact(body:Request,fields:string[]){
 if(Object.keys(body).some(name=>name!=='operation'&&!fields.includes(name)))invalid();
}
function id(value:unknown){
 return typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value)?value:invalid();
}
function note(value:unknown):string|undefined{
 if(value===undefined)return undefined;
 if(typeof value!=='string'||!value.trim()||value!==value.trim()||value.length>240||
   /[\u0000-\u001f]|\b(?:password|api[ _-]?key|access[ _-]?token|passphrase)\b/iu.test(value))return invalid();
 return value;
}
function itemLabel(value:string){
 return value.trim().replace(/[?.!]+$/u,'').replace(/^(?:where (?:is|are|was|were)|locate|find|look up)\s+/iu,'')
  .replace(/^(?:the|my|our)\s+/iu,'').trim();
}
function names(result:ObjectStatus){
 const {state,output}=result;
 if(!output)return {state};
 if(output.capability==='camera.captureFrame'){
  const {mediaRef,purpose,sourceRef,spaceRef,siteRef,expiresAt,limitations}=output.result;
  return {mediaRef,purpose,sourceRef,spaceRef,siteRef,expiresAt,limitations};
 }
 return structuredClone(output.result);
}
export class ObjectAssistanceRuntime {
 readonly #journal:ObjectApprovals;
 readonly #file:string;
 readonly #memory:ObjectMemory;
 readonly #sessions=new Map<string,Promise<Session>>();
 readonly #client:PwceObjectClient;
 readonly #sites:readonly string[];
 readonly #replay:boolean;
 #closed=false;
 constructor(database:Database,memories:MemoryRepository,options:PwceObjectOptions){
  this.#file=database.path;this.#sites=[...options.siteRefs];this.#replay=options.replay===true;
  this.#client=new PwceObjectClient(options);
  this.#journal=new ObjectApprovals(database);
  this.#memory=new ObjectMemory(database,memories,this.#journal);
 }
 async close(){
  this.#closed=true;
  const all=[...this.#sessions.values()];
  this.#sessions.clear();
  await Promise.allSettled(all.map(async pending=>(await pending).client.close()));
 }
 async #session(owner:PrivateObjectOwner,signal:AbortSignal){
  const key=digest([owner.contextKey,owner.siteRef]);
  const active=this.#sessions.get(key);
  if(active){
   const prior=await active;
   if(prior.client.active)return prior;
   this.#sessions.delete(key);
   await prior.client.close();
  }
  assertObjectOwner(owner);
  if(this.#closed||this.#sessions.size>=32)throw new AuthenticationError(503,'object_sessions_unavailable');
  let pending:Promise<Session>;
  const current=()=>{
   const usable=!this.#closed&&owner.current();
   if(!usable&&this.#sessions.get(key)===pending)this.#sessions.delete(key);
   return usable;
  };
  pending=this.#client.connect({identity:owner.identity,siteRef:owner.siteRef,current,signal})
   .then(client=>({client,reviews:new Map<string,ObjectReview>()}));
  this.#sessions.set(key,pending);
  try{return await pending;}
  catch(error){if(this.#sessions.get(key)===pending)this.#sessions.delete(key);throw error;}
 }
 async #lookup(owner:PrivateObjectOwner,session:Session,body:Request,signal:AbortSignal){
  exact(body,['phrase','itemRef','maxAgeMs']);
  const maxAgeMs=body.maxAgeMs??30000;
  if(typeof maxAgeMs!=='number'||!Number.isSafeInteger(maxAgeMs)||maxAgeMs<1||maxAgeMs>86400000)return invalid();
  const phrase=note(body.phrase);
  if(!phrase)return invalid();
  const own=this.#memory.resolve(owner,phrase);
  const read=own.length?null:await session.client.match(itemLabel(phrase),signal);
  const choices=read?.candidates??own.map(item=>({itemRef:item.itemRef,siteRef:item.siteRef,label:item.description}));
  assertObjectOwner(owner);
  if(!choices.length)return {state:'unavailable',choices:[]};
  if(read?.more||choices.length>8)return {state:'narrow',choices:[]};
  const item=body.itemRef===undefined?choices.length===1?choices[0]:null:choices.find(choice=>choice.itemRef===body.itemRef);
  if(!item){
   if(body.itemRef!==undefined)return changed();
   return {state:'clarify',choices};
  }
  const location=await session.client.locate(item.itemRef,maxAgeMs,signal);
  assertObjectOwner(owner);
  if(own.length&&digest(own)!==digest(this.#memory.resolve(owner,phrase)))return changed();
  if('revision' in item&&item.revision!==location.revision)return changed();
  return {state:'located',location,choice:{...item,revision:location.revision}};
 }
 async #present(owner:PrivateObjectOwner,status:ObjectStatus,meaning?:string){
  this.#journal.observe(owner,status);
  const association=this.#memory.associate(owner,status,meaning);
  const row=this.#journal.read(owner,status.actionRef);
  return {action:{...summary(row),association},progress:status.progress,reason:status.reason,result:names(status)};
 }
 async perform(owner:PrivateObjectOwner,body:Request,signal:AbortSignal){
  assertObjectOwner(owner);
  const {operation}=body;
  const siteRef=owner.siteRef;
  if(!this.#sites.includes(siteRef))throw new AuthenticationError(403,'object_site_denied');
  const session=await this.#session(owner,signal);
  const {client,reviews}=session;
  assertObjectOwner(owner);
  if(operation==='catalog'){
   exact(body,[]);
   const catalog=await client.refresh(signal);
   assertObjectOwner(owner);
   return {replay:this.#replay,memoryEnabled:this.#journal.policy(owner)!==null,siteRef,sites:this.#sites,
    recipientRef:catalog.recipientRef,sources:catalog.sources,permitted:catalog.permitted,expiresAt:catalog.expiresAt,
    history:this.#journal.list(owner)};
  }
  if(operation==='lookup')return this.#lookup(owner,session,body,signal);
  if(operation==='release'){
   exact(body,['mediaRef']);
   if(typeof body.mediaRef!=='string')return invalid();
   await client.releaseMedia(body.mediaRef);
   return {state:'released'};
  }
  const actionRef=id(body.actionRef);
  if(operation==='propose'){
   exact(body,['effect','actionRef','meaning']);
   const effect=body.effect as ObjectEffect;
   if(!effect||typeof effect!=='object'||!['world.enrollItem','camera.captureFrame',
      'vision.identifySubject','world.searchForObject'].includes(effect.capability))return invalid();
   const meaning=note(body.meaning);
   if(meaning!==undefined&&effect.capability!=='world.enrollItem')return invalid();
   const view=await client.refresh(signal);
   if(!view.permitted.includes(effect.capability))throw new AuthenticationError(403,'object_capability_unavailable');
   const review=await client.propose(effect,actionRef,signal);
   assertObjectOwner(owner);
   if(review.disposition==='clarify'){
    await client.decline(review,signal);
    return {state:'clarify',choices:review.candidates};
   }
   const row=this.#journal.offer(owner,review,meaning);
   reviews.set(actionRef,review);
   return {action:summary(row),review:{effect,requestDigest:review.requestDigest,targets:review.targets,candidates:review.candidates,
    expiresAt:review.expiresAt,approvalRequired:true,meaningRequested:meaning!==undefined}};
  }
  if(operation==='approve'||operation==='decline'){
   exact(body,['actionRef','requestDigest','expectedRevision',...(operation==='approve'?['meaning']:[])]);
   const existing=this.#journal.read(owner,actionRef),review=reviews.get(actionRef);
   if(!review||existing.state!=='review'||existing.revision!==body.expectedRevision||
     review.requestDigest!==body.requestDigest||!client.active)return changed();
   if(operation==='decline'){
    const declined=this.#journal.decline(owner,review,body.expectedRevision);
    reviews.delete(actionRef);
    // A locally retired review can never subsequently be dispatched.
    await client.decline(review,signal).catch(()=>{});
    return {action:summary(declined)};
   }
   const meaning=note(body.meaning);
   if(dispatchHeld(this.#file))throw new AuthenticationError(503,'paired_backup_retry_after_review');
   const submitted=this.#journal.approve(owner,review,body.expectedRevision,meaning);
   reviews.delete(actionRef);
   let result:ObjectStatus;
   try{result=await client.approve(review,submitted.approvalRef!,signal);}
   catch(error){
    assertObjectOwner(owner);
    if(preAdmissionChange(error))return {action:summary(this.#journal.rejected(owner,actionRef)),reason:'targetChanged'};
    return {action:summary(this.#journal.unknown(owner,actionRef)),reason:'checkOriginal'};
   }
   assertObjectOwner(owner);
   return this.#present(owner,result,meaning);
  }
  if(operation==='status'||operation==='cancel'||operation==='associate'){
   exact(body,['actionRef',...(operation==='associate'?['meaning']:[])]);
   const prior=this.#journal.read(owner,actionRef);
   if(!prior.approvalRef)return changed();
   const meaning=note(body.meaning);
   if(operation==='associate'&&(prior.association!=='pending'||!meaning))return changed();
   const result=operation==='cancel'?await client.cancel(prior,signal):await client.status(prior,signal);
   assertObjectOwner(owner);
   return this.#present(owner,result,meaning);
  }
  return invalid();
 }
}

export function objectError(error:unknown):AuthenticationError{
 if(error instanceof AuthenticationError)return error;
 if(error instanceof PwceTransportError){
  if(['invalid_object_contract','invalid_object_input'].includes(error.code)&&error.source==='local')
   return new AuthenticationError(422,'invalid_object_request');
  if(error.status===409||error.code==='object_review_changed'||error.code==='object_action_conflict')return conflictError();
  if(error.status===403||error.code==='scope_invalidated')return new AuthenticationError(403,'object_scope_changed');
 }
 return new AuthenticationError(503,'object_operation_unavailable');
}
function conflictError(){return new AuthenticationError(409,'object_review_changed');}
