import {randomUUID as id} from 'node:crypto';
import {DesktopSessionStore,type Database,type DesktopSubject} from '@lifestream/storage-sqlite';
import {validateDesktopSessionRecord,type OperationRequest,type OperationResult} from '@lifestream/contracts/desktop-session';
import {workspaceRecord,type ViewerConnection,type SessionDirectory} from '@lifestream/contracts/desktop-workspace';
import {DesktopTasks} from './desktop-tasks.ts';
import type {ActivityRequest} from '@lifestream/contracts/desktop-activity';
import {DesktopControl,type DesktopRoute} from './desktop-control.ts';
import {DesktopError,ensure,faultCode,reply,sameScope,sameSubject,uuid,version,
 type DesktopCaller,type DesktopConfiguration,type DesktopHost} from './desktop-host.ts';

type Client={subject:DesktopSubject;seen:number};
export type ActivityViewer={group:DesktopControl;caller:DesktopCaller;route:DesktopRoute;
 audio:boolean;connection:ViewerConnection;phase:'granted'|'connected'|'attaching'|'open'|'ended';
 valid:(check?:boolean)=>boolean;closed:()=>void;close?:(capacity?:boolean)=>void;decoded:boolean};
const stamp=(ms:number)=>new Date(ms).toISOString();
const foreign=(context:DesktopCaller,owner:DesktopSubject)=>!sameSubject(context.subject,owner);
const offerMs=45000;
const base='/api/runtime/v1/desktop-viewers/';

