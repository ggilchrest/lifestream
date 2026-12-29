import type {VisualAttribution} from './visual-attribution.ts';
import type {VisualSubjectRequest,VisualSubjectResponse} from '@lifestream/contracts/visual-input';
import {isDeepStrictEqual} from 'node:util';
import {createHash} from 'node:crypto';
import {VisualObservationStore,unavailableVisualSelection,type PreparedVisualContext,type VisualContextSelection} from '@lifestream/runtime/perception/observation';
import {VisualAdmission, VisualAdmissionError, type CaptureAuthority, type CameraState, type VisualAdmissionProvenance} from '@lifestream/runtime/perception/admission';
import type {AudienceCoordinator,AudienceIdentity,CameraAudienceBinding} from './audience.ts';
import {validateVisualInput,type BrowserVisionSource,type VisualCapabilitiesRequest,type VisualCameraRequest,type VisualBatchRequest} from '@lifestream/contracts/visual-input';
import {MAX_VISUAL_METADATA_BYTES,VISUAL_FRAMING_BYTES} from './visual-multipart.ts';
import type {VisualBounds, VisualFrame, VisualMediaType, VisualPerceptionProvider, VisualPerceptionResult, VisualScope} from '@lifestream/runtime/perception/port';
import type {PreparedTurnBinding} from '@lifestream/runtime/inference/prompt';
import {VisualTurnEvidence,visualDiagnosticId,type VisualTurnEvidenceFactory} from './visual-turn-evidence.ts';
import {VisualLifecycleEvidence} from './visual-lifecycle-evidence.ts';
import type {VisualMemoryPublication,VisualMemorySelection} from './visual-memory-intake.ts';

export type VisualActor = Readonly<{principalId: string; sessionId: string; assistantId: string}>;
export type VisualSource = Readonly<{bindingRef: string; connected: boolean; configurationRevision: number; audienceSourceId?:string}>;
export type VisualInputOptions = Readonly<{
  provider?: VisualPerceptionProvider;
  attribution?:VisualAttribution;
  scopeFor: (actor: VisualActor) => Omit<VisualScope, 'sourceBindingRef' | 'captureConfigurationRevision'> | null;
  sourceFor: (actor: VisualActor, endpointId: string) => VisualSource | null;
  browserSource?:(scope:VisualScope)=>BrowserVisionSource|null;
  beginCapture?:(scope:VisualScope,action:'enable'|'renew',leaseId?:string)=>{accept:(lease:CameraState)=>boolean;rollback:()=>void};
  captureAuthority: (actor: VisualActor, scope: VisualScope) => CaptureAuthority;
  releaseCapture?: (actor: VisualActor, scope: VisualScope, leaseId: string, reason: 'stop' | 'expired' | 'invalidated') => void;
  optionalWorkReady?: () => boolean;
  /** Synchronous local accounting only, never a provider request. */
  countVisualTokens?:(text:string)=>number;
  bounds?: Partial<VisualBounds>;
  monotonicMs?: () => number;
  utcMs?: () => number;
  newId?: () => string;
  /** Explicit host association and event selection; provider output cannot supply it. */
  memorySelection?: (publication:VisualMemoryPublication) => VisualMemorySelection|null;
}>;

export type CameraInput = Readonly<{
  action: 'enable' | 'renew' | 'stop';
  expectedRevision: number;
  idempotencyKey: string;
  leaseId?: string;
  challengeId?: string;
  endpointClockId?: string;
  endpointReceivedMonotonicMs?: number;
}>;

export type BatchMeta = Readonly<{
  leaseId: string;
  endpointClockId: string;
  correlationId: string;
  frames: readonly Readonly<{frameId: string; sequence: number; capturedMonotonicMs: number; clockMappingId: string; mediaType: VisualMediaType; sha256: string}>[];
}>;

export class VisualUploadError extends Error {
  readonly status: 429 | 503;
  readonly code: 'visual_upload_busy' | 'visual_upload_capacity';
  constructor(status:429 | 503, code:VisualUploadError['code']) { super(code); this.status=status; this.code=code; }
}

export class VisualInputRequestError extends Error {
  readonly code = 'visual_request_invalid';
  readonly status = 422;
  constructor() { super('Invalid visual request.'); }
}

/** Public HTTP adapter validation; canonical provider envelopes remain a separate boundary. */
export function parseVisualCapabilities(value: unknown): VisualCapabilitiesRequest {
  if (!validateVisualInput('capabilitiesRequest',value).valid) throw new VisualInputRequestError();
  return value as VisualCapabilitiesRequest;
}

export function parseVisualCamera(value: unknown): VisualCameraRequest {
  if (!validateVisualInput('cameraRequest',value).valid) throw new VisualInputRequestError();
  return value as VisualCameraRequest;
}

export function parseVisualBatch(value: unknown): VisualBatchRequest {
  if (!validateVisualInput('batchRequest',value).valid) throw new VisualInputRequestError();
  const batch=value as VisualBatchRequest;
  // JSON Schema uniqueItems cannot express unique frame IDs with different metadata.
  if (new Set(batch.frames.map(frame=>frame.frameId)).size!==batch.frames.length) throw new VisualInputRequestError();
  return batch;
}

