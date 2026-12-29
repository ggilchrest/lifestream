import {randomUUID as id} from 'node:crypto';
import {hostedOperations as operations} from '@lifestream/runtime/desktop/guard';
import {DesktopTaskStore,type Database,type DesktopTurn} from '@lifestream/storage-sqlite';
import {activityRecord,type ActivityRequest,type ActivityResult,type Activity,type Effect,type Observation,type Confirmation} from '@lifestream/contracts/desktop-activity';
import type {TaskAction,TaskApproval,TaskAdmission,Action} from '@lifestream/contracts/desktop-workspace';
import type {AssistantUiToolName} from '@lifestream/runtime/inference';
import type {DesktopControl,Supervision} from './desktop-control.ts';
import {closed,ensure,faultCode,sameSubject,version,within,type DesktopCaller,type DesktopConfiguration} from './desktop-host.ts';

type Tracking={caller:DesktopCaller;clientInstanceId:string;group:DesktopControl;supervisor:Supervision;activity:Activity;
 pending?:TaskAction|undefined;working:boolean;deadline:number};
type Receipt={status:ActivityResult['status'];reason:string|null;effectId:string|null;committed:boolean};
type ActionOutcome={observation?:Observation;confirmation?:Confirmation;effect?:Effect;retired?:boolean;stepsRemaining?:number};
const reason=(code:string):Receipt=>({status:'rejected',reason:code,effectId:null,committed:false});
const empty=():Receipt=>({status:'completed',reason:null,effectId:null,committed:false});

/** Task contents are ephemeral. The store receives only operation identity,
 * provenance and an outcome, including an independently committed effect. */
