import {randomUUID} from 'node:crypto';
import {DESKTOP_SESSION_LIMITS as limits,validateDesktopRequestAgainstSession,type DesktopSession,
 type OperationRequest,type OperationResult,type SessionEvent,type Owner} from '@lifestream/contracts/desktop-session';
import {workspaceRecord,type WorkspaceBinding,type HostSnapshot,type HostFence,type HostAuthority,
 type TaskAdmission,type TaskExecution,type HostTicket,type HumanInput} from '@lifestream/contracts/desktop-workspace';
import {DesktopSessionStore,type DesktopProjection,type DesktopJournalWrite} from '@lifestream/storage-sqlite';
import {DesktopError,admitHost,ensure,faultCode,readHost,reply,sameRun,sameScope,sameSubject,version,within,
 type DesktopHost,type DesktopCaller,type DesktopCode} from './desktop-host.ts';

type Request=OperationRequest;
type Session=DesktopSession;
export type DesktopRoute={clientInstanceId:string;viewerId:string;surfaceId:string;current:()=>boolean};
export type Supervision={caller:DesktopCaller;admission:TaskAdmission;current:()=>boolean;observed:(state:unknown)=>void};
type Lease={caller:DesktopCaller;ticket:HostTicket;deadline:number;route?:DesktopRoute;sequence:number;renewal:number;
  renewAt:number;renewing:boolean;task?:Supervision};
type Options={host:DesktopHost;store:DesktopSessionStore;now:()=>number;monotonic:()=>number;
  invalidate:(clientId?:string)=>void;trusted:()=>boolean};
const sourceOf=(binding:WorkspaceBinding,status:HostSnapshot)=>({installationId:binding.installationId,
 processInstanceId:status.processInstanceId,runId:status.runId});
const run=(s:HostSnapshot)=>({resourceGroupId:s.resourceGroupId,sessionEpoch:s.sessionEpoch,processInstanceId:s.processInstanceId,runId:s.runId});
const changed=(a:unknown,b:unknown)=>JSON.stringify(a)!==JSON.stringify(b);
const stamp=(ms:number)=>new Date(ms).toISOString();