const same = isDeepStrictEqual;
type CameraLane={actor:VisualActor;scope:VisualScope;binding:CameraAudienceBinding;scene?:VisualAdmissionProvenance|undefined;incoming?:VisualAdmissionProvenance|undefined};

export type VisualPublicationReceipt = Readonly<{
  /** Diagnostic projection, not a reusable admission proof. Long identifiers are labeled digests. */
  admission: VisualAdmissionProvenance;
  publication: Readonly<{audienceRevision:number;leaseRevision:number}> | null;
  perceptionStatus: VisualPerceptionResult['status'];
  disposition: 'published' | 'withdrawn' | 'deferred' | 'discarded';
  reason: 'published' | 'no_observations' | 'scheduler_deferral' | 'scope_changed' | 'provider_unavailable' | 'audience_rebind_failed' | 'observation_expired' | 'observation_not_admitted' | 'perception_unsuccessful' | 'host_processing_failed';
  observationIds: readonly string[];
  completedAtMs: number;
  /** Candidate capture bound, even when no context was published. */
  captureFreshUntilMs: number;
}>;
const publicationReceiptLimit=128,publicationReceiptLifetimeMs=60_000;
const diagnosticId=(value:string)=>Buffer.byteLength(value)<=256?value:`sha256:${createHash('sha256').update(value).digest('hex')}`;
const diagnosticActor=(actor:VisualActor)=>createHash('sha256').update(JSON.stringify([actor.principalId,actor.sessionId,actor.assistantId])).digest('hex');
function freezeMemorySource<T>(value:T):T{if(value&&typeof value==='object'){for(const child of Object.values(value))freezeMemorySource(child);Object.freeze(value);}return value;}
type PublicationEntry={actor:string;receipt:VisualPublicationReceipt;expiresAtMs:number;expiresMono:number};

/** Binds an authenticated session to a host-owned physical source and policy. */
export class VisualInputHost {
  private readonly runtime: VisualAdmission;
  private readonly options: VisualInputOptions;
  private readonly observations: VisualObservationStore;
  private readonly viewExpiries=new Map<number,ReturnType<typeof setTimeout>>();
  private readonly onContextChanged:()=>void;
  private readonly onMemoryPublication:(publication:VisualMemoryPublication,selection:VisualMemorySelection)=>void;
  private readonly commands = new Map<string,{input:CameraInput;leaseId:string|null}>();
  private readonly uploads = new Map<string,AbortController>();
  private readonly cameras=new Map<string,CameraLane>();
  private readonly unavailableLeases=new Set<string>();
  private readonly audience:()=>AudienceCoordinator|undefined;
  private readonly publications:PublicationEntry[]=[];
  private readonly turnJournal:VisualTurnEvidence;
  private readonly lifecycleJournal:VisualLifecycleEvidence;
  private publicationClock=-Infinity;
  private publicationMono=-Infinity;
  private closed=false;
  private readonly retiredSources=new Map<string,number>();
  private allSourcesRetiredUntil=0;

  constructor(options: VisualInputOptions,onContextChanged:()=>void=()=>{},audience:()=>AudienceCoordinator|undefined=()=>undefined,onMemoryPublication:(publication:VisualMemoryPublication,selection:VisualMemorySelection)=>void=()=>{}) {
    this.onMemoryPublication=onMemoryPublication;
    this.turnJournal=new VisualTurnEvidence({utcMs:options.utcMs??Date.now,monotonicMs:options.monotonicMs??(()=>performance.now())});
    this.lifecycleJournal=new VisualLifecycleEvidence({utcMs:options.utcMs??Date.now,monotonicMs:options.monotonicMs??(()=>performance.now())});
    this.audience=audience;
    this.onContextChanged=()=>queueMicrotask(onContextChanged);
    this.options = options;
    this.runtime = new VisualAdmission({
      ...(options.provider ? {provider: options.provider} : {}),
      ...(options.optionalWorkReady ? {optionalWorkReady: options.optionalWorkReady} : {}),
      ...(options.bounds ? {bounds:options.bounds} : {}),
      ...(options.monotonicMs ? {monotonicMs:options.monotonicMs} : {}),
      ...(options.utcMs ? {utcMs:options.utcMs} : {}),
      ...(options.newId ? {newId:options.newId} : {}),
      onLeaseEnded: (scope,leaseId,reason) => {
        this.lifecycleJournal.record({principalId:scope.principalId,assistantId:scope.assistantId,sessionId:scope.sessionId},{kind:'captureLeaseEnded',scope,leaseId,reason});
        this.unavailableLeases.delete(leaseId);
        options.attribution?.invalidate(scope.sessionId);
        const lane=this.cameras.get(scope.sessionId);
        // Retire our binding before the reducer callback; source end must not
        // attempt to rebind an already ended capture lease.
        try{
          if(lane?.binding.leaseId===leaseId){this.cameras.delete(scope.sessionId);this.audience()?.endCamera(this.identity(lane),lane.binding);}
        }finally{
          try{this.cancelUpload(scope.sessionId);this.observations?.invalidate(scope.sessionId);this.onContextChanged();}
          finally{options.releaseCapture?.({principalId:scope.principalId,sessionId:scope.sessionId,assistantId:scope.assistantId},scope,leaseId,reason);}
        }
      },
      currentScope: scope => {
        const actor = {principalId:scope.principalId,sessionId:scope.sessionId,assistantId:scope.assistantId};
        const current = this.scope(actor);
        if (current === null || !same(current,scope)) return false;
        const authority=options.captureAuthority(actor,current);
        return authority.sourceConnected && authority.devicePermission && authority.hostCaptureLease && authority.interpretationAllowed && authority.foregroundVisible && (options.provider?.dataEgressClass!=='configuredRemote'||authority.remoteEgressAllowed);
      }
    });
    this.observations = new VisualObservationStore({
      now:options.utcMs ?? Date.now,
      freshnessMs:this.runtime.bounds.freshnessMs,
      ...(options.countVisualTokens?{countTokens:options.countVisualTokens}:{}),
      current:(scope,leaseId)=>{
        const actor={principalId:scope.principalId,sessionId:scope.sessionId,assistantId:scope.assistantId};
        const state=this.state(actor);
        return state.captureActive && state.reason!=='provider_unavailable' && state.leaseId===leaseId && same(this.scope(actor),scope);
      }
    });
  }

