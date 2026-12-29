import {createHash,randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {boundedJson,canonicalJson,validateCapabilitySchema} from '@lifestream/runtime/capabilities/schema-validation';
import {mapPwceContextResponse,mapPwceItemSighting,mapPwceObjectReferences} from '@lifestream/runtime/context/pwce-mapping';
import {PwceGatewayClient,EXPECTED_PWCE_PROFILE} from './client.ts';
import {PwceCallScope,PwceTransportError,boundedFetch,checkStatus,readJsonObject,transportLimit} from './transport.ts';
import {PWCE_OBJECT_BUNDLE as profile,PWCE_OBJECT_CATALOG as catalog,PWCE_OBJECT_SCHEMAS as schemas,
 type PwceObjectInputs as Inputs,type PwceObjectResults as Results} from './object-bundle.ts';
import {PwceReadingWatch} from './object-watch.ts';

type Operation=keyof Inputs;
type Snapshot=Results['capabilities.snapshot'];
type Feature=Snapshot['permitted'][number];
export type PwceObjectIdentity={assistantRef:string;endpointRef:string;audienceRef:string;participantRefs:string[]};
export type PwceObjectOptions={
 baseUrl:string;token:string;dispatcherToken?:string;profileRef:string;recipientRef:string;worldRef:string;
 siteRefs:readonly string[];enabled:readonly string[];replay?:boolean;fetchImpl?:typeof fetch;requestTimeoutMs?:number;
};
export type ObjectEffect=Inputs['effect.propose']['effect'];
export type ObjectReview=Results['effect.propose'];
export type ObjectStatus=Results['effect.status'];
type Binding=PwceObjectIdentity & {siteRef:string;worldRef:string;executionEnvironmentRef:'normal';authorityContextRef:string};
type Pending={effect:ObjectEffect;review:ObjectReview;approval?:string};
type Reader={identity:PwceObjectIdentity;siteRef:string;current:()=>boolean;signal?:AbortSignal};
const hash=(v:unknown)=>createHash('sha256').update(canonicalJson(v)).digest('hex');
const fail=(code:string):never=>{throw new PwceTransportError(code,'Object assistance is unavailable for this selection.');};
const validRef=(v:unknown)=>typeof v==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(v);
function permit(value:unknown,code='invalid_object_reply'):asserts value{if(!value)fail(code);}
const selected=new Set(['item.lookup','context.watch',...Object.keys(catalog.capabilities)]);
function guard(check:()=>boolean){
 let ok=false;
 try{ok=check()===true;}catch{/* Scope loss is terminal. */}
 permit(ok,'scope_invalidated');
}
async function validate(key:string,value:unknown,scope:PwceCallScope){
 permit(boundedJson(value,65536)&&await scope.wait(validateCapabilitySchema(schemas[key],value,scope.signal)),
  'invalid_object_contract');
}

export class PwceObjectClient {
 readonly #options:PwceObjectOptions;
 readonly #core:PwceGatewayClient;
 constructor(options:PwceObjectOptions){
  const url=new URL(options.baseUrl);
  this.#core=new PwceGatewayClient(options);
  permit(url.pathname==='/'&&validRef(options.worldRef)&&validRef(options.profileRef)&&validRef(options.recipientRef)&&
   options.siteRefs.length>0&&options.siteRefs.length<=4&&new Set(options.siteRefs).size===options.siteRefs.length&&
   options.siteRefs.every(validRef)&&options.enabled.length>0&&new Set(options.enabled).size===options.enabled.length&&
   options.enabled.every(key=>selected.has(key)),'invalid_configuration');
  if(options.dispatcherToken!==undefined)
   permit(/^[\x21-\x7e]{32,512}$/.test(options.dispatcherToken)&&options.dispatcherToken!==options.token,'invalid_configuration');
  this.#options={...options,siteRefs:[...options.siteRefs],enabled:[...options.enabled],baseUrl:url.origin};
 }
 async connect({identity,siteRef,current,signal}:Reader){
  const options=this.#options;
  permit(options.siteRefs.includes(siteRef)&&boundedJson(identity,2048)&&Object.keys(identity).length===4&&
   [identity.assistantRef,identity.endpointRef,identity.audienceRef].every(validRef)&&Array.isArray(identity.participantRefs)&&
   identity.participantRefs.length===1&&validRef(identity.participantRefs[0]),'invalid_object_scope');
  const owner=structuredClone(identity);
  const scope=new PwceCallScope(transportLimit(options.requestTimeoutMs,8000,30000),signal);
  try{
   guard(current);
   const response=await boundedFetch(options.fetchImpl??fetch,options.baseUrl+profile.routes.bundle,
     {headers:{authorization:'Bearer '+options.token}},scope);
   const bundle=await readJsonObject(response,scope);checkStatus(response,bundle);
   permit(isDeepStrictEqual(bundle,profile)&&profile.requires.bundleDigest===EXPECTED_PWCE_PROFILE.schemaDigest,
    'incompatible_object_contract');
   guard(current);
   const authority=await scope.wait(this.#core.authority(options.siteRefs,scope.signal,owner));
   const {authorityContextRef,expiresAt}=authority;
   permit(typeof authorityContextRef==='string'&&validRef(authorityContextRef)&&typeof expiresAt==='string'&&
    Date.parse(expiresAt)>Date.now()&&isDeepStrictEqual(authority.siteRefs,options.siteRefs),'invalid_object_scope');
   const binding:Binding={...owner,authorityContextRef,worldRef:options.worldRef,siteRef,executionEnvironmentRef:'normal'};
   guard(current);
   const session=new PwceObjectSession(options,this.#core,binding,expiresAt,current,seal);
   try{
    await session.refresh(scope.signal);
    scope.check();guard(current);
    session.activate();return session;
   }catch(error){await session.close();throw error;}
  }catch(error){
   scope.check();if(error instanceof PwceTransportError)throw error;
   return fail('object_profile_unavailable');
  }finally{scope.close();}
 }
}

export function preAdmissionChange(error:unknown){
 return error instanceof PwceTransportError&&error.source==='provider'&&error.status===409&&
  ['object_target_changed','object_snapshot_changed','object_review_changed','item_revision_changed',
    'object_source_unavailable'].includes(error.code);
}
const seal=Symbol('negotiated session');
export class PwceObjectSession {
 readonly #options:PwceObjectOptions;
 readonly #core:PwceGatewayClient;
 readonly #binding:Binding;
 readonly #expires:string;
 readonly #current:()=>boolean;
 readonly #pending=new Map<string,Pending>();
 readonly #actions=new Map<string,Inputs['effect.status']>();
 readonly #frames=new Set<string>();
 readonly #watches=new Map<string,PwceReadingWatch>();
 readonly #lifetime=new AbortController();
 #snapshot?:Snapshot;
 #timer?:NodeJS.Timeout;
 #closing?:Promise<void>;
 constructor(options:PwceObjectOptions,core:PwceGatewayClient,binding:Binding,expires:string,current:()=>boolean,key:symbol){
  permit(key===seal);this.#options=options;this.#core=core;this.#binding=binding;this.#expires=expires;this.#current=current;
 }
 activate(){
  if(this.#timer)return;
  this.#timer=setInterval(()=>{if(!this.active)void this.close();},250);
  this.#timer.unref();
 }
 get active(){
  try{return !this.#lifetime.signal.aborted&&this.#current()===true&&Date.now()<Date.parse(this.#expires);}
  catch{return false;}
 }
 get expiresAt(){return this.#expires;}
 get ownerBinding(){return this.#snapshot!.ownerBinding;}
 get catalog(){
  guard(()=>this.active);
  const view=structuredClone(this.#snapshot!);
  view.permitted=view.permitted.filter(v=>this.#options.enabled.includes(v)&&
    (this.#options.dispatcherToken||!Object.hasOwn(catalog.capabilities,v)));
  if(!view.permitted.includes('camera.captureFrame'))view.sources=[];
  if(!['camera.captureFrame','item.lookup','vision.identifySubject'].every(c=>view.permitted.includes(c as Feature)))
    view.permitted=view.permitted.filter(c=>c!=='world.searchForObject');
  return view;
 }
 #need(feature:Feature){permit(this.catalog.permitted.includes(feature),'object_operation_unavailable');}
 #referenceBinding(purpose:string){
  return {profileId:profile.profileId,profileVersion:profile.profileVersion,worldRef:this.#binding.worldRef,
    siteRef:this.#binding.siteRef,ownerBinding:this.ownerBinding,recipientRef:this.#options.recipientRef,
    authorityExpiresAt:this.#expires,purpose};
 }
 async #send<K extends Operation>(operation:K,input:Inputs[K],signal?:AbortSignal,cleanup=false):Promise<Results[K]>{
  permit(Object.hasOwn(catalog.operations,operation)&&boundedJson(input,profile.maximumRequestBytes),'invalid_object_input');
  const entry=catalog.operations[operation],trusted=entry.transport==='trusted';
  permit(!cleanup||entry.kind==='release','invalid_cleanup');
  if(!cleanup)guard(()=>this.active);
  const bound=structuredClone(input);
  const combined=cleanup?signal:signal?AbortSignal.any([signal,this.#lifetime.signal]):this.#lifetime.signal;
  const duration=cleanup?1500:transportLimit(this.#options.requestTimeoutMs,8000,30000);
  const scope=new PwceCallScope(duration,combined);
  try{
   const start=Date.now(),deadline=Math.min(Date.parse(this.#expires),start+(trusted?30000:duration));
   const common={...this.#binding,profileId:profile.profileId,profileVersion:profile.profileVersion,operation,requestId:randomUUID()};
   const body={...common,input:bound,deadline:new Date(deadline).toISOString()};
   permit(boundedJson(body,profile.maximumRequestBytes),'invalid_object_input');
   await validate('request',body,scope);await validate(entry.input,bound,scope);
   const headers:Record<string,string>={authorization:'Bearer '+this.#options.token,'content-type':'application/json',
    'x-pwce-object-contract':profile.bundleDigest};
   if(trusted){
    permit(this.#options.dispatcherToken,'object_dispatch_unavailable');
    headers['x-pwce-dispatcher-token']=this.#options.dispatcherToken;
   }
   if(!cleanup)guard(()=>this.active);
   const path=trusted?profile.routes.dispatch:profile.routes.request;
   const response=await boundedFetch(this.#options.fetchImpl??fetch,this.#options.baseUrl+path,
    {method:'POST',headers,body:JSON.stringify(body)},scope);
   const value=await readJsonObject(response,scope);checkStatus(response,value);
   permit(boundedJson(value,profile.maximumResponseBytes));
   await validate('response',value,scope);
   const {result,evaluatedAt,...echo}=value;
   permit(isDeepStrictEqual(echo,common)&&typeof evaluatedAt==='string'&&Date.parse(evaluatedAt)>=start-1000&&
     Date.parse(evaluatedAt)<=Date.now()&&Date.now()<deadline,'invalid_object_scope');
   await validate(entry.result,result,scope);
   scope.check();if(!cleanup)guard(()=>this.active);
   return result as Results[K];
  }catch(error){
   scope.check();if(error instanceof PwceTransportError)throw error;
   return fail('object_request_failed');
  }finally{scope.close();}
 }
 async refresh(signal?:AbortSignal){
  const view=await this.#send('capabilities.snapshot',{},signal);
  const {snapshotDigest,...issued}=view;
  permit(hash(issued)===snapshotDigest&&(!this.#snapshot||view.ownerBinding===this.#snapshot.ownerBinding)&&
    view.profileRef===this.#options.profileRef&&view.recipientRef===this.#options.recipientRef&&
    Date.parse(view.expiresAt)>Date.now()&&Date.parse(view.expiresAt)<=Date.parse(this.#expires)&&
    Date.parse(view.expiresAt)<=Date.now()+profile.maximumReviewMs&&
    view.sources.every(s=>this.#options.siteRefs.includes(s.siteRef))&&
    new Set(view.sources.map(s=>s.sourceRef)).size===view.sources.length,'invalid_object_snapshot');
  this.#snapshot=view;
  return this.catalog;
 }
 async match(label:string,signal?:AbortSignal){
  this.#need('item.lookup');
  const result=await this.#send('item.match',{label},signal);
  permit(result.candidates.every(c=>c.siteRef===this.#binding.siteRef)&&
   new Set(result.candidates.map(c=>c.itemRef)).size===result.candidates.length);
  return result;
 }
 async locate(itemRef:string,maxAgeMs:number,signal?:AbortSignal){
  this.#need('item.lookup');
  const result=await this.#send('item.locate',{itemRef,maxAgeMs},signal);
  return mapPwceItemSighting(result,{...this.#referenceBinding('location'),itemRef,maxAgeMs});
 }
 async checkMedia(input:Inputs['media.check'],signal?:AbortSignal){
  this.#need('camera.captureFrame');
  const bound=structuredClone(input);
  const result=await this.#send('media.check',bound,signal);
  permit(result.mediaRef===bound.mediaRef&&isDeepStrictEqual(result.use,bound.use));
  const refs=mapPwceObjectReferences({mediaRefs:[result]},this.#referenceBinding(bound.purpose));
  this.#frames.add(result.mediaRef);
  return refs.mediaRefs[0]!;
 }
 async releaseMedia(mediaRef:string){
  if(!this.#frames.has(mediaRef))return;
  try{await this.#send('media.release',{mediaRef},undefined,true);}finally{this.#frames.delete(mediaRef);}
 }
 async propose(effect:ObjectEffect,actionRef:string,signal?:AbortSignal){
  permit(boundedJson(effect,8192),'invalid_object_input');
  const chosen=structuredClone(effect);
  this.#need(chosen.capability);
  const prior=this.#pending.get(actionRef);
  if(prior){
   permit(!prior.approval&&isDeepStrictEqual(prior.effect,chosen)&&Date.parse(prior.review.expiresAt)>Date.now(),
    'object_action_conflict');
   return structuredClone(prior.review);
  }
  permit(this.#pending.size<32,'object_capacity');
  const snapshot=this.catalog;
  permit(Date.parse(snapshot.expiresAt)>Date.now(),'object_snapshot_changed');
  const input={actionRef,snapshotRef:snapshot.snapshotRef,snapshotDigest:snapshot.snapshotDigest,effect:chosen};
  const review=await this.#send('effect.propose',input,signal);
  const {targets,candidates,disposition}=review;
  const requested=chosen.capability==='camera.captureFrame'?[chosen.parameters.sourceRef]:
    chosen.capability==='world.searchForObject'?chosen.parameters.sourceRefs:[];
  const expected=requested.map(ref=>snapshot.sources.find(s=>s.sourceRef===ref));
  permit(review.actionRef===actionRef&&review.capability===chosen.capability&&review.snapshotRef===input.snapshotRef&&
    review.grantRevision===snapshot.grantRevision&&review.snapshotDigest===input.snapshotDigest&&
    review.requestDigest===hash([snapshot.ownerBinding,input,targets,candidates,disposition])&&
    Date.parse(review.expiresAt)>Date.now()&&Date.parse(review.expiresAt)<=Date.parse(snapshot.expiresAt)&&
    isDeepStrictEqual(expected,targets)&&candidates.every(c=>c.siteRef===this.#binding.siteRef),'object_review_changed');
  this.#pending.set(actionRef,{effect:chosen,review});
  return structuredClone(review);
 }
 async decline(review:ObjectReview,signal?:AbortSignal){
  const pending=this.#pending.get(review.actionRef);
  permit(pending&&!pending.approval&&isDeepStrictEqual(review,pending.review),'object_review_changed');
  const {actionRef,reviewRef,requestDigest}=review;
  const reply=await this.#send('effect.decline',{actionRef,reviewRef,requestDigest},signal);
  permit(reply.actionRef===actionRef);
  this.#pending.delete(actionRef);
  return reply;
 }
 #result(approved:Inputs['effect.status'],result:ObjectStatus){
  const {actionRef,requestDigest}=approved;
  const pending=this.#pending.get(actionRef);
  this.#need(result.capability);
  permit(result.actionRef===actionRef&&result.requestDigest===requestDigest&&(!pending||
   pending.review.capability===result.capability&&pending.approval===result.approvalRef));
  const {state,output}=result;
  permit((state==='running'&&!output&&!result.endedAt)||(state!=='running'&&
    (state==='outcomeUnknown'||result.endedAt&&Date.parse(result.endedAt)>=Date.parse(result.startedAt))));
  permit(state!=='completed'||output);
  permit(!output||output.capability===result.capability&&(state==='completed'||output.capability==='world.searchForObject'));
  if(output?.capability==='camera.captureFrame'){
   const frame=output.result;
   const effect=pending?.effect;
   permit(!effect||effect.capability==='camera.captureFrame'&&frame.sourceRef===effect.parameters.sourceRef&&
     frame.spaceRef===effect.parameters.spaceRef&&frame.purpose===effect.parameters.purpose&&
     isDeepStrictEqual(frame.use,effect.parameters.use));
   mapPwceObjectReferences({mediaRefs:[frame]},this.#referenceBinding(frame.purpose));
   this.#frames.add(frame.mediaRef);
  }
  if(output?.capability==='world.enrollItem'){
   const {item,sighting}=output.result,command=pending?.effect;
   permit(item.siteRef===this.#binding.siteRef&&sighting.siteRef===item.siteRef&&
    Date.parse(sighting.occurredAt)<=Date.parse(sighting.recordedAt)&&Date.parse(sighting.recordedAt)<=Date.now());
   if(command){
    permit(command.capability===output.capability);
    const p=command.parameters;
    permit(item.label===p.label&&item.revision===p.expectedRevision+1&&(!p.itemRef||item.itemRef===p.itemRef));
    if('mediaRef' in p.basis)this.#frames.delete(p.basis.mediaRef);
   }
  }
  if(output?.capability==='vision.identifySubject'||output?.capability==='world.searchForObject'){
   const {providerRef,candidates}=output.result;
   permit(providerRef===this.#options.recipientRef&&new Set(candidates.map(c=>c.itemRef)).size===candidates.length&&
     candidates.every((c,i)=>!i||candidates[i-1]!.score>=c.score));
  }
  if(output?.capability==='world.searchForObject'){
   const {coverage,outcome,candidates}=output.result;
   const command=pending?.effect;
   permit(coverage.every(row=>this.#options.siteRefs.includes(row.siteRef)&&
    (row.state!=='searched'||row.frames>0))&&new Set(coverage.map(s=>s.sourceRef)).size===coverage.length);
   const observed=coverage.some(r=>r.state==='searched');
   if(command){
    permit(command.capability===output.capability);
    const target=command.parameters;
    permit(coverage.length===target.sourceRefs.length&&coverage.every((row,i)=>
      row.sourceRef===target.sourceRefs[i]&&target.siteRefs.includes(row.siteRef)&&target.spaceRefs.includes(row.spaceRef))&&
      coverage.reduce((total,row)=>total+row.frames,0)<=target.frameBudget&&
      coverage.filter(row=>row.frames>0).length<=target.sourceBudget&&
      (!['found','ambiguous'].includes(outcome)||candidates.some(c=>c.itemRef===target.itemRef)));
   }
   if(outcome==='found'||outcome==='ambiguous')permit(observed&&(outcome==='found'?candidates.length===1:candidates.length>1));
   if(outcome==='notDetected'||outcome==='unavailable')permit(!candidates.length&&observed===(outcome==='notDetected'));
  }
  if(state==='running')this.#actions.set(actionRef,{actionRef,requestDigest});
  else this.#actions.delete(actionRef);
  return result;
 }
 async approve(review:ObjectReview,approvalRef:string,signal?:AbortSignal){
  const entry=this.#pending.get(review.actionRef);
  permit(entry&&!entry.approval&&isDeepStrictEqual(review,entry.review)&&review.disposition==='approvalRequired'&&
    Date.parse(review.expiresAt)>Date.now(),'object_review_changed');
  const {actionRef,reviewRef,requestDigest}=review;
  this.#need(entry.effect.capability);
  const input={actionRef,reviewRef,requestDigest,approvalRef,approvedBy:this.#binding.participantRefs[0]!};
  // Mark before awaiting any I/O. Recover by original status only.
  entry.approval=approvalRef;
  this.#actions.set(actionRef,{actionRef,requestDigest});
  try{return this.#result(input,await this.#send('effect.dispatch',input,signal));}
  catch(error){
   // These specific producer refusals precede any admitted attempt.
   if(preAdmissionChange(error))this.#actions.delete(actionRef);
   throw error;
  }
 }
 async status({actionRef,requestDigest}:Inputs['effect.status'],signal?:AbortSignal){
  const input={actionRef,requestDigest};
  return this.#result(input,await this.#send('effect.status',input,signal));
 }
 async cancel({actionRef,requestDigest}:Inputs['effect.cancel'],signal?:AbortSignal){
  const input={actionRef,requestDigest};
  return this.#result(input,await this.#send('effect.cancel',input,signal));
 }
 async watch(input:Inputs['watch.create']['selector'],signal?:AbortSignal){
  this.#need('context.watch');
  const selector=structuredClone(input);
  const requestId=randomUUID();
  const read=async(signal?:AbortSignal)=>{
   this.#need('context.watch');
   const {worldRef,siteRef,authorityContextRef,...identity}=this.#binding;
   const id=randomUUID(),correlationId=randomUUID();
   const deadline=new Date(Math.min(Date.now()+8000,Date.parse(this.#expires))).toISOString();
   const value=await this.#core.queryContext(authorityContextRef,{worldRef,siteRef,requestId:id,correlationId,
    ...identity,mode:'current',externalEntityId:selector.externalEntityId,property:selector.property,
    maxAgeMs:selector.maxAgeMs,allowStale:false,detail:'standard',deadline,maxBytes:16384},signal);
   guard(()=>this.active&&Date.now()<Date.parse(deadline));
   return mapPwceContextResponse(value,{requestId:id,correlationId,worldRef,siteRefs:[siteRef],mode:'current',
    subjectRef:siteRef+'::'+selector.externalEntityId,property:selector.property,executionEnvironmentRef:'normal',
    authorityExpiresAt:this.#expires,authorityContextRef,maxBytes:16384});
  };
  const watch=new PwceReadingWatch({
   current:()=>this.active,read,maxAgeMs:selector.maxAgeMs,
   binding:{...this.#referenceBinding(selector.purpose),selectorRevision:hash([this.ownerBinding,selector])},
   create:signal=>this.#send('watch.create',{selector,lifetimeMs:30000,eventBudget:64},signal),
   check:(input,signal)=>this.#send('watch.check',input,signal),
   renew:(input,signal)=>this.#send('watch.renew',{...input,lifetimeMs:30000},signal),
   release:watchRef=>this.#send('watch.release',{watchRef},undefined,true),
   removed:()=>this.#watches.delete(requestId)
  });
  this.#watches.set(requestId,watch);
  await watch.start(signal);return watch;
 }
 close(){
  if(!this.#closing){
   this.#lifetime.abort();clearInterval(this.#timer);
   const tasks:Promise<unknown>[]=[
    ...[...this.#actions.values()].map(action=>this.#send('effect.cancel',action,undefined,true)),
    ...[...this.#frames].map(ref=>this.releaseMedia(ref)),
    ...[...this.#watches.values()].map(watch=>watch.close())
   ];
   this.#pending.clear();this.#actions.clear();
   this.#closing=Promise.allSettled(tasks).then(()=>{});
  }
  return this.#closing;
 }
}
