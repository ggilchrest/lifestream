import {createHash} from 'node:crypto';
import {isDeepStrictEqual as same} from 'node:util';
import type {BrowserVisionSource} from '@lifestream/contracts/visual-input';
import {VisualAdmissionError,type CameraState,type CaptureAuthority} from '@lifestream/runtime/perception/admission';
import type {VisualScope,VisualPerceptionProvider,VisualPerceptionResult} from '@lifestream/runtime/perception/port';
import type {BackgroundWork,BackgroundResult} from '@lifestream/runtime/understanding/coordinator';
import {ProductionCameraBinding,type AcceptedCameraLease,type CameraReservation,type CameraResourceBroker} from './production-camera-binding.ts';
import type {SubjectAuthority} from './visual-attribution.ts';
import type {VisualActor,VisualInputOptions,VisualSource} from './visual-input.ts';

export type ConversationCameraSource=Readonly<{
  resourceId:string;bindingRef:string;revision:number;label:string;
  /** SHA-256 over the UTF-8 origin-scoped media device ID. Never supply a raw ID. */
  deviceDigest:string;
  audienceSourceId?:string;
}>;
export type ConversationVisionConfiguration=Readonly<{
  purpose:'conversation';
  broker:CameraResourceBroker;
  provider:VisualPerceptionProvider;
  /** A deployment must explicitly select its resource and route. */
  selected:(actor:VisualActor,endpointId:string)=>ConversationCameraSource|null;
  policy:(scope:VisualScope)=>Pick<CaptureAuthority,'interpretationAllowed'|'remoteEgressAllowed'|'foregroundVisible'>;
  priority:{sharedInference:false}|{sharedInference:true;providerPreemptionBoundMs:number;providerSlotReleaseBoundMs:number};
  subjectAuthority?:SubjectAuthority;
  countVisualTokens?:VisualInputOptions['countVisualTokens'];
}>;
export type ConversationVisionHost={
  scopeFor:VisualInputOptions['scopeFor'];
  run:(work:BackgroundWork<VisualPerceptionResult>)=>Promise<BackgroundResult>;
  idle:()=>boolean;
  utcMs?:()=>number;monotonicMs?:()=>number;
};
type Entry={scope:VisualScope;reservation:CameraReservation;controller:AbortController;accepted?:AcceptedCameraLease;pending:boolean};
const exactExceptAudience=(left:VisualScope,right:VisualScope)=>same({...left,audienceRevision:right.audienceRevision},right);
const digest=(input:unknown)=>createHash('sha256').update(JSON.stringify(input)).digest('hex');
const actor=(s:VisualScope):VisualActor=>({assistantId:s.assistantId,principalId:s.principalId,sessionId:s.sessionId});
const deny=()=>new VisualAdmissionError('permission_denied');

/** One optional, deployment-supplied conversation camera. No capture or
 * reservation at construction, capability discovery, login or conversation start. */