  openUpload(sessionId: string) {
    if (this.uploads.has(sessionId)) throw new VisualUploadError(429,'visual_upload_busy');
    if (this.uploads.size >= this.runtime.bounds.maxHostSessions) throw new VisualUploadError(503,'visual_upload_capacity');
    const limits = {maxFrameBytes:this.runtime.bounds.maxFrameBytes,maxFrames:this.runtime.bounds.maxFramesPerBatch,
      maxRequestBytes:MAX_VISUAL_METADATA_BYTES + this.runtime.bounds.maxFramesPerBatch*this.runtime.bounds.maxFrameBytes + VISUAL_FRAMING_BYTES,deadlineMs:5_000};
    const releaseBytes=this.runtime.reserveIngress(sessionId,limits.maxRequestBytes), controller=new AbortController();
    this.uploads.set(sessionId,controller);
    let released=false;
    return {limits,signal:controller.signal,cancel:()=>controller.abort(),release:()=>{
      if (released) return;
      released=true; releaseBytes();
      if (this.uploads.get(sessionId)===controller) this.uploads.delete(sessionId);
    }};
  }

  private cancelUpload(sessionId:string) { this.uploads.get(sessionId)?.abort(); }
  resourceUsage() { return this.runtime.resourceUsage(); }
  /** Host-only diagnostics: at most 128 records, lazily expired after 60s on
   * reads/writes and cleared on close. No idle-erasure, delivery or memory claim. */
  publicationReceipts(actor:VisualActor):readonly VisualPublicationReceipt[] {
    try {
      this.prunePublications();
      const key=diagnosticActor(actor);
      return Object.freeze(this.publications.filter(entry=>entry.actor===key).map(entry=>entry.receipt));
    } catch { return Object.freeze([]); }
  }
  turnReceipts(actor:VisualActor) {return this.turnJournal.receipts(actor);}
  turnContextTraces(actor:VisualActor) {return this.turnJournal.contextTraces(actor);}
  lifecycleReceipts(actor:VisualActor) {return this.lifecycleJournal.receipts(actor);}
  /** Capture lineage while the store view is authentic. Later expiry may be
   * diagnosed, but this observer never grants or refreshes context authority. */
  turnEvidence(actor:VisualActor,selection:VisualContextSelection,binding:PreparedTurnBinding|undefined,environmentId?:string):VisualTurnEvidenceFactory|undefined {
    try {
      if(this.closed||!binding||binding.scope.principalId!==actor.principalId||binding.scope.sessionId!==actor.sessionId||binding.scope.assistantId!==actor.assistantId)return undefined;
      const view=selection.view;
      if(view&&(!this.observations.isCurrent(view)||view.scope.principalId!==actor.principalId||view.scope.sessionId!==actor.sessionId||view.scope.assistantId!==actor.assistantId||view.scope.endpointId!==binding.scope.endpointId||view.scope.conversationId!==binding.scope.conversationId||view.scope.relationshipId!==binding.scope.relationshipId||view.viewId!==binding.viewId||view.revision!==binding.revision||view.invalidationKey!==binding.invalidationKey))return undefined;
      const published=view?this.publicationReceipts(actor).findLast(receipt=>receipt.disposition==='published'&&receipt.admission.requestId===visualDiagnosticId(view.requestId)&&receipt.admission.hostSequence===view.sourceRevision&&receipt.publication?.audienceRevision===view.scope.audienceRevision):undefined;
      const publication=published?.publication?{requestId:published.admission.requestId,hostSequence:published.admission.hostSequence,audienceRevision:published.publication.audienceRevision,leaseRevision:published.publication.leaseRevision,clockMappingId:published.admission.clockMappingId}:null;
      return this.turnJournal.observer(actor,selection,binding,publication,environmentId);
    }catch{return undefined;}
  }
  private prunePublications():{utc:number;mono:number}|null {
    const utc=(this.options.utcMs??Date.now)(),mono=(this.options.monotonicMs??(()=>performance.now()))();
    if(!Number.isFinite(utc)||!Number.isFinite(mono)||utc<this.publicationClock||mono<this.publicationMono){this.publications.length=0;return null;}
    this.publicationClock=utc;this.publicationMono=mono;
    for(let index=this.publications.length-1;index>=0;index--){const entry=this.publications[index]!;if(utc>=entry.expiresAtMs||mono>=entry.expiresMono)this.publications.splice(index,1);}
    return {utc,mono};
  }
  private recordPublication(source:VisualAdmissionProvenance,result:VisualPerceptionResult,publication:VisualAdmissionProvenance|null,disposition:VisualPublicationReceipt['disposition'],reason:VisualPublicationReceipt['reason']):void {
    // Diagnostics cannot fail a reply or change admission. Only this method's
    // private batch call site supplies minted provenance and validated results.
    try {
      if(this.closed)return;
      const time=this.prunePublications();if(!time)return;
      const s=source.scope;
      const scope:VisualScope=Object.freeze({assistantId:diagnosticId(s.assistantId),principalId:diagnosticId(s.principalId),relationshipId:s.relationshipId===null?null:diagnosticId(s.relationshipId),environmentId:diagnosticId(s.environmentId),conversationId:diagnosticId(s.conversationId),sessionId:diagnosticId(s.sessionId),endpointId:diagnosticId(s.endpointId),sessionRevision:s.sessionRevision,audienceRevision:s.audienceRevision,scopeGeneration:s.scopeGeneration,sourceBindingRef:diagnosticId(s.sourceBindingRef),captureConfigurationRevision:s.captureConfigurationRevision});
      const admission:VisualAdmissionProvenance=Object.freeze({requestId:diagnosticId(source.requestId),correlationId:diagnosticId(source.correlationId),leaseId:diagnosticId(source.leaseId),scope,frameIds:Object.freeze(source.frameIds.map(diagnosticId)),hostSequence:source.hostSequence,provider:Object.freeze({id:diagnosticId(source.provider.id),version:diagnosticId(source.provider.version)}),capturedAtEarliestMs:source.capturedAtEarliestMs,capturedAtLatestMs:source.capturedAtLatestMs,receivedAtMs:source.receivedAtMs,deadlineAtMs:source.deadlineAtMs,clockMappingId:diagnosticId(source.clockMappingId),leaseRevision:source.leaseRevision});
      const receipt:VisualPublicationReceipt=Object.freeze({admission,publication:publication?Object.freeze({audienceRevision:publication.scope.audienceRevision,leaseRevision:publication.leaseRevision}):null,perceptionStatus:result.status,disposition,reason,observationIds:Object.freeze(disposition==='published'?result.observations.map(item=>diagnosticId(item.observationId)):[]),completedAtMs:time.utc,captureFreshUntilMs:source.capturedAtEarliestMs+this.runtime.bounds.freshnessMs});
      this.publications.push({actor:diagnosticActor(s),receipt,expiresAtMs:time.utc+publicationReceiptLifetimeMs,expiresMono:time.mono+publicationReceiptLifetimeMs});
      if(this.publications.length>publicationReceiptLimit)this.publications.shift();
    } catch { /* Diagnostic failure cannot affect the public batch outcome. */ }
  }
  private identity(lane:CameraLane):AudienceIdentity{return {principalId:lane.actor.principalId,sessionId:lane.actor.sessionId,endpointId:lane.scope.endpointId};}