function visible(binding:WorkspaceBinding,s:HostSnapshot){
 const surfaces:Session['surfaces']=[];
 const capabilities=new Set<Session['capabilities'][number]>();
 for(const b of binding.surfaces){
  if(!b.view)continue;
  const actual=s.surfaces.find(surface=>surface.surfaceId===b.surfaceId)!;
  const view=actual.isolated&&actual.ready&&actual.streamReady&&s.health.container==='ready'&&
    s.health.display==='ready'&&s.health.stream==='ready'&&s.health.source==='ready';
  if(view){
   capabilities.add('observeVideo');capabilities.add('fullscreen');
   if(b.audio&&actual.audioReady&&s.health.audio==='ready')capabilities.add('observeAudio');
   if(b.control&&canInput(s,b.surfaceId)){capabilities.add('pointer');capabilities.add('keyboard');}
  }
  surfaces.push({kind:b.kind,surfaceId:b.surfaceId,sourceBindingId:b.sourceBindingId,sourceRevision:actual.sourceRevision,
   title:b.kind==='browser'?'Browser':'Desktop',availability:view?'ready':'unavailable',
   reasonCode:view?null:actual.reasonCode??'sourceUnavailable'});
 }
 return {surfaces,capabilities:[...capabilities],health:structuredClone(s.health)};
}
function canInput(s:HostSnapshot,surfaceId:string){
 const item=s.surfaces.find(row=>row.surfaceId===surfaceId);
 return !s.recoveryRequired&&item?.ready&&item.adapterReady&&item.isolated&&
  [s.health.container,s.health.display,s.health.source,s.health.guard,s.health.saveStorage,s.health.bridge].every(status=>status==='ready');
}
export class DesktopControl{
 readonly binding:WorkspaceBinding;
 readonly host:DesktopHost;
 readonly store:DesktopSessionStore;
 private readonly opts:Options;
 private last!:HostSnapshot;
 private row!:DesktopProjection;
 private pending:{id:string;current:()=>boolean}|undefined;
 private lease:Lease|undefined;
 private automation:Supervision|undefined;
 private changing=0;
 private stopped=false;
 private refreshing:Promise<void>|undefined;
 private stopHost?:()=>void;
 private retiring:Promise<void>|undefined;
 private lastRead=0;
 constructor(options:Options){
  this.opts=options;this.host=options.host;this.binding=admitHost(options.host);this.store=options.store;
 }
 private date(){return stamp(Math.max(this.opts.now(),Date.parse(this.row?.session.updatedAt??'1970-01-01T00:00:00Z')));}
 get session(){return this.row.session;}
 get snapshot(){return this.last;}
 get position(){return this.row.sequence;}
 get activeTask(){return this.automation;}
 get controllingViewer(){return this.lease?.route?.viewerId;}
 get confirmed(){return !!this.lease&&this.valid(this.lease);}
 private hostCurrent(){
  try{return !this.stopped&&this.opts.trusted()&&this.host.active&&!changed(this.binding,this.host.binding);}catch{return false;}
 }
 allows(caller:DesktopCaller){
  try{return sameScope(this.binding,caller.subject)&&this.hostCurrent()&&caller.current(this.binding.assistantId);}
  catch{return false;}
 }
 private valid(lease:Lease){
  return this.lease===lease&&!this.pending&&this.opts.monotonic()<lease.deadline&&
   Date.parse(this.session.owner?.expiresAt??'')>this.opts.now()&&this.allows(lease.caller)&&
   (lease.route?lease.route.current():lease.task?.current()===true)&&this.lease===lease&&
   this.opts.monotonic()<lease.deadline&&this.opts.now()<Date.parse(this.session.owner?.expiresAt??'');
 }
 private save(next:Session,type:SessionEvent['type'],command?:DesktopJournalWrite,extra:Partial<Parameters<DesktopSessionStore['commit']>[0]>={}){
  this.row=this.store.commit({source:sourceOf(this.binding,this.last),before:this.row,session:next,type,...extra,...(command?{command}:{})});
 }
 record(caller:DesktopCaller,r:Request,result:OperationResult,
    details:{attach?:Parameters<DesktopSessionStore['commit']>[0]['attach'];detach?:string;settle?:boolean}={}){
  const {attach,detach,settle}=details;
  this.row=this.store.commit({before:this.row,source:sourceOf(this.binding,this.last),session:this.session,
   command:{subject:caller.subject,request:r,result,...(settle?{settle}: {})},...(attach?{attach}:{}),...(detach?{detach}:{})});
  return result;
 }
 private async inspect(){
  ensure(this.hostCurrent(),'sourceUnavailable');
  const state=readHost(await within(this.host.status(),1500),this.binding);
  ensure(this.hostCurrent(),'sourceUnavailable');
  return structuredClone(state);
 }
 async initialize(){
  const b=this.binding,s=this.last=await this.inspect();
  this.lastRead=this.opts.monotonic();
  const prior=this.store.group(b.installationId,b.resourceGroupId);
  if(prior){
   const p=prior.session;
   ensure(p.assistantId===b.assistantId&&p.effectiveUserId===b.effectiveUserId&&p.workspaceId===b.workspaceId&&
    p.endpointRef===b.endpointRef&&s.sessionEpoch>=p.sessionEpoch,'scopeChanged');
   if(prior.runId!==s.runId||prior.processInstanceId!==s.processInstanceId)ensure(s.sessionEpoch>p.sessionEpoch,'staleEpoch');
   this.row=prior;
   await this.revoke('restart',true);
   this.reconcileLedger();
  }else{
   const next:Session={...version,sessionId:randomUUID(),workspaceId:b.workspaceId,resourceGroupId:b.resourceGroupId,
    effectiveUserId:b.effectiveUserId,assistantId:b.assistantId,endpointRef:b.endpointRef,
    sessionEpoch:s.sessionEpoch,ownershipRevision:s.ownershipRevision,controlEpoch:s.controlEpoch,owner:null,
    state:s.leaseId||s.recoveryRequired||!s.neutral?'recoveryRequired':s.surfaces.some(item=>item.ready)?'observing':'unavailable',
    updatedAt:stamp(this.opts.now()),...visible(b,s)};
   this.row=this.store.commit({before:null,source:sourceOf(b,s),session:next,type:'stateChanged'});
   if(s.leaseId||!s.neutral)await this.revoke('unexpectedOwner',true);
  }
  this.stopHost=this.host.subscribe(()=>{void this.revoke('hostLost',true);});
 }
 private reconcileLedger(){
  const s=this.last;
  for(const {request,subject} of this.store.unsettled(this.session.sessionId)){
   // Re-read the physical owner. Never replay an outstanding command.
   // A restart cancels old input authority regardless of its old response.
   if(!s.neutral||s.leaseId||s.recoveryRequired)continue;
   const result=request.operation==='pause'&&this.session.state==='paused'
    ?reply(this.session,request,'completed',{pauseReceiptId:request.operationId})
    :reply(this.session,request,'rejected',null,'recoveryRequired');
   this.save(this.session,'operationCompleted',{request,subject,result,settle:true});
  }
 }
 refresh(){
  if(this.refreshing)return this.refreshing;
  const work=this.sync().finally(()=>{if(this.refreshing===work)this.refreshing=undefined;});
  this.refreshing=work;return work;
 }
 private async sync(){
  if(this.pending||this.retiring||this.session.state==='recoveryRequired')return;
  const epoch=this.changing;
  let s:HostSnapshot;
  try{s=await this.inspect();}catch(error){await this.revoke('hostUnavailable',true);throw error;}
  if(epoch!==this.changing||this.pending||this.retiring||this.stopped)return;
  const previous=this.last,projection=this.session;
  this.lastRead=this.opts.monotonic();
  if(!sameRun(s,previous)){
   ensure(s.sessionEpoch>previous.sessionEpoch,'staleEpoch');
   this.last=s;await this.revoke('restart',true);this.reconcileLedger();return;
  }
  const prior=visible(this.binding,previous),next=visible(this.binding,s);
  const sourceChanged=changed(prior.surfaces,next.surfaces)||s.surfaces.some(item=>{
   const old=previous.surfaces.find(row=>row.surfaceId===item.surfaceId);
   return !old||item.width!==old.width||item.height!==old.height||item.isolated!==old.isolated;
  });
  if(sourceChanged||s.recoveryRequired||s.leaseId!==(projection.owner?.leaseId??null)||s.controlEpoch!==projection.controlEpoch||
    s.ownershipRevision!==projection.ownershipRevision||this.lease&&(!canInput(s,this.lease.ticket.surfaceId)||!this.valid(this.lease))){
   this.last=s;await this.revoke('sourceChanged',true);return;
  }
  const state=projection.state==='unavailable'&&s.surfaces.some(row=>row.ready)?'observing':projection.state;
  this.last=s;
  if(changed(prior,next)||state!==projection.state)
   this.save({...projection,...next,state,ownershipRevision:projection.ownershipRevision+Number(state!==projection.state),updatedAt:this.date()},
    changed(prior.health,next.health)?'streamDegraded':'sourceChanged');
 }
 private async confirmFence(epoch:number,revision:number,id:string,until:number){
  const expected=this.last;
  const packet:HostFence={...version,...run(expected),controlEpoch:epoch,ownershipRevision:revision,transitionId:id};
  const s=readHost(await within(this.host.fence(packet),until-this.opts.monotonic()),this.binding);
  ensure(this.opts.monotonic()<until,'deadlineExceeded');
  ensure(sameRun(s,expected)&&s.lastTransitionId===id&&s.controlEpoch===epoch&&s.ownershipRevision===revision&&
    s.neutral&&!s.leaseId&&!s.recoveryRequired&&s.health.guard==='ready','recoveryRequired');
  return s;
 }
 /** All destructive changes to authority first retire the local route. The
  * host watchdog is independent of this acknowledgment or of a working UI. */
 revoke(reason:string,all=false):Promise<void>{
  if(all)this.automation=undefined;
  if(this.retiring){if(all)this.opts.invalidate();return this.retiring;}
  const lease=this.lease,prev=this.session;
  const generation=++this.changing,operation=randomUUID();
  this.pending=undefined;this.lease=undefined;
  if(all)this.opts.invalidate();else if(lease?.route)this.opts.invalidate(lease.route.clientInstanceId);
  const epoch=Math.max(prev.controlEpoch,this.last.controlEpoch)+1;
  const rev=Math.max(prev.ownershipRevision,this.last.ownershipRevision)+1;
  const started={...prev,...visible(this.binding,this.last),owner:null,state:'recoveryRequired' as const,
   sessionEpoch:this.last.sessionEpoch,controlEpoch:epoch,ownershipRevision:rev,updatedAt:this.date()};
  try{this.save(started,'authorizationRevoked',undefined,{operationId:operation,retireAll:all});}
  catch{this.stopped=true;}
  if(lease)try{lease.caller.audit('desktop.release',prev.resourceGroupId,reason,operation,prev.ownershipRevision,rev);}catch{/* Release still takes priority. */}
  const work=(async()=>{
   try{
    const after=await this.confirmFence(epoch,rev+1,operation,this.opts.monotonic()+limits.takeoverMs);
    if(generation!==this.changing||this.stopped)return;
    this.last=after;this.lastRead=this.opts.monotonic();
    this.save({...started,...visible(this.binding,after),ownershipRevision:rev+1,updatedAt:this.date(),state:'paused'},'stateChanged');
   }catch{/* Unconfirmed release stays recoveryRequired. Never resume on a timer. */}
  })().finally(()=>{if(this.retiring===work)this.retiring=undefined;});
  this.retiring=work;return work;
 }
 withdrawSession(sessionId:string){
  if(this.automation?.caller.subject.authenticatedSessionId===sessionId)this.automation=undefined;
  if(this.lease?.caller.subject.authenticatedSessionId===sessionId||this.pending&&!this.pending.current())void this.revoke('scopeChanged');
 }
 check(){
  if(this.stopped||this.retiring)return;
  const lease=this.lease;
  if(this.pending&&!this.pending.current()){void this.revoke('scopeChanged');return;}
  if(lease){
   if(!this.valid(lease)){void this.revoke('leaseExpired');return;}
   if(lease.task&&this.opts.monotonic()>=lease.renewAt&&!lease.renewing){
    lease.renewAt=this.opts.monotonic()+limits.heartbeatMs;
    void this.renew(lease,++lease.renewal).catch(()=>{if(this.lease===lease)void this.revoke('renewalFailed');});
   }
  }
 }
 get due(){return this.opts.monotonic()-this.lastRead>=1000&&!this.stopped&&!this.retiring&&!this.pending;}
 private async renew(lease:Lease,sequence:number,request?:Request){
  ensure(!lease.renewing&&this.valid(lease),'leaseExpired');
  const {ticket,caller}=lease;
  const started=this.opts.monotonic(),until=started+limits.leaseMs;
  const expiresAt=stamp(this.opts.now()+limits.leaseMs);
  lease.renewing=true;
  try{
   const packet={...ticket,sequence};
   const state=readHost(await within(this.host.renew(packet),Math.min(1500,lease.deadline-started)),this.binding);
   ensure(this.valid(lease)&&sameRun(state,this.last)&&state.leaseId===ticket.leaseId&&
     state.controlEpoch===ticket.controlEpoch&&state.ownershipRevision===ticket.ownershipRevision&&
     !state.recoveryRequired&&canInput(state,ticket.surfaceId),'leaseExpired');
   this.lastRead=this.opts.monotonic();
   lease.deadline=until;
   const next={...this.session,owner:{...this.session.owner!,expiresAt},updatedAt:this.date()};
   const result=request?reply(next,request,'completed',{expiresAt}):undefined;
   this.save(next,request?'operationCompleted':'stateChanged',request&&result?
     {subject:caller.subject,request,result,settle:true}:undefined,{heartbeat:sequence});
   return result;
  }finally{lease.renewing=false;}
 }
 private eligible(a:DesktopCaller,r:Request){
  ensure(this.allows(a)&&this.session.sessionId===r.sessionId&&this.session.resourceGroupId===r.resourceGroupId,'forbidden');
  const verdict=validateDesktopRequestAgainstSession(r,this.session,r.clientInstanceId,this.opts.now(),this.row.heartbeat);
  if(!verdict.valid){
   const issue=verdict.errors[0]?.keyword??'invalidRequest';
   throw new DesktopError((['staleEpoch','revisionConflict','controlBusy','notOwner','leaseExpired','unsupportedCapability'].includes(issue)
    ?issue:issue==='order'?'staleEpoch':issue==='scope'?'forbidden':'invalidRequest') as DesktopCode);
  }
 }
 validate(a:DesktopCaller,r:Request){this.eligible(a,r);}
 async heartbeat(a:DesktopCaller,r:Extract<Request,{operation:'heartbeat'}>){
  this.eligible(a,r);
  const lease=this.lease;
  ensure(lease&&lease.route?.clientInstanceId===r.clientInstanceId&&sameSubject(lease.caller.subject,a.subject)&&this.valid(lease),'notOwner');
  ensure(!lease.renewing,'controlBusy');
  this.record(a,r,reply(this.session,r,'accepted'));
  try{return (await this.renew(lease,r.payload.sequence,r))!;}
  catch(error){
   if(this.lease===lease)await this.revoke('renewalFailed');
   return this.record(a,r,reply(this.session,r,'rejected',null,faultCode(error,'leaseExpired')),{settle:true});
  }
 }
 private async install(caller:DesktopCaller,surfaceId:string,fence:HostFence,until:number,route?:DesktopRoute,task?:Supervision){
  const b=this.binding.surfaces.find(item=>item.surfaceId===surfaceId);
  const s=this.last,source=s.surfaces.find(item=>item.surfaceId===surfaceId);
  ensure(b&&source&&canInput(s,surfaceId),'sourceUnavailable');
  ensure(route?b.control&&b.view&&source.streamReady&&route.current():task&&b.assistant&&task.current(),'forbidden');
  const subject=caller.subject;
  const ticket:HostTicket={...version,...run(s),controlEpoch:fence.controlEpoch,ownershipRevision:fence.ownershipRevision+1,
   leaseId:randomUUID(),surfaceId,sourceBindingId:b.sourceBindingId,sourceRevision:source.sourceRevision};
  const authority:HostAuthority={...ticket,sessionId:this.session.sessionId,actorId:subject.actorId,contextRef:subject.contextRef,
    generation:subject.generation,authenticatedSessionId:subject.authenticatedSessionId,authorityRevision:subject.authorityRevision,
    conversationId:subject.conversationId,kind:route?'human':'assistant',clientInstanceId:route?.clientInstanceId??null,
    taskId:task?.admission.taskId??null};
  ensure(workspaceRecord('HostAuthority',authority)&&this.pending?.id===fence.transitionId&&this.pending.current()&&
    this.allows(caller)&&this.opts.monotonic()<until,'scopeChanged');
  const start=this.opts.monotonic();
  const owner:Owner={kind:authority.kind,actorId:authority.actorId,effectiveUserId:subject.effectiveUserId,
   clientInstanceId:authority.clientInstanceId,leaseId:authority.leaseId,expiresAt:stamp(this.opts.now()+limits.leaseMs)};
  const response=await within(this.host.grant(authority,fence.transitionId,task?.admission??null),until-start);
  const accepted=readHost(response.snapshot,this.binding);
  ensure(this.pending?.id===fence.transitionId&&this.pending.current()&&this.allows(caller),'scopeChanged');
  ensure(this.opts.monotonic()<until&&this.opts.monotonic()<start+limits.leaseMs,'deadlineExceeded');
  ensure(sameRun(s,accepted)&&accepted.leaseId===owner.leaseId&&accepted.controlEpoch===ticket.controlEpoch&&
   accepted.ownershipRevision===ticket.ownershipRevision&&accepted.lastTransitionId===fence.transitionId&&
   canInput(accepted,surfaceId)&&accepted.surfaces.find(item=>item.surfaceId===surfaceId)?.sourceRevision===source.sourceRevision,
   'recoveryRequired');
  if(task){ensure(!!response.observation,'sourceUnavailable');task.observed(response.observation);}
  this.last=accepted;
  this.lease={caller,ticket,deadline:start+limits.leaseMs,sequence:0,renewal:0,renewAt:start+limits.heartbeatMs,renewing:false,
    ...(route?{route}:{}),...(task?{task}:{})};
  return owner;
 }