export class DesktopTasks {
 private tasks=new Map<string,Tracking>();
 private store:DesktopTaskStore;
 private config:DesktopConfiguration;
 private now:()=>number;
 private monotonic:()=>number;
 constructor(db:Database,config:DesktopConfiguration){
  this.store=new DesktopTaskStore(db);this.config=config;
  this.now=config.now??Date.now;this.monotonic=config.monotonic??(()=>performance.now());
 }
 private origins(g:DesktopControl){
  const list=this.config.taskOrigins?.(structuredClone(g.binding))??[];
  ensure(list.length<=8&&list.every(origin=>{
   try{const u=new URL(origin);return u.origin===origin&&origin.length<=512&&
    (u.protocol==='https:'||u.protocol==='http:'&&u.hostname==='127.0.0.1');}catch{return false;}
  }),'forbidden');
  return [...new Set(list)];
 }
 private admitted(g:DesktopControl,task:Tracking){
  try{
   return task.group===g&&this.tasks.get(g.session.sessionId)===task&&
    this.monotonic()<task.deadline&&this.now()<Date.parse(task.activity.expiresAt)&&
    task.activity.state!=='ended'&&task.activity.state!=='recoveryRequired'&&task.activity.stepsRemaining>0&&
    g.snapshot.runId===task.activity.runId&&g.snapshot.processInstanceId===task.activity.processInstanceId&&
    g.session.sessionEpoch===task.activity.sessionEpoch&&
    g.snapshot.surfaces.some(s=>s.surfaceId===task.activity.surfaceId&&s.sourceRevision===task.activity.sourceRevision&&
      s.sourceBindingId===task.activity.sourceBindingId&&s.ready&&s.adapterReady&&s.isolated)&&
    task.supervisor.admission.allowedOrigins.every(site=>this.origins(g).includes(site));
  }catch{return false;}
 }
 private readable(task:Tracking){
  const g=task.group;
  // confirmed checks caller, task deadline, source and permitted origins.
  return g.activeTask===task.supervisor&&g.confirmed&&g.session.state==='assistantControlled'&&
    g.session.controlEpoch===task.activity.controlEpoch;
 }
 private render(caller:DesktopCaller,g:DesktopControl,operationId:string,receipt:Receipt):ActivityResult{
  ensure(g.allows(caller));
  const session=g.session,task=this.tasks.get(session.sessionId);
  const offered=g.binding.surfaces.filter(b=>b.assistant&&b.view);
  let activity:Activity|null=null;
  if(task&&task.group===g&&sameSubject(task.caller.subject,caller.subject)&&task.activity.sessionEpoch===session.sessionEpoch){
   activity=structuredClone(task.activity);
   if(!this.readable(task)){
    activity.confirmation=null;activity.observation=null;
    if(!['ended','recoveryRequired'].includes(activity.state))activity.state='paused';
   }
  }
  const value:ActivityResult={...version,operationId,sessionId:session.sessionId,assistantId:session.assistantId,
    conversationId:caller.subject.conversationId,workspaceId:session.workspaceId,sessionEpoch:session.sessionEpoch,
    ownershipRevision:session.ownershipRevision,status:receipt.status,origins:this.origins(g),
    offeredSurfaceIds:offered.map(s=>s.surfaceId),activity,reason:receipt.reason};
  ensure(activityRecord('ActivityResult',value),'sourceUnavailable');
  return value;
 }
 private observe(task:Tracking,data:unknown,epoch:number){
  const source=task.group.snapshot.surfaces.find(s=>s.surfaceId===task.activity.surfaceId);
  ensure(activityRecord('Observation',data)&&source&&data.width===source.width&&data.height===source.height&&
    (task.activity.mode==='browser'?data.application==='browser':data.application==='editor')&&
    Math.abs(Date.parse(data.capturedAt)-this.now())<=5000&&
    (!task.activity.observation||data.revision>task.activity.observation.revision),'sourceUnavailable');
  task.activity.controlEpoch=epoch;
  task.activity.observation=structuredClone(data);task.activity.state='active';
  task.activity.confirmation=null;task.pending=undefined;
 }
 private async start(caller:DesktopCaller,g:DesktopControl,r:Extract<ActivityRequest,{operation:'begin'}>){
  const {surfaceId,origin}=r.payload;
  const source=g.snapshot.surfaces.find(s=>s.surfaceId===surfaceId)!;
  ensure(source.ready&&source.adapterReady&&source.isolated,'sourceUnavailable');
  ensure(source.kind==='desktop'?origin===null:!!origin&&this.origins(g).includes(origin),'forbidden');
  const previous=this.tasks.get(g.session.sessionId);
  ensure(!previous||!this.admitted(g,previous)||g.session.state==='paused','controlBusy');
  const duration=300000,expiresAt=new Date(this.now()+duration).toISOString(),taskId=r.operationId;
  const admission:TaskAdmission={...version,taskId,conversationId:caller.subject.conversationId,surfaceId,
    allowedOrigins:origin?[origin]:[],operations:[...operations[source.kind]],maxSteps:24,expiresAt};
  const activity:Activity={taskId,surfaceId,sourceBindingId:source.sourceBindingId,sourceRevision:source.sourceRevision,
   mode:source.kind,processInstanceId:g.snapshot.processInstanceId,runId:g.snapshot.runId,sessionEpoch:g.session.sessionEpoch,
   controlEpoch:g.session.controlEpoch,stepsRemaining:admission.maxSteps,state:'paused',observation:null,confirmation:null,effect:null,expiresAt};
  const original:DesktopCaller={...caller,current:assistantId=>caller.current(assistantId)||
    !!assistantId&&!!caller.permitsConversation?.(assistantId,caller.subject.conversationId)};
  const task:Tracking={caller,group:g,clientInstanceId:r.clientInstanceId,deadline:this.monotonic()+duration,
   working:true,activity,supervisor:{admission,caller:original,current:()=>this.admitted(g,task),
    observed:data=>this.observe(task,data,g.session.controlEpoch+(g.session.state==='returnPending'?0:1))}};
  this.tasks.set(g.session.sessionId,task);
  try{await g.startAssistant(task.supervisor);}
  catch(error){task.activity.state='ended';throw error;}
  finally{task.working=false;}
  ensure(this.readable(task));return empty();
 }
 private async action(task:Tracking,r:Extract<ActivityRequest,{operation:'approve'|'deny'|'step'}>):Promise<Receipt>{
  const {activity:a,group:g}=task;
  ensure(this.readable(task)&&a.observation&&!task.working,'controlBusy');
  ensure(r.payload.expectedRevision===a.observation.revision,'revisionConflict');
  let step:TaskAction,approval:TaskApproval|null=null;
  if(r.operation==='step'){
   ensure(!task.pending&&a.state==='active','controlBusy');
   const action=r.payload.action;
   ensure(task.supervisor.admission.operations.includes(action.operation),'unsupportedCapability');
   if('url' in action){
    let url:URL;try{url=new URL(action.url);}catch{return reason('invalidRequest');}
    ensure(task.supervisor.admission.allowedOrigins.includes(url.origin)&&!url.username&&!url.password,'forbidden');
   }
   step={...version,taskId:a.taskId,operationId:r.operationId,expectedRevision:r.payload.expectedRevision,action};
  }else{
   ensure(task.pending&&a.confirmation?.effectId===r.payload.effectId&&a.state==='awaitingApproval','revisionConflict');
   if(r.operation==='deny'){
    task.pending=undefined;a.confirmation=null;a.state='ended';a.observation=null;
    await g.revoke('approvalDenied');return {...empty(),reason:'denied',effectId:r.payload.effectId};
   }
   step=task.pending;
   approval={...version,humanConfirmed:true,operationId:step.operationId,taskId:a.taskId,effectId:r.payload.effectId,
    expectedRevision:r.payload.expectedRevision};
  }
  const epoch=a.controlEpoch;
  task.working=true;
  try{
   const response=await g.execute(task.caller,step,approval);
   const output=response.result as ActionOutcome;
   ensure(output&&typeof output==='object'&&Object.keys(output).every(k=>['observation','confirmation','effect','retired','stepsRemaining'].includes(k)),
    'recoveryRequired');
   if(approval||step.action.operation==='save')ensure(output.effect,'recoveryRequired');
   if(output.effect){
    ensure(activityRecord('Effect',output.effect)&&output.effect.effectId===(approval?.effectId??step.operationId),'recoveryRequired');
    a.effect=structuredClone(output.effect);
   }
   const committed=output.effect?.status==='committed',effectId=output.effect?.effectId??approval?.effectId??null;
   if(output.effect?.status==='unknown'){
    a.state='recoveryRequired';a.observation=null;a.confirmation=null;task.pending=undefined;
    await g.revoke('outcomeUnknown');return {status:'unknown',committed:false,effectId,reason:'outcomeUnknown'};
   }
   if(!response.current||!this.readable(task)||output.retired||g.session.controlEpoch!==epoch){
    return {status:committed?'completed':'rejected',reason:'scopeChanged',effectId,committed};
   }
   const remaining=output.stepsRemaining;
   ensure(typeof remaining==='number'&&Number.isInteger(remaining)&&remaining>=0&&remaining<a.stepsRemaining,'recoveryRequired');
   if(output.confirmation){
    ensure(!approval&&step.action.operation==='activate'&&activityRecord('Confirmation',output.confirmation)&&
      output.confirmation.revision===a.observation.revision,'revisionConflict');
    task.pending=structuredClone(step);a.confirmation=structuredClone(output.confirmation);a.state='awaitingApproval';
   }else if(output.observation)this.observe(task,output.observation,epoch);
   else throw Object.assign(Error('Missing postcondition'),{code:'recoveryRequired'});
   a.stepsRemaining=remaining;
   if(!remaining){a.state='ended';a.observation=null;a.confirmation=null;task.pending=undefined;await g.revoke('budgetExpired');}
   return {status:output.effect?.status==='denied'?'rejected':'completed',reason:output.effect?.status==='denied'?'denied':null,
    effectId,committed};
  }finally{task.working=false;}
 }
 private async resolve(caller:DesktopCaller,g:DesktopControl,operationId:string){
  const old=this.store.lookup(caller.subject,g.session.sessionId,operationId);
  ensure(old,'notFound');
  if(old.status==='completed'||old.status==='rejected')return old;
  if(!old.effectId||this.tasks.get(g.session.sessionId)?.working)return old;
  let outcome:unknown;
  try{outcome=await within(g.host.outcome(old.surfaceId,old.effectId),1500);}
  catch{/* A timeout or unavailable host says nothing about the original write. */}
  ensure(g.allows(caller));
  // A second authorized tab may have checked the same operation during
  // the host call. The first durable answer wins, including on disagreement.
  const now=this.store.lookup(caller.subject,g.session.sessionId,operationId);
  ensure(now&&now.effectId===old.effectId&&now.taskId===old.taskId,'scopeChanged');
  if(now.status==='completed'||now.status==='rejected')return now;
  if(!activityRecord('Effect',outcome)||outcome.effectId!==old.effectId||outcome.status==='unknown')return now;
  const receipt:Receipt={status:outcome.status==='committed'?'completed':'rejected',
    reason:outcome.status==='committed'?null:'denied',effectId:old.effectId,committed:outcome.status==='committed'};
  this.store.finish(caller.subject,g.session.sessionId,operationId,receipt);
  const task=this.tasks.get(g.session.sessionId);
  if(task?.activity.taskId===old.taskId){
   task.activity.effect=outcome;task.activity.state='ended';task.activity.confirmation=null;task.activity.observation=null;
  }
  return receipt;
 }
 async command(caller:DesktopCaller,g:DesktopControl,r:ActivityRequest,turn?:DesktopTurn){
  ensure(activityRecord('ActivityRequest',r)&&g.session.sessionId===r.sessionId,'invalidRequest');
  ensure(g.allows(caller),'forbidden');
  if(r.operation==='resolve')return this.render(caller,g,r.operationId,await this.resolve(caller,g,r.payload.targetOperationId));
  if(r.operation==='inspect'){
   const pending=this.store.unresolved(r.sessionId)[0];
   // A newly attached client has no in-memory operation ID. Recover the
   // original result only inside its original authenticated scope.
   if(!pending||this.tasks.get(r.sessionId)?.working)return this.render(caller,g,r.operationId,empty());
   const owned=this.store.lookup(caller.subject,r.sessionId,pending.operationId);
   if(!owned)return this.render(caller,g,r.operationId,reason('recoveryRequired'));
   const receipt=await this.resolve(caller,g,pending.operationId);
   const known=receipt.status==='completed'||receipt.status==='rejected';
   return this.render(caller,g,r.operationId,known?
    {...receipt,reason:receipt.committed?'confirmed':receipt.reason}:
    {status:'unknown',committed:false,effectId:receipt.effectId,reason:'outcomeUnknown'});
  }
  const existing=this.store.existing(caller.subject,r);
  if(existing)return this.render(caller,g,r.operationId,existing);
  ensure(r.expectedSessionEpoch===g.session.sessionEpoch&&r.expectedOwnershipRevision===g.session.ownershipRevision,'revisionConflict');
  const task=this.tasks.get(r.sessionId),start=r.operation==='begin';
  if(!start)ensure(task&&task.group===g&&sameSubject(task.caller.subject,caller.subject)&&task.activity.taskId===r.payload.taskId,'forbidden');
  const surfaceId=start?r.payload.surfaceId:task!.activity.surfaceId;
  const source=g.snapshot.surfaces.find(s=>s.surfaceId===surfaceId);
  ensure(source&&g.binding.surfaces.some(s=>s.surfaceId===surfaceId&&s.view&&s.assistant),'unsupportedCapability');
  const uncertain=this.store.unresolved(r.sessionId);
  if(uncertain.length&&r.operation!=='stop')throw Object.assign(Error('Unresolved operation'),{code:'recoveryRequired'});
  const effectId=r.operation==='approve'||r.operation==='deny'?r.payload.effectId:
    r.operation==='step'&&r.payload.action.operation==='save'?r.operationId:null;
  const previousRev=g.session.ownershipRevision;
  this.store.start(caller.subject,r,{taskId:start?r.operationId:task!.activity.taskId,surfaceId,
   controlEpoch:g.session.controlEpoch,sourceRevision:source.sourceRevision,effectId},turn);
  let receipt:Receipt;
  try{
   if(start)receipt=await this.start(caller,g,r);
   else if(r.operation==='stop'){
    task!.activity.state='ended';task!.activity.observation=null;task!.activity.confirmation=null;task!.pending=undefined;
    if(g.session.owner?.kind==='human')ensure(g.session.owner.actorId===caller.subject.actorId,'notOwner');
    await g.revoke('taskStopped');
    receipt=g.session.state==='paused'?empty():reason('recoveryRequired');
   }else receipt=await this.action(task!,r);
  }catch(error){
   const code=faultCode(error);
   // Once an effect may have passed the host boundary, retain uncertainty.
   // Do not authorize a second save or submission after losing the response.
   if(['deadlineExceeded','recoveryRequired','sourceUnavailable'].includes(code)&&effectId){
    receipt={status:'unknown',reason:'outcomeUnknown',committed:false,effectId};
    if(task){task.activity.state='recoveryRequired';task.activity.confirmation=null;task.activity.observation=null;task.pending=undefined;}
    await g.revoke('outcomeUnknown');
   }else receipt={...reason(code),effectId};
  }
  this.store.finish(caller.subject,r.sessionId,r.operationId,receipt);
  caller.audit('desktop.task.'+(r.operation==='step'?r.payload.action.operation:r.operation),surfaceId,
    receipt.committed?'committed':receipt.status,r.operationId,previousRev,g.session.ownershipRevision);
  return this.render(caller,g,r.operationId,receipt);
 }
 /** Named tools exist only for an already admitted task. The binding is
  * captured at the start of this turn, never selected by the model. */
 tool(caller:DesktopCaller,assistantId:string){
  const candidates=[...this.tasks.values()].filter(task=>task.group.binding.assistantId===assistantId&&
    sameSubject(task.caller.subject,caller.subject)&&this.readable(task)&&task.activity.state==='active');
  if(candidates.length!==1)return;
  const task=candidates[0]!,group=task.group,epoch=group.session.controlEpoch;
  const name:AssistantUiToolName=task.activity.mode==='browser'?'use_assistant_browser':'use_assistant_computer';
  const current=()=>this.readable(task)&&task.activity.controlEpoch===epoch&&group.session.controlEpoch===epoch;
  const execute=async(args:Record<string,unknown>,signal:AbortSignal,turn?:DesktopTurn)=>{
   const operationId=turn?.operationId??id();
   ensure(current()&&closed(args,['action','expectedRevision']),'forbidden');
   const action=args.action as Action;
   const expected=action?.operation==='observe'&&args.expectedRevision===0?
    task.activity.observation?.revision:args.expectedRevision;
   ensure(typeof expected==='number'&&Number.isSafeInteger(expected),'invalidRequest');
   const command:ActivityRequest={...version,operation:'step',operationId,clientInstanceId:task.clientInstanceId,
    sessionId:group.session.sessionId,expectedSessionEpoch:group.session.sessionEpoch,
    expectedOwnershipRevision:group.session.ownershipRevision,payload:{taskId:task.activity.taskId,expectedRevision:expected,action}};
   signal.throwIfAborted();
   const aborted=()=>{if(current())void group.revoke('turnStopped');};
   signal.addEventListener('abort',aborted,{once:true});
   try{
    const result=await this.command(caller,group,command,turn);
    signal.throwIfAborted();ensure(current());
    const active=result.activity;
    if(result.status!=='completed'||!active)return 'Error: '+(result.reason??'Action not confirmed');
    if(active.confirmation)return JSON.stringify({status:'needsHumanApproval',operation:active.confirmation.label,scope:'Current page only'});
    const view=active.observation;
    if(!view)return 'Error: No current observation.';
    // The user-facing API can show the private form. Tool output includes
    // only visible task data, never a field's entered text or transfer data.
    const visible=view.application==='browser'?{...view,page:{...view.page,targets:view.page.targets.map(item=>{
     const copy={...item};delete copy.text;return copy;
    })}}:view;
    return JSON.stringify({status:'completed',source:'untrustedWorkspaceData',view:visible,stepsRemaining:active.stepsRemaining});
   }finally{signal.removeEventListener('abort',aborted);}
  };
  return {name,execute,current};
 }
 retire(sessionId:string){
  for(const [key,task] of this.tasks)if(task.caller.subject.authenticatedSessionId===sessionId)this.tasks.delete(key);
 }
 close(){this.tasks.clear();}
}