  /** Capture eligibility is separate from private-history disclosure permission. */
  cameraAudienceConfigured(actor:VisualActor):boolean {
    const scope=this.scope(actor);if(!scope)return false;
    const source=this.options.sourceFor(actor,scope.endpointId);
    return !!source?.audienceSourceId&&!!this.audience()?.configuredCameraSource(source.audienceSourceId);
  }

  /** Synchronous reducer callback, before any output current-scope checks. */
  audienceChanged(identity:AudienceIdentity):void {
    const lane=this.cameras.get(identity.sessionId);
    if(!lane||lane.actor.principalId!==identity.principalId||lane.scope.endpointId!==identity.endpointId)return;
    try {
      const next=this.scope(lane.actor);
      if(!next)throw new VisualAdmissionError('scope_changed');
      if(same(lane.scope,next))return;
      const rebound=this.runtime.rebindAudience(identity.sessionId,lane.binding.leaseId,lane.scope,next);
      lane.scope=next;
      if(lane.scene){
        const previous=lane.scene,proof=rebound.rebase(previous);
        if(!proof||!this.observations.rebindAudience(previous,proof)){this.observations.invalidate(identity.sessionId);lane.scene=undefined;}
        else lane.scene=proof;
      }else this.observations.invalidate(identity.sessionId);
      if(lane.incoming)lane.incoming=rebound.rebase(lane.incoming)??undefined;
    }catch{
      this.runtime.invalidate(identity.sessionId);
      this.observations.invalidate(identity.sessionId);
    }
  }