 async transition(caller:DesktopCaller,req:Request,route?:DesktopRoute):Promise<OperationResult>{
  this.eligible(caller,req);
  ensure(!this.pending&&!this.retiring,'controlBusy');
  const before=this.session,action=req.operation,initial=before.ownershipRevision;
  const currentOwner=this.lease;
  ensure(['takeOver','transferHumanControl','returnToAssistant','pause'].includes(action),'unsupportedCapability');
  if(action==='transferHumanControl'){
   ensure(currentOwner?.route&&sameSubject(caller.subject,currentOwner.caller.subject)&&this.valid(currentOwner)&&
    req.payload.destinationClientInstanceId===req.clientInstanceId&&req.clientInstanceId!==currentOwner.route.clientInstanceId,'notOwner');
  }
  if(action==='returnToAssistant'){
   ensure(currentOwner?.route?.clientInstanceId===req.clientInstanceId&&sameSubject(caller.subject,currentOwner.caller.subject)&&
    this.valid(currentOwner),'notOwner');
  }
  const taking=action==='takeOver'||action==='transferHumanControl';
  if(taking){
   ensure(route&&route.current()&&route.clientInstanceId===req.clientInstanceId&&
    (req.operation!=='takeOver'||req.payload.surfaceId===route.surfaceId),'forbidden');
   ensure(this.binding.surfaces.some(b=>b.surfaceId===route.surfaceId&&b.control&&b.view)&&
    canInput(this.last,route.surfaceId),'unsupportedCapability');
  }
  if(action==='pause')ensure(this.binding.surfaces.some(b=>b.control),'forbidden');
  const task=action==='returnToAssistant'&&this.automation&&this.automation.current()&&
   sameSubject(this.automation.caller.subject,caller.subject)?this.automation:undefined;
  const token=++this.changing,id=req.operationId;
  const current=()=>token===this.changing&&this.allows(caller)&&(!taking||route?.current()===true);
  const epoch=before.controlEpoch+1,revision=initial+1;
  const until=this.opts.monotonic()+limits.takeoverMs;
  const pending:Session={...before,controlEpoch:epoch,ownershipRevision:revision,owner:null,
    state:taking?'takeoverPending':action==='pause'?'recoveryRequired':'returnPending',updatedAt:this.date()};
  const prepared=reply(pending,req,'accepted',action==='pause'?null:{transitionId:id});
  this.save(pending,'stateChanged',{subject:caller.subject,request:req,result:prepared});
  this.pending={id,current};this.lease=undefined;
  if(action==='pause')this.automation=undefined;
  const human=taking?route:undefined;
  const issuing=!!(human||task);
  const fence:HostFence={...version,...run(this.last),ownershipRevision:revision+Number(!issuing),controlEpoch:epoch,transitionId:id};
  try{
   // External transitions are performed after the intent is durable. A
   // simultaneous request sees a pending generation and cannot win it.
   const safe=await this.confirmFence(epoch,fence.ownershipRevision,id,until);
   ensure(current()&&this.pending?.id===id);
   this.last=safe;
   const owner=issuing?await this.install(task?.caller??caller,human?.surfaceId??task!.admission.surfaceId,fence,until,human,task):null;
   ensure(current()&&this.pending?.id===id);
   const session:Session={...pending,...visible(this.binding,this.last),owner,ownershipRevision:revision+1,
    state:human?'humanControlledActive':task?'assistantControlled':'paused',updatedAt:this.date()};
   if(!issuing&&action==='returnToAssistant')session.health={...session.health,
     reasonCodes:[...new Set(['freshTaskRequired',...session.health.reasonCodes])].slice(0,32)};
   const result=reply(session,req,'completed',action==='pause'?{pauseReceiptId:id}:{transitionId:id});
   this.save(session,'operationCompleted',{request:req,subject:caller.subject,result,settle:true});
   this.pending=undefined;this.lastRead=this.opts.monotonic();
   return result;
  }catch(error){
   const uncertain=faultCode(error)==='deadlineExceeded'||faultCode(error)==='recoveryRequired';
   if(this.pending?.id===id)await this.revoke('transferUnconfirmed');
   const result=uncertain?reply(this.session,req,'unknown'):reply(this.session,req,'rejected',null,faultCode(error));
   const previous=this.store.lookup(caller.subject,req.sessionId,id);
   if(previous?.status==='completed'||previous?.status==='rejected')return previous;
   this.save(this.session,'operationCompleted',{request:req,subject:caller.subject,result,settle:true});
   return result;
  }finally{
   try{caller.audit('desktop.'+action,before.resourceGroupId,
    this.store.lookup(caller.subject,before.sessionId,id)?.status??'unknown',id,initial,this.session.ownershipRevision);}
   catch{/* The durable request and outcome remain available. */}
  }
 }
 async startAssistant(task:Supervision){
  const {caller,admission}=task,session=this.session;
  ensure(this.allows(caller)&&task.current()&&caller.subject.conversationId===admission.conversationId,'forbidden');
  ensure(workspaceRecord('TaskAdmission',admission)&&this.binding.surfaces.some(s=>s.assistant&&s.surfaceId===admission.surfaceId),
   'unsupportedCapability');
  ensure(!this.pending&&!this.retiring&&!this.lease&&['observing','paused'].includes(session.state),'controlBusy');
  const token=++this.changing,until=this.opts.monotonic()+limits.takeoverMs;
  const id=admission.taskId,current=()=>token===this.changing&&this.allows(caller)&&task.current();
  this.pending={id,current};
  const transition:HostFence={...version,...run(this.last),transitionId:id,controlEpoch:session.controlEpoch+1,
   ownershipRevision:session.ownershipRevision};
  try{
   const safe=await this.confirmFence(transition.controlEpoch,transition.ownershipRevision,id,until);
   ensure(current());this.last=safe;
   const owner=await this.install(caller,admission.surfaceId,transition,until,undefined,task);
   ensure(current());this.automation=task;
   this.save({...session,...visible(this.binding,this.last),owner,state:'assistantControlled',controlEpoch:transition.controlEpoch,
    ownershipRevision:session.ownershipRevision+1,updatedAt:this.date()},'stateChanged',undefined,{operationId:id});
   this.pending=undefined;this.lastRead=this.opts.monotonic();
   caller.audit('desktop.automation',session.resourceGroupId,'completed',id,session.ownershipRevision,this.session.ownershipRevision);
  }catch(error){
   if(this.pending?.id===id||this.automation===task)await this.revoke('admissionFailed');
   throw error;
  }
 }
 async execute(caller:DesktopCaller,step:TaskExecution['step'],approval:TaskExecution['approval']){
  const lease=this.lease;
  ensure(lease?.task&&this.valid(lease)&&sameSubject(lease.caller.subject,caller.subject)&&
   step.taskId===lease.task.admission.taskId,'notOwner');
  const packet={...lease.ticket,step,approval,sequence:++lease.sequence};
  ensure(workspaceRecord('TaskExecution',packet),'invalidRequest');
  try{
   const result=await within(this.host.execute(packet),12000);
   return {current:this.valid(lease),result};
  }catch(error){
   if(this.lease===lease&&!['invalidRequest','revisionConflict','unsupportedCapability','forbidden','notFound','controlBusy'].includes(faultCode(error)))
     await this.revoke('taskFailed');
   throw error;
  }
 }
 async input(route:DesktopRoute,expected:{leaseId:string;sessionEpoch:number;controlEpoch:number;ownershipRevision:number;
  sourceRevision:number;width:number;height:number;sequence:number;input:HumanInput}){
  const lease=this.lease;
  ensure(lease?.route?.viewerId===route.viewerId&&lease.route.clientInstanceId===route.clientInstanceId&&route.current()&&
    this.valid(lease),'notOwner');
  const t=lease.ticket;
  ensure(t.surfaceId===route.surfaceId&&expected.leaseId===t.leaseId&&expected.sessionEpoch===t.sessionEpoch&&
    expected.controlEpoch===t.controlEpoch&&expected.ownershipRevision===t.ownershipRevision&&
    expected.sourceRevision===t.sourceRevision&&expected.sequence>lease.sequence,'staleEpoch');
  const packet={...t,sequence:expected.sequence,width:expected.width,height:expected.height,input:expected.input};
  ensure(workspaceRecord('HostInput',packet),'invalidRequest');
  lease.sequence=packet.sequence;
  try{
   await within(this.host.input(packet),1200);
   ensure(this.valid(lease),'staleEpoch');
  }catch(error){
   if(this.lease===lease&&faultCode(error)!=='staleEpoch')await this.revoke('inputUnconfirmed');
   throw error;
  }
 }
 reconcile(){
  if(!this.pending&&!this.retiring&&!this.lease&&this.session.state==='paused')this.reconcileLedger();
 }
 async close(){
  if(this.stopped)return;
  this.stopHost?.();
  await this.revoke('shutdown',true);
  this.stopped=true;
 }
}