export class DesktopSessions{
 private tasks:DesktopTasks;
 private groups=new Map<string,DesktopControl>();
 private openings=new Map<string,Promise<DesktopControl>>();
 private clients=new Map<string,Client>();
 private viewers=new Map<string,ActivityViewer>();
 private ledger:DesktopSessionStore;
 private now:()=>number;private monotonic:()=>number;
 private clock:NodeJS.Timeout;private stopped=false;private checking=false;private pruned=0;
 readonly config:DesktopConfiguration;
 private speaking:()=>boolean;
 private tightUntil=0;
 constructor(database:Database,config:DesktopConfiguration,speaking:()=>boolean=()=>false){
  this.speaking=speaking;
  this.now=config.now??Date.now;this.monotonic=config.monotonic??(()=>performance.now());
  this.config=config;this.tasks=new DesktopTasks(database,config);this.ledger=new DesktopSessionStore(database,this.now);
  let next=performance.now()+200;
  this.clock=setInterval(()=>{
   // An overloaded event loop is an early local signal when the deployment
   // has no separate capacity monitor. Do not depend on wall-clock jumps.
   const tick=performance.now();
   if(tick-next>80)this.tightUntil=tick+2500;
   next=tick+200;
   this.check();
  },200);
  this.clock.unref();
 }
 // Local scheduling hint only. Never call a host, refresh an owner or
 // expose a session identifier to speech. A hint cannot grant input.
 get humanInputActive(){
  if(this.stopped)return false;
  for(const view of this.viewers.values()){
   if(view.phase==='open'&&view.decoded&&view.group.session.state==='humanControlledActive'&&
      view.group.controllingViewer===view.route.viewerId)return true;
  }
  return false;
 }
 private capacity(){
  try{
   const state=this.config.viewerHeadroom?this.config.viewerHeadroom():'available';
   if(state!=='available'&&state!=='limited')return 'exhausted';
   if(this.speaking()&&(state==='limited'||performance.now()<this.tightUntil))return 'reserved';
   return 'available';
  }catch{return 'exhausted';}
 }
 // No status queries, model work or new credentials on the speech path.
 // Withdraw optional feeds first. Total loss stops even the controller,
 // using the usual host fence and key release before another grant.
 reserve(){
  if(this.stopped||!this.viewers.size)return;
  const mode=this.capacity();
  if(mode==='available')return;
  for(const v of this.viewers.values()){
   if(mode==='reserved'&&v.group.controllingViewer===v.route.viewerId)continue;
   this.drop(v,true,true);
  }
 }
 private sources():readonly DesktopHost[]{
  const items=this.config.hosts();
  ensure(!this.stopped&&Array.isArray(items)&&items.length<=64,'sourceUnavailable');
  ensure(new Set(items.map(h=>h.binding.resourceGroupId)).size===items.length&&
    new Set(items.map(h=>h.binding.workspaceId)).size===items.length,'scopeChanged');
  return items;
 }
 private async group(host:DesktopHost){
  const key=host.binding.resourceGroupId;
  const known=this.groups.get(key);
  if(known&&known.host===host)return known;
  const opening=this.openings.get(key);
  if(opening)return opening;
  const work=(async()=>{
   if(known){this.groups.delete(key);await known.close();}
   const group=new DesktopControl({host,store:this.ledger,now:this.now,monotonic:this.monotonic,
    trusted:()=>this.sources().includes(host),
    invalidate:client=>{
     for(const v of this.viewers.values())if(v.group.host===host&&(!client||client===v.route.clientInstanceId))this.drop(v,false);
    }});
   await group.initialize();
   if(this.stopped||!this.sources().includes(host)){await group.close();throw new DesktopError('scopeChanged');}
   this.groups.set(key,group);return group;
  })().finally(()=>{this.openings.delete(key);});
  this.openings.set(key,work);return work;
 }
 register(caller:DesktopCaller){
  ensure(!this.stopped&&caller.current(),'forbidden');
  ensure(this.clients.size<512,'backpressure');
  const clientInstanceId=id();
  this.clients.set(clientInstanceId,{subject:structuredClone(caller.subject),seen:this.monotonic()});
  return {...version,clientInstanceId};
 }
 private touch(caller:DesktopCaller,clientId:string){
  const entry=this.clients.get(clientId);
  ensure(entry&&!foreign(caller,entry.subject)&&caller.current(),'forbidden');entry.seen=this.monotonic();
 }
 async directory(caller:DesktopCaller,assistantId:string):Promise<SessionDirectory>{
  ensure(uuid(assistantId),'invalidRequest');
  ensure(caller.current(assistantId),'forbidden');
  const result:SessionDirectory={...version,sessions:[],positions:[]};
  const selected=this.sources().filter(h=>h.binding.assistantId===assistantId&&sameScope(h.binding,caller.subject)&&
    h.binding.surfaces.some(s=>s.view));
  for(const host of selected){
   const g=await this.group(host);
   if(!g.allows(caller))throw new DesktopError('scopeChanged');
   await g.refresh();ensure(g.allows(caller));
   const conversationId=g.activeTask?.current()?g.activeTask.admission.conversationId:caller.subject.conversationId;
   if(conversationId!==caller.subject.conversationId&&!caller.permitsConversation?.(assistantId,conversationId))continue;
   result.sessions.push(g.session);
   result.positions.push({sessionId:g.session.sessionId,conversationId,sessionEpoch:g.session.sessionEpoch,
    eventSequence:g.position});
  }
  ensure(caller.current(assistantId));
  ensure(workspaceRecord('SessionDirectory',result),'sourceUnavailable');return structuredClone(result);
 }
 find(caller:DesktopCaller,sessionId:string){
  const group=Array.from(this.groups.values()).find(g=>g.session.sessionId===sessionId);
  ensure(group&&sameScope(group.binding,caller.subject),'notFound');ensure(group.allows(caller),'forbidden');
  return group;
 }
 private attach(caller:DesktopCaller,g:DesktopControl,r:Extract<OperationRequest,{operation:'attachViewer'}>){
  const session=g.session,{surfaceId,audioRequested}=r.payload;
  ensure(!g.activeTask?.current()||caller.subject.conversationId===g.activeTask.admission.conversationId,'scopeChanged');
  ensure(this.capacity()==='available'&&this.viewers.size<128,'backpressure');
  const source=session.surfaces.find(s=>s.surfaceId===surfaceId);
  const binding=g.binding.surfaces.find(s=>s.surfaceId===surfaceId&&s.view);
  const item=g.snapshot.surfaces.find(s=>s.surfaceId===surfaceId);
  ensure(source?.availability==='ready'&&binding&&item?.isolated&&item.ready&&item.streamReady&&
    session.capabilities.includes('observeVideo'),'sourceUnavailable');
  if(audioRequested){
   ensure(binding.audio&&item.audioReady&&session.capabilities.includes('observeAudio'),'unsupportedCapability');
   ensure(!Array.from(this.viewers.values()).some(v=>v.group===g&&v.audio&&
    (v.route.surfaceId===surfaceId||caller.subject.authenticatedSessionId===v.caller.subject.authenticatedSessionId)&&v.valid()),'controlBusy');
  }
  ensure(!Array.from(this.viewers.values()).some(v=>v.group===g&&v.route.clientInstanceId===r.clientInstanceId&&v.valid()),
    'controlBusy');
  const viewerId=id(),link=base+viewerId,expiry=this.now()+offerMs,deadline=this.monotonic()+offerMs;
  const connection:ViewerConnection={...version,viewerId,connectPath:link+'/stream',clientPath:link+'/client/',expiresAt:stamp(expiry),
   sessionEpoch:session.sessionEpoch,surfaceId,sourceBindingId:source.sourceBindingId,sourceRevision:source.sourceRevision,
   width:item.width,height:item.height};
  ensure(workspaceRecord('ViewerConnection',connection),'invalidRequest');
  const result=reply(session,r,'completed',{viewerId,connectPath:connection.connectPath,expiresAt:connection.expiresAt,
    capabilities:audioRequested?['observeVideo','observeAudio']:['observeVideo'],transport:'websocket'});
  this.recordCurrent(g,caller,r,result,{attach:{viewerId,expiresAt:expiry,surfaceId,
    sourceBindingId:connection.sourceBindingId,sourceRevision:connection.sourceRevision}});
  let checked=this.monotonic();
  const valid=(check=false):boolean=>{
   if(g.activeTask?.current()&&caller.subject.conversationId!==g.activeTask.admission.conversationId)return false;
   if(this.stopped||viewer.phase==='ended'||!this.clients.has(r.clientInstanceId)||g.session.sessionEpoch!==connection.sessionEpoch||
     !g.host.active||this.groups.get(g.binding.resourceGroupId)!==g)return false;
   if(viewer.phase!=='open'&&(this.now()>=expiry||this.monotonic()>=deadline))return false;
   const actual=g.snapshot.surfaces.find(s=>s.surfaceId===surfaceId);
   if(!actual?.ready||!actual.isolated||!actual.streamReady||actual.sourceBindingId!==connection.sourceBindingId||
      actual.sourceRevision!==connection.sourceRevision||actual.width!==connection.width||actual.height!==connection.height||
      audioRequested&&!actual.audioReady)return false;
   if(check||this.monotonic()-checked>=1000){
    if(!g.allows(caller))return false;
    checked=this.monotonic();
   }
   return true;
  };
  const route:DesktopRoute={viewerId,surfaceId,clientInstanceId:r.clientInstanceId,
    current:()=>viewer.phase==='open'&&viewer.decoded&&valid()};
  const viewer:ActivityViewer={caller,group:g,route,audio:audioRequested,connection,valid,phase:'granted',decoded:false,
   closed:()=>this.drop(viewer,true)};
  this.viewers.set(viewerId,viewer);
  return result;
 }
 private recordCurrent(g:DesktopControl,caller:DesktopCaller,r:OperationRequest,res:OperationResult,
  details:Parameters<DesktopControl['record']>[3]={}){
  ensure(g.allows(caller));return g.record(caller,r,res,details);
 }
 private drop(v:ActivityViewer,pause:boolean,capacity=false){
  if(v.phase==='ended')return;
  v.phase='ended';v.decoded=false;this.viewers.delete(v.route.viewerId);
  try{v.close?.(capacity);}catch{/* withdrawal cannot retain a viewer */}
  if(pause&&v.group.controllingViewer===v.route.viewerId)void v.group.revoke('viewerDisconnected');
  try{this.ledger.revoke(v.route.viewerId);}catch{/* admission also requires the original in-memory instance */}
 }
 async operation(caller:DesktopCaller,sessionId:string,r:OperationRequest):Promise<OperationResult>{
  ensure(validateDesktopSessionRecord('OperationRequest',r).valid&&r.sessionId===sessionId,'invalidRequest');
  const g=this.find(caller,sessionId);
  const prior=this.ledger.existing(caller.subject,r);
  if(prior)return prior;
  this.touch(caller,r.clientInstanceId);
  const original=g.session;
  try{
   g.validate(caller,r);
   const client=r.clientInstanceId,action=r.operation;
   if(action==='getOperation'){
    g.reconcile();
    const old=this.ledger.lookup(caller.subject,sessionId,r.payload.targetOperationId);
    ensure(old,'notFound');
    return this.recordCurrent(g,caller,r,reply(g.session,r,'completed',old));
   }
   if(action==='describeSession')return this.recordCurrent(g,caller,r,reply(g.session,r,'completed',g.session));
   if(action==='heartbeat')return await g.heartbeat(caller,r);
   if(action==='attachViewer')return this.attach(caller,g,r);
   if(action==='detachViewer'){
    const {viewerId}=r.payload,v=this.viewers.get(viewerId);
    ensure(v&&v.group===g&&client===v.route.clientInstanceId&&!foreign(caller,v.caller.subject),'notFound');
    const controls=g.controllingViewer===viewerId;
    this.recordCurrent(g,caller,r,reply(g.session,r,'accepted'),{detach:viewerId});
    this.drop(v,false);
    if(controls)await g.revoke('viewerDetached');
    return this.recordCurrent(g,caller,r,reply(g.session,r,'completed',{detached:true}),{settle:true});
   }
   ensure(action!=='resumeHumanGame','unsupportedCapability');
   const viewer=Array.from(this.viewers.values()).find(v=>v.group===g&&v.route.clientInstanceId===client&&
     !foreign(caller,v.caller.subject)&&v.route.current());
   return await g.transition(caller,r,viewer?.route);
  }catch(error){
   const code=faultCode(error);
   if(code==='idempotencyConflict')throw error;
   const existing=this.ledger.lookup(caller.subject,sessionId,r.operationId);
   if(existing)return existing;
   const after=g.session;
   const result=reply(after,r,'rejected',null,code);
   if(r.resourceGroupId===after.resourceGroupId)this.recordCurrent(g,caller,r,result);
   try{caller.audit('desktop.'+r.operation,original.resourceGroupId,'denied',r.operationId,original.ownershipRevision,after.ownershipRevision);}
   catch{/* The rejected result itself grants nothing. */}
   return result;
  }
 }
 task(caller:DesktopCaller,sessionId:string,r:ActivityRequest){
  this.touch(caller,r.clientInstanceId);
  return this.tasks.command(caller,this.find(caller,sessionId),r);
 }
 tool(caller:DesktopCaller,assistantId:string){return this.tasks.tool(caller,assistantId);}
 events(caller:DesktopCaller,sessionId:string,clientId:string,after:number){
  this.touch(caller,clientId);
  const g=this.find(caller,sessionId);
  ensure(Number.isSafeInteger(after)&&after>=0,'invalidRequest');
  const result=this.ledger.events(sessionId,after,g.position);
  ensure(workspaceRecord('EventPage',result),'sourceUnavailable');
  if(result.gap)for(const v of this.viewers.values())if(v.group===g&&v.route.clientInstanceId===clientId)this.drop(v,true);
  return result;
 }
 async connect(caller:DesktopCaller,viewerId:string,clientId:string){
  this.touch(caller,clientId);
  const view=this.viewers.get(viewerId);
  ensure(view&&!foreign(caller,view.caller.subject)&&view.route.clientInstanceId===clientId&&view.phase==='granted','forbidden');
  await view.group.refresh();
  ensure(view.phase==='granted'&&view.valid(true),'forbidden');
  if(this.capacity()!=='available'){this.drop(view,false,true);throw new DesktopError('backpressure');}
  this.ledger.consume(caller.subject,view.group.session,viewerId,clientId);
  view.phase='connected';
  return structuredClone(view.connection);
 }
 viewer(caller:DesktopCaller,viewerId:string){
  const view=this.viewers.get(viewerId);
  ensure(view&&!foreign(caller,view.caller.subject)&&view.valid(true)&&view.phase!=='granted','forbidden');
  return view;
 }
 begin(caller:DesktopCaller,viewerId:string,clientId:string){
  this.touch(caller,clientId);
  const viewer=this.viewer(caller,viewerId);
  ensure(viewer.phase==='connected'&&viewer.route.clientInstanceId===clientId,'forbidden');
  if(this.capacity()!=='available'){this.drop(viewer,false,true);throw new DesktopError('backpressure');}
  viewer.phase='attaching';return viewer;
 }
 check(){
  if(this.stopped||this.checking)return;
  this.checking=true;
  try{
   this.reserve();
   const now=this.monotonic();
   for(const [key,owner] of this.clients)if(now-owner.seen>30*60*1000)this.clients.delete(key);
   for(const view of this.viewers.values())try{
    if(!view.valid(true))this.drop(view,true);
   }catch{this.drop(view,true);}
   for(const group of this.groups.values()){
    try{
     group.check();
     if(group.due)void group.refresh().catch(()=>{});
    }catch{void group.revoke('authorityLost',true);}
   }
   if(now-this.pruned>60000){this.pruned=now;this.ledger.prune();}
  }catch{
   for(const v of this.viewers.values())this.drop(v,true);
   for(const g of this.groups.values())void g.revoke('scopeLost',true);
  }finally{this.checking=false;}
 }
 retire(sessionId:string){
  this.tasks.retire(sessionId);
  for(const [id,c] of this.clients)if(c.subject.authenticatedSessionId===sessionId)this.clients.delete(id);
  for(const view of this.viewers.values())if(view.caller.subject.authenticatedSessionId===sessionId)this.drop(view,true);
  for(const group of this.groups.values())group.withdrawSession(sessionId);
 }
 async close(){
  if(this.stopped)return;
  this.stopped=true;clearInterval(this.clock);
  for(const v of this.viewers.values())this.drop(v,false);
  this.clients.clear();this.tasks.close();
  await Promise.allSettled(this.openings.values());
  await Promise.allSettled(Array.from(this.groups.values(),g=>g.close()));
  this.groups.clear();
 }
}