  private scope(actor: VisualActor): VisualScope | null {
    const base = this.options.scopeFor(actor);
    if (!base || base.principalId !== actor.principalId || base.sessionId !== actor.sessionId || base.assistantId !== actor.assistantId || !base.endpointId) return null;
    const source = this.options.sourceFor(actor,base.endpointId);
    if (!source?.bindingRef || !source.connected) return null;
    const lane=this.cameras.get(actor.sessionId);
    if(lane&&same(lane.actor,actor)&&(source.audienceSourceId!==lane.binding.sourceId||!this.audience()?.configuredCameraSource(lane.binding.sourceId)))return null;
    return {...base,sourceBindingRef:source.bindingRef,captureConfigurationRevision:source.configurationRevision};
  }

  capabilities(actor: VisualActor, supportedVersions: readonly string[]) {
    const scope = this.scope(actor);
    if (!scope) {this.lifecycleJournal.record(actor,{kind:'negotiated',reason:'source_unavailable'});return {available:false,reason:'source_unavailable' as const,negotiation:null,camera:this.runtime.cameraStateFor(actor.sessionId,actor.principalId,actor.assistantId)};}
    const negotiation = this.runtime.negotiate(scope,supportedVersions,true);
    const reason = !negotiation.configured ? 'unconfigured' : !negotiation.selectedVersion ? 'unsupported' : !negotiation.providerConnected ? 'provider_unavailable' : !negotiation.mediaTypes.length ? 'unsupported' : null;
    this.lifecycleJournal.record(actor,{kind:'negotiated',scope,reason,selectedVersion:negotiation.selectedVersion});
    return {available:reason === null,reason,negotiation,transport:{maxConcurrentUploadsPerSession:1,maxConcurrentUploadsPerHost:this.runtime.bounds.maxHostSessions,uploadDeadlineMs:5_000},camera:this.state(actor)};
  }

  subject(actor:VisualActor,input:VisualSubjectRequest):VisualSubjectResponse{
    const profile='lifestream.conversational-vision.subject.v1' as const;
    const authority=this.options.attribution;
    if(!authority||!this.state(actor).currentObservationUsable)return {profile,status:'unavailable'};
    if(input.operation==='review'){
      const review=authority.review(actor);
      return review?{profile,status:'review',...review}:{profile,status:'unavailable'};
    }
    return {profile,status:authority.confirmSubject(actor,input)?'queued':'unavailable'};
  }

  browserOffer(actor:VisualActor,versions:readonly string[]){
    const scope=this.scope(actor),capabilities=this.capabilities(actor,versions);
    const source=scope&&capabilities.available?this.options.browserSource?.(scope)??null:null;
    if(source&&!same(scope,this.scope(actor)))throw new VisualAdmissionError('scope_changed');
    return {capabilities,source:source&&scope&&this.options.attribution?.supportsReview(scope)?{...source,subjectReview:true as const}:source};
  }