export function bindConversationVision(config:ConversationVisionConfiguration,host:ConversationVisionHost):VisualInputOptions{
  const {broker,provider,priority}=config;
  if(config.purpose!=='conversation'||!broker||!provider?.supportsCancellation||
     !['localOnly','configuredRemote'].includes(provider.dataEgressClass)||
     typeof priority?.sharedInference!=='boolean'||typeof config.selected!=='function'||typeof config.policy!=='function'||
     !['resource','acquireLease','lease','releaseLease','assertLease','renewLease'].every(k=>typeof broker[k as keyof CameraResourceBroker]==='function')){
    throw Error('A complete camera resource broker, interpretation route, priority and purpose are required');
  }
  const utc=host.utcMs??Date.now,mono=host.monotonicMs??(()=>performance.now());
  const held=new Map<string,Entry>(),preparing=new Set<string>();
  const identity=[provider.id,provider.version,provider.dataEgressClass] as const;
  function selection(who:VisualActor,endpointId:string){
    try{
      const source=config.selected(who,endpointId);
      if(!source||!source.resourceId||!source.bindingRef||!Number.isSafeInteger(source.revision)||source.revision<1||
        !source.label?.trim()||source.label.length>80||/[\u0000-\u001f\u007f]/u.test(source.label)||
        !/^[a-f0-9]{64}$/u.test(source.deviceDigest)||!same(identity,[provider.id,provider.version,provider.dataEgressClass]))return null;
      const resource=broker.resource(source.resourceId);
      if(resource.resourceId!==source.resourceId||resource.kind!=='camera'||resource.removed||resource.health!=='healthy'||!resource.capabilities.includes('capture'))return null;
      const permission:BrowserVisionSource['permission']=resource.permissionStatus==='granted'?'granted':resource.permissionStatus==='denied'?'denied':'unknown';
      const bindingDigest=digest([endpointId,source.bindingRef,source.resourceId,source.deviceDigest,source.revision,source.label,source.audienceSourceId,identity]);
      return {source,permission,bindingDigest};
    }catch{return null;}
  }
  function sourceFor(who:VisualActor,endpointId:string):VisualSource|null{
    const value=selection(who,endpointId);
    if(!value)return null;
    return {connected:true,bindingRef:value.bindingDigest,configurationRevision:value.source.revision,
      ...(value.source.audienceSourceId?{audienceSourceId:value.source.audienceSourceId}:{})};
  }
  function authorized(scope:VisualScope){
    try{
      const current=host.scopeFor(actor(scope)),chosen=selection(actor(scope),scope.endpointId);
      if(!current||!chosen||chosen.permission!=='granted'||!exactExceptAudience(scope,{...current,sourceBindingRef:chosen.bindingDigest,captureConfigurationRevision:chosen.source.revision}))return null;
      const permissions=config.policy({...scope,audienceRevision:current.audienceRevision});
      if(permissions.interpretationAllowed!==true||permissions.foregroundVisible!==true||
        provider.dataEgressClass==='configuredRemote'&&permissions.remoteEgressAllowed!==true)return null;
      return {source:chosen.source,permissions};
    }catch{return null;}
  }
  const physical=new ProductionCameraBinding({
    broker,now:utc,monotonicMs:mono,
    selection:scope=>{
      const source=authorized(scope)?.source;
      return source?{resourceId:source.resourceId,permission:'granted',configurationRevision:source.revision,sourceBindingRef:scope.sourceBindingRef}:null;
    },
    scopeCurrent:scope=>!!authorized(scope),
    hostLeaseCurrent:(scope,lease)=>{
      const e=held.get(scope.sessionId);
      return !!e&&same(e.scope,scope)&&same(e.accepted,lease);
    }
  });
  function release(entry:Entry){
    if(held.get(entry.scope.sessionId)===entry)held.delete(entry.scope.sessionId);
    entry.controller.abort();
  }
  function hasCapture(scope:VisualScope){
    const entry=held.get(scope.sessionId);
    if(!entry||!exactExceptAudience(entry.scope,scope))return false;
    return entry.accepted?physical.current(entry.reservation,entry.accepted):entry.pending&&physical.prepared(entry.reservation);
  }
  function begin(scope:VisualScope,action:'enable'|'renew',leaseId?:string){
    if(!authorized(scope))throw deny();
    const session=scope.sessionId;
    let entry=held.get(session);
    if(action==='enable'){
      if(entry||preparing.has(session))throw new VisualAdmissionError('lease_conflict');
      const controller=new AbortController();
      preparing.add(session);
      try{
        const reservation=physical.prepare(scope,controller.signal);
        entry={scope:structuredClone(scope),reservation,controller,pending:true};
        held.set(session,entry);
      }catch{controller.abort();throw new VisualAdmissionError('lease_conflict');}
      finally{preparing.delete(session);}
    }else{
      if(!entry||!entry.accepted||entry.accepted.leaseId!==leaseId||entry.pending)throw new VisualAdmissionError('stale_lease');
      if(!hasCapture(scope))throw deny();
      entry.pending=true;
    }
    const original=entry,previous=entry.accepted;
    return {
      accept(state:CameraState){
        if(held.get(session)!==original||!original.pending||!state.captureActive||!state.leaseId||!state.clockMappingId||state.expiresAtMonotonicMs===null)return false;
        const remaining=Math.floor(state.expiresAtMonotonicMs-mono());
        if(remaining<1||remaining>60_000)return false;
        const accepted={leaseId:state.leaseId,clockMappingId:state.clockMappingId,expiresAt:utc()+remaining};
        original.accepted=accepted;
        const ok=previous?physical.renew(original.reservation,accepted,previous):physical.adopt(original.reservation,accepted);
        original.pending=false;
        return ok&&held.get(session)===original&&hasCapture(scope);
      },
      rollback(){
        if(held.get(session)!==original)return;
        if(!previous||original.accepted!==previous)release(original);
        else original.pending=false;
      }
    };
  }
  const scheduled:VisualPerceptionProvider={
    id:provider.id,version:provider.version,mediaTypes:[...provider.mediaTypes],supportsCancellation:true,
    supportsMultipleFrames:provider.supportsMultipleFrames,supportsTemporalInput:provider.supportsTemporalInput,
    dataEgressClass:provider.dataEgressClass,
    healthy:()=>same(identity,[provider.id,provider.version,provider.dataEgressClass])&&provider.healthy(),
    async interpret(request,signal){
      const {scope,leaseId,requestId}=request;
      const current=()=>!signal.aborted&&held.get(scope.sessionId)?.accepted?.leaseId===leaseId&&hasCapture(scope);
      let admitted=false,result:VisualPerceptionResult|undefined;
      const work=await host.run({key:'conversation-vision:'+requestId,deadlineAt:request.deadlineAtMs,
        priority:'P1',sharedInference:priority.sharedInference,
        ...(priority.sharedInference?{providerPreemptionBoundMs:priority.providerPreemptionBoundMs,providerSlotReleaseBoundMs:priority.providerSlotReleaseBoundMs}:{}),
        current,admitOnce:()=>{if(admitted||!current())return false;admitted=true;return true;},
        steps:[async cancel=>{
          const combined=AbortSignal.any([signal,cancel]);
          if(!current()||combined.aborted)throw deny();
          return provider.interpret(request,combined);
        }],
        publish:value=>{if(!current())return false;result=value;return true;}
      });
      if(work.state==='published'&&result&&current())return result;
      return {requestId,status:'cancelled',observations:[],reason:work.state==='suppressed'?'foreground_priority':'cancelled'};
    }
  };
  return {
    scopeFor:host.scopeFor,sourceFor,provider:scheduled,optionalWorkReady:host.idle,utcMs:utc,monotonicMs:mono,
    ...(config.countVisualTokens?{countVisualTokens:config.countVisualTokens}:{}),
    browserSource:scope=>{
      const chosen=selection(actor(scope),scope.endpointId);
      if(!chosen||chosen.bindingDigest!==scope.sourceBindingRef)return null;
      return {profile:'lifestream.conversational-vision.browser.v1',endpointId:scope.endpointId,sessionRevision:scope.sessionRevision,
        sourceRevision:chosen.source.revision,bindingDigest:chosen.bindingDigest,deviceDigest:chosen.source.deviceDigest,
        label:chosen.source.label,permission:chosen.permission,interpretation:provider.dataEgressClass};
    },
    beginCapture:begin,
    captureAuthority:(_who,scope)=>{
      const grant=authorized(scope);
      return {sourceConnected:!!grant,devicePermission:!!grant,hostCaptureLease:!!grant&&hasCapture(scope),
        interpretationAllowed:!!grant,remoteEgressAllowed:grant?.permissions.remoteEgressAllowed===true,foregroundVisible:!!grant};
    },
    releaseCapture:(_who,scope,id)=>{
      const entry=held.get(scope.sessionId);
      if(entry&&exactExceptAudience(entry.scope,scope)&&(entry.accepted?.leaseId===id||!entry.accepted&&entry.pending))release(entry);
    }
  };
}