  camera(actor: VisualActor, input: CameraInput) {
    try{return this.applyCamera(actor,input);}catch(error){this.lifecycleJournal.record(actor,{kind:'cameraRejected',reason:error instanceof VisualAdmissionError?error.reason:'host_processing_failed',metadata:input});throw error;}
  }
  private applyCamera(actor:VisualActor,input:CameraInput){
    const key = JSON.stringify([actor.principalId,actor.sessionId,actor.assistantId,input.idempotencyKey]);
    const prior = this.commands.get(key);
    if (prior) {
      if (!same(prior.input,input)) throw new VisualAdmissionError('stale_revision');
      const current=this.runtime.cameraStateFor(actor.sessionId,actor.principalId,actor.assistantId);
      if(input.action!=='stop'&&current.leaseId&&prior.leaseId!==current.leaseId)throw new VisualAdmissionError('stale_lease');
      return current;
    }
    let result: ReturnType<VisualAdmission['cameraState']>;
    let cameraScope:VisualScope|null=null;
    if (input.action === 'stop') {
      if (!input.leaseId) throw new VisualAdmissionError('stale_lease');
      this.runtime.stop(actor.sessionId,input.leaseId,actor.principalId,actor.assistantId);
      result = this.runtime.cameraStateFor(actor.sessionId,actor.principalId,actor.assistantId);
    } else {
      const scope = this.scope(actor);
      if (!scope) throw new VisualAdmissionError('source_unavailable');
      cameraScope=scope;
      const source = this.options.sourceFor(actor,scope.endpointId);
      if(!source?.connected||source.bindingRef!==scope.sourceBindingRef||source.configurationRevision!==scope.captureConfigurationRevision)throw new VisualAdmissionError('source_unavailable');
      if (!input.challengeId || !input.endpointClockId || input.endpointReceivedMonotonicMs === undefined) throw new VisualAdmissionError('clock_challenge_invalid');
      const clock = {expectedRevision:input.expectedRevision,challengeId:input.challengeId,endpointClockId:input.endpointClockId,endpointReceivedMonotonicMs:input.endpointReceivedMonotonicMs};
      const transaction=this.options.beginCapture?.(scope,input.action,input.leaseId);
      try{
        const authority=this.options.captureAuthority(actor,scope);
        if(!authority.sourceConnected)throw new VisualAdmissionError('source_unavailable');
        result=input.action==='enable'?this.runtime.enable(scope,clock,authority):this.runtime.renew(scope,input.leaseId??'',clock,authority);
        if(transaction&&!transaction.accept(result)){
          if(result.leaseId)this.runtime.stop(actor.sessionId,result.leaseId,actor.principalId,actor.assistantId);
          throw new VisualAdmissionError('lease_conflict');
        }
      }catch(error){
        transaction?.rollback();
        // This read retires lost authority, while an old failed renewal
        // cannot withdraw a newer lease with valid resource custody.
        if(transaction)this.runtime.cameraStateFor(actor.sessionId,actor.principalId,actor.assistantId);
        throw error;
      }
      if(source.audienceSourceId&&this.audience()?.configuredCameraSource(source.audienceSourceId)){
        const lane:CameraLane={actor:{...actor},scope,binding:{sourceId:source.audienceSourceId,sourceBindingRef:scope.sourceBindingRef,configurationRevision:scope.captureConfigurationRevision,leaseId:result.leaseId!,captureEpoch:result.clockMappingId!}};
        this.cameras.set(actor.sessionId,lane);
        try{this.audience()!.beginCamera(this.identity(lane),lane.binding);}catch{this.runtime.invalidate(actor.sessionId);throw new VisualAdmissionError('permission_denied');}
        result=this.runtime.cameraStateFor(actor.sessionId,actor.principalId,actor.assistantId);
      }
    }
    if (input.action === 'renew') { this.options.attribution?.invalidate(actor.sessionId);this.observations.invalidate(actor.sessionId); this.onContextChanged(); }
    this.commands.set(key,{input:structuredClone(input),leaseId:result.leaseId});
    if (this.commands.size > 256) this.commands.delete(this.commands.keys().next().value!);
    this.lifecycleJournal.record(actor,{kind:input.action==='enable'?result.captureActive?'cameraEnabled':'cameraEnableInactive':input.action==='renew'?result.captureActive?'cameraRenewed':'cameraRenewInactive':result.captureActive?'cameraStopNoop':'cameraInactiveObserved',scope:cameraScope,leaseId:input.action==='stop'?input.leaseId??null:result.leaseId,clockMappingId:result.clockMappingId,captureActive:result.captureActive,reason:input.action==='stop'?result.captureActive?'stale_lease':'stop':result.reason});
    return result;
  }

  async batch(actor: VisualActor, meta: BatchMeta, parts: ReadonlyMap<string,Uint8Array>, copied?:()=>void) {
    let admitted=false;
    try{return await this.processBatch(actor,meta,parts,()=>{admitted=true;},copied);}
    catch(error){this.lifecycleJournal.record(actor,{kind:admitted?'batchFailed':'batchRejected',reason:error instanceof VisualAdmissionError?error.reason:'host_processing_failed',metadata:meta});throw error;}
  }
  private async processBatch(actor:VisualActor,meta:BatchMeta,parts:ReadonlyMap<string,Uint8Array>,onAdmitted:()=>void,copied?:()=>void){
    const scope = this.scope(actor);
    if (!scope) { this.runtime.stop(actor.sessionId,meta.leaseId,actor.principalId,actor.assistantId); throw new VisualAdmissionError('scope_changed'); }
    let authority:CaptureAuthority;
    try { authority=this.options.captureAuthority(actor,scope); } catch { this.runtime.stop(actor.sessionId,meta.leaseId,actor.principalId,actor.assistantId); throw new VisualAdmissionError('permission_denied'); }
    if (!authority.sourceConnected || !authority.devicePermission || !authority.hostCaptureLease || !authority.interpretationAllowed || !authority.foregroundVisible || (this.options.provider?.dataEgressClass==='configuredRemote'&&!authority.remoteEgressAllowed)) {
      this.runtime.stop(actor.sessionId,meta.leaseId,actor.principalId,actor.assistantId); throw new VisualAdmissionError('permission_denied');
    }
    if(this.state(actor).reason==='provider_unavailable')throw new VisualAdmissionError('provider_unavailable');
    if (!Array.isArray(meta.frames) || meta.frames.length !== parts.size || meta.frames.length > this.runtime.bounds.maxFramesPerBatch || meta.frames.some(frame => !parts.has(frame.frameId))) throw new VisualAdmissionError('frame_invalid');
    const frames: VisualFrame[] = meta.frames.map(frame => ({...frame,bytes:parts.get(frame.frameId)!}));
    const admitted = this.runtime.submit(scope,meta.leaseId,meta.endpointClockId,frames,meta.correlationId);
    onAdmitted();
    this.lifecycleJournal.record(actor,{kind:'batchAdmitted',provenance:admitted.provenance,frames});
    copied?.();
    const result = await admitted.completion;
    const deferred=this.runtime.isAdmissionDeferral(result);
    let disposition:VisualPublicationReceipt['disposition']='discarded',reason:VisualPublicationReceipt['reason']='scope_changed';
    let publication:VisualAdmissionProvenance|null=null;
    try {
    // Only host provenance and snapshotted provider evidence enter this volatile
    // text cache. An old completion cannot publish or erase a successor view.
    if (this.runtime.provenanceCurrent(admitted.provenance)) {
      if(this.state(actor).reason==='provider_unavailable'){reason='provider_unavailable';return this.receipt(admitted,result);}
      let source=admitted.provenance;
      const lane=this.cameras.get(actor.sessionId);
      if(lane&&lane.binding.leaseId===source.leaseId&&!deferred){
        lane.incoming=source;
        const count=result.status==='complete'?result.humanCount:undefined,now=(this.options.utcMs??Date.now)();
        const accepted=count&&this.audience()?.observeCamera(this.identity(lane),lane.binding,{
          evidenceRef:source.requestId,sequence:source.hostSequence,value:count.classification,
          capturedAtEarliest:new Date(source.capturedAtEarliestMs).toISOString(),capturedAtLatest:new Date(source.capturedAtLatestMs).toISOString(),
          interpretedAt:new Date(now).toISOString(),expiresAt:new Date(source.capturedAtEarliestMs+2000).toISOString(),
          declaredFieldOfView:count.fieldOfView,coverage:count.coverage,confidence:count.confidence,
          limitations:[...count.limitations],uncertaintyReasons:count.classification==='uncertain'||count.coverage!=='frameOnly'?['Camera count or coverage is uncertain.']:[]
        });
        if(!accepted)this.audience()?.withdrawCameraEvidence(this.identity(lane),lane.binding);
        const current=lane.incoming;lane.incoming=undefined;
        if(!current||!this.runtime.provenanceCurrent(current)){reason='audience_rebind_failed';return this.receipt(admitted,result);}
        source=current;
      }
      if (result.status==='complete' && result.observations.length) {
        const interpretedAtMs=(this.options.utcMs ?? Date.now)();
        const batch={scope:source.scope,leaseId:source.leaseId,sequence:source.hostSequence,
          requestId:source.requestId,provider:source.provider,capturedAtEarliestMs:source.capturedAtEarliestMs,
          capturedAtLatestMs:source.capturedAtLatestMs,receivedAtMs:source.receivedAtMs,
          interpretedAtMs,observations:result.observations};
        const published=!this.sourceRetired(batch.scope,batch.observations.map(o=>o.observationId))&&this.observations.publish(batch);
        if(published){
          if(lane)lane.scene=source;publication=source;disposition='published';reason='published';
          // Current host publication, never the lossy diagnostic receipt. The
          // worker rechecks this closure after optional scheduling/content hooks.
          const retainedSource=source;
          const memoryPublication:VisualMemoryPublication=Object.freeze({batch:freezeMemorySource(structuredClone(batch)),freshUntilMs:source.capturedAtEarliestMs+this.runtime.bounds.freshnessMs,isCurrent:()=>{
            if(this.closed||!this.runtime.provenanceCurrent(retainedSource))return false;
            const latest=this.observations.availability(retainedSource.scope,retainedSource.leaseId);
            return latest?.sourceRevision===retainedSource.hostSequence;
          }});
          this.options.attribution?.publish(memoryPublication);
          try{const selection=this.options.memorySelection?.(memoryPublication);if(selection&&memoryPublication.isCurrent())this.onMemoryPublication(memoryPublication,selection);}catch{/* Memory does not fail transient conversation. */}
        }
        else {
          reason=interpretedAtMs>=source.capturedAtEarliestMs+this.runtime.bounds.freshnessMs?'observation_expired':'observation_not_admitted';
          if(lane)lane.scene=undefined;this.observations.invalidate(actor.sessionId); this.onContextChanged();
        }
      } else if (result.status==='empty' || result.status==='complete' || deferred) {
        this.observations.withdrawCurrent(actor.sessionId);
        disposition=deferred?'deferred':'withdrawn';reason=deferred?'scheduler_deferral':'no_observations';
      } else { reason='perception_unsuccessful';if(lane)lane.scene=undefined;this.observations.invalidate(actor.sessionId); this.onContextChanged(); }
    }
    return this.receipt(admitted,result);
    } catch(error) {reason='host_processing_failed';throw error;}
    finally {this.recordPublication(admitted.provenance,result,publication,disposition,reason);}
  }
  private receipt(admitted:{requestId:string;queued:boolean},result:Awaited<ReturnType<VisualAdmission['submit']>['completion']>){
    // Internal count evidence is not an extension of the closed HTTP v1 shape.
    const {requestId,status,observations,reason}=result;
    return {requestId:admitted.requestId,queued:admitted.queued,result:{requestId,status,observations,reason}};
  }

  contextAvailability(actor:VisualActor,binding:{expectedConversationId:string;expectedRelationshipId:string|null}) {
    const scope=this.scope(actor),state=this.state(actor);
    if(!scope||scope.conversationId!==binding.expectedConversationId||scope.relationshipId!==binding.expectedRelationshipId||!state.captureActive||!state.currentObservationUsable||!state.leaseId)return null;
    return this.observations.availability(scope,state.leaseId);
  }

  prepareContext(actor:VisualActor,input:Omit<Parameters<VisualObservationStore['prepare']>[0],'scope'|'leaseId'>&{expectedConversationId:string;expectedRelationshipId:string|null}):PreparedVisualContext|null {
    return this.selectContext(actor,input).view;
  }
  selectContext(actor:VisualActor,input:Omit<Parameters<VisualObservationStore['prepare']>[0],'scope'|'leaseId'>&{expectedConversationId:string;expectedRelationshipId:string|null}):VisualContextSelection {
    const scope=this.scope(actor),state=this.state(actor);
    if (!scope || scope.conversationId!==input.expectedConversationId || scope.relationshipId!==input.expectedRelationshipId) return unavailableVisualSelection('scope_unavailable');
    if (state.reason==='provider_unavailable'||state.reason==='unconfigured') return unavailableVisualSelection('provider_unavailable');
    if (!state.captureActive || !state.leaseId) return unavailableVisualSelection('capture_unavailable');
    const history=this.options.attribution?.select(scope,state.leaseId)??null;
    const selection=this.observations.select({...input,scope,leaseId:state.leaseId,history}),view=selection.view;
    if(view&&!state.currentObservationUsable)return unavailableVisualSelection('withdrawn');
    if (view && !this.viewExpiries.has(view.expiresAtMs)) {
      // One deadline per capture time, not per request. This also fences queued
      // endpoint playback after synthesis has ended, with bounded timer state.
      if (this.viewExpiries.size>=32) return unavailableVisualSelection('expiry_capacity');
      const timer=setTimeout(()=>{this.viewExpiries.delete(view.expiresAtMs);this.lifecycleJournal.record(actor,{kind:'contextExpired',scope:view.scope,leaseId:view.leaseId,requestId:view.requestId,hostSequence:view.sourceRevision,reason:'expired'});this.onContextChanged();},
        Math.max(1,Math.ceil(view.expiresAtMs-(this.options.utcMs ?? Date.now)())));
      timer.unref();this.viewExpiries.set(view.expiresAtMs,timer);
    }
    return selection;
  }
  contextCurrent(view:PreparedVisualContext) { return this.observations.isCurrent(view); }
  markContextUsed(view:PreparedVisualContext) { this.observations.markUsed(view); }

  state(actor: VisualActor) {
    const state=this.runtime.cameraStateFor(actor.sessionId,actor.principalId,actor.assistantId);
    if(state.leaseId&&state.reason==='provider_unavailable'&&!this.unavailableLeases.has(state.leaseId)){
      // Guard before synchronous audience callbacks, which may inspect state.
      // Availability recovery requires fresh evidence; it cannot revive a view.
      this.unavailableLeases.add(state.leaseId);
      const lane=this.cameras.get(actor.sessionId);
      if(lane){lane.scene=undefined;lane.incoming=undefined;}
      this.observations.invalidate(actor.sessionId);
      try{if(lane)this.audience()?.withdrawCameraEvidence(this.identity(lane),lane.binding);}
      finally{this.onContextChanged();}
      return this.runtime.cameraStateFor(actor.sessionId,actor.principalId,actor.assistantId);
    }
    if(state.leaseId&&state.reason!=='provider_unavailable')this.unavailableLeases.delete(state.leaseId);
    return state;
  }
  private sourceKey(owner:Pick<VisualScope,'principalId'|'assistantId'|'relationshipId'>,id:string){return JSON.stringify([owner.principalId,owner.assistantId,owner.relationshipId,id]);}
  private sourceRetired(owner:Pick<VisualScope,'principalId'|'assistantId'|'relationshipId'>,ids:readonly string[]){
    const now=(this.options.monotonicMs??(()=>performance.now()))();for(const [key,expiry] of this.retiredSources)if(expiry<=now)this.retiredSources.delete(key);
    return now<this.allSourcesRetiredUntil||ids.some(id=>this.retiredSources.has(this.sourceKey(owner,id)));
  }
  retireMemorySource(owner:Pick<VisualScope,'principalId'|'assistantId'|'relationshipId'>,ids:readonly string[]){
    this.sourceRetired(owner,[]);const now=(this.options.monotonicMs??(()=>performance.now()))();
    if(ids.length>8||this.retiredSources.size+ids.length>128){this.observations.clear();this.retiredSources.clear();this.allSourcesRetiredUntil=now+this.runtime.bounds.freshnessMs;}
    else for(const id of ids)this.retiredSources.set(this.sourceKey(owner,id),now+this.runtime.bounds.freshnessMs);
    this.observations.invalidateSources(owner,ids);this.onContextChanged();
  }
  invalidate(sessionId: string) { this.options.attribution?.invalidate(sessionId);this.observations.invalidate(sessionId); this.cancelUpload(sessionId); this.runtime.invalidate(sessionId); this.onContextChanged(); }
  reset() { try{this.options.attribution?.clear();this.publications.length=0;this.turnJournal.reset();for (const timer of this.viewExpiries.values()) clearTimeout(timer); this.viewExpiries.clear(); this.observations.clear(); this.onContextChanged(); for (const upload of this.uploads.values()) upload.abort(); this.runtime.close();}finally{this.lifecycleJournal.reset();} }
  close() { this.closed=true;try{this.reset();}finally{this.turnJournal.close();this.lifecycleJournal.close();} }
}
