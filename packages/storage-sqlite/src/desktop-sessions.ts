import {randomUUID} from 'node:crypto';
import {validateDesktopOperationResult,validateDesktopSessionRecord,validateDesktopSessionTransition,
  DESKTOP_SESSION_LIMITS,type OperationResult,type OperationRequest,type SessionEvent,type DesktopSession} from '@lifestream/contracts/desktop-session';
import {unifiedDesktopRequestDigest} from '@lifestream/contracts/unified-desktop-contracts';
import type {Database,Transaction} from './database.ts';

export type DesktopSource={installationId:string;processInstanceId:string;runId:string};
export type DesktopProjection=DesktopSource&{session:DesktopSession;sequence:number;heartbeat:number};
export type DesktopSubject={installationId:string;actorId:string;effectiveUserId:string;authenticatedSessionId:string;
  contextRef:string;generation:number;authorityRevision:number;conversationId:string};
export type DesktopAttachment={viewerId:string;surfaceId:string;sourceBindingId:string;sourceRevision:number;expiresAt:number};
export type DesktopJournalWrite={
  request:OperationRequest;subject:DesktopSubject;result:OperationResult;settle?:boolean;
};
type Change={session:DesktopSession;source:DesktopSource;before:DesktopProjection|null;
 type?:SessionEvent['type'];command?:DesktopJournalWrite;attach?:DesktopAttachment;
 detach?:string;operationId?:string|null;heartbeat?:number;retireAll?:boolean};
type Saved={session_id:string;installation_id:string;resource_group_id:string;projection_json:string;process_instance_id:string;
 run_id:string;event_sequence:number;heartbeat_sequence:number};
type OwnerRow={actor_id:string;effective_user_id:string;authenticated_session_id:string;installation_id:string;
 context_ref:string;context_generation:number;authority_revision:number;session_id:string;session_epoch:number;client_instance_id:string};
type Op=OwnerRow&{operation_id:string;request_digest:string;request_json:string;result_json:string;idempotency_key:string};
type Grant=OwnerRow&{viewer_id:string;surface_id:string;source_binding_id:string;source_revision:number;
 expires_at_ms:number;revoked:number;consumed:number};
type Data={conversationId:string;request:OperationRequest};
const requireCurrent=(ok:unknown,code='revisionConflict')=>{if(!ok)throw Object.assign(Error(code),{code});};
const belongs=(s:DesktopSubject,row:OwnerRow)=>row.actor_id===s.actorId&&row.effective_user_id===s.effectiveUserId&&
 row.authenticated_session_id===s.authenticatedSessionId&&row.installation_id===s.installationId&&row.context_ref===s.contextRef&&
 row.context_generation===s.generation&&row.authority_revision===s.authorityRevision;
const sourceKey=(value:DesktopProjection)=>[value.installationId,value.processInstanceId,value.runId,value.sequence,value.heartbeat,value.session];
const ownerColumns=(s:DesktopSubject,client:string)=>[s.actorId,s.effectiveUserId,s.authenticatedSessionId,s.installationId,client,
 s.contextRef,s.generation,s.authorityRevision];

function read(value:Saved|undefined):DesktopProjection|null{
 if(!value)return null;
 const session=JSON.parse(value.projection_json) as DesktopSession;
 requireCurrent(validateDesktopSessionRecord('DesktopSession',session).valid&&session.resourceGroupId===value.resource_group_id&&
   session.sessionId===value.session_id,'recoveryRequired');
 return {session,installationId:value.installation_id,processInstanceId:value.process_instance_id,runId:value.run_id,
  sequence:value.event_sequence,heartbeat:value.heartbeat_sequence};
}
function verified(row:Op){
 const data=JSON.parse(row.request_json) as Data;
 const result=JSON.parse(row.result_json) as OperationResult;
 requireCurrent(row.operation_id===data.request.operationId&&unifiedDesktopRequestDigest(data)===row.request_digest&&
  validateDesktopOperationResult(data.request,result).valid,'recoveryRequired');
 return {...data,result};
}

/** The existing 0072 tables hold projections and bounded control metadata only.
 * No host calls, screenshots, form contents or native credentials in a transaction. */
export class DesktopSessionStore {
 private db:Database;private now:()=>number;
 constructor(db:Database,now:()=>number=Date.now){this.db=db;this.now=now;}
 group(installation:string,groupId:string){
  return read(this.db.connection.prepare('SELECT * FROM desktop_sessions WHERE installation_id=? AND resource_group_id=?')
   .get(installation,groupId) as Saved|undefined);
 }
 lookup(subject:DesktopSubject,sessionId:string,targetOperationId:string,original?:OperationRequest):OperationResult|undefined{
  const row=this.db.connection.prepare('SELECT * FROM desktop_operations WHERE operation_id=?').get(targetOperationId) as Op|undefined;
  if(!row||!belongs(subject,row)||row.session_id!==sessionId)return;
  const stored=verified(row);
  if(stored.conversationId!==subject.conversationId)return;
  if(original)requireCurrent(row.request_digest===unifiedDesktopRequestDigest({conversationId:subject.conversationId,request:original}),'idempotencyConflict');
  return stored.result;
 }
 existing(subject:DesktopSubject,request:OperationRequest){
  const row=this.db.connection.prepare(`SELECT * FROM desktop_operations WHERE operation_id=? OR
   (actor_id=? AND effective_user_id=? AND session_id=? AND session_epoch=? AND idempotency_key=?)`)
    .get(request.operationId,subject.actorId,subject.effectiveUserId,request.sessionId,request.expectedSessionEpoch,request.idempotencyKey) as Op|undefined;
  if(!row)return;
  requireCurrent(belongs(subject,row)&&row.operation_id===request.operationId&&row.session_id===request.sessionId&&
    row.request_digest===unifiedDesktopRequestDigest({conversationId:subject.conversationId,request}),'idempotencyConflict');
  return verified(row).result;
 }
 unsettled(sessionId:string){
  const rows=this.db.connection.prepare(`SELECT * FROM desktop_operations WHERE session_id=? AND json_extract(request_json,'$.kind') IS NULL AND
    json_extract(result_json,'$.status') IN ('accepted','unknown') ORDER BY created_at_ms,operation_id LIMIT 128`).all(sessionId) as Op[];
  return rows.map(row=>{
   const {conversationId,request,result}=verified(row);
   const subject:DesktopSubject={actorId:row.actor_id,effectiveUserId:row.effective_user_id,installationId:row.installation_id,
    authenticatedSessionId:row.authenticated_session_id,authorityRevision:row.authority_revision,generation:row.context_generation,
    contextRef:row.context_ref,conversationId};
   return {subject,request,result};
  });
 }
 private command(tx:Transaction,value:DesktopJournalWrite){
  const {subject:s,request:r,result}=value;
  requireCurrent(validateDesktopOperationResult(r,result).valid,'invalidRequest');
  const data={conversationId:s.conversationId,request:r};
  const digest=unifiedDesktopRequestDigest(data);
  if(value.settle){
   const prior=tx.get<Op>('SELECT * FROM desktop_operations WHERE operation_id=?',r.operationId);
   requireCurrent(prior&&belongs(s,prior)&&prior.request_digest===digest&&['accepted','unknown'].includes(verified(prior).result.status));
   tx.run('UPDATE desktop_operations SET result_json=?,failure_code=? WHERE operation_id=?',
    JSON.stringify(result),result.error?.code??null,r.operationId);
  }else{
   requireCurrent(!this.existing(s,r),'idempotencyConflict');
   tx.run(`INSERT INTO desktop_operations(operation_id,actor_id,effective_user_id,authenticated_session_id,installation_id,
    client_instance_id,context_ref,context_generation,authority_revision,session_id,session_epoch,idempotency_key,request_digest,
    request_json,result_json,failure_code,created_at_ms) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,r.operationId,
    ...ownerColumns(s,r.clientInstanceId),r.sessionId,r.expectedSessionEpoch,r.idempotencyKey,digest,JSON.stringify(data),
    JSON.stringify(result),result.error?.code??null,this.now());
  }
 }
 commit(change:Change):DesktopProjection{
  const {session,source,before,type,command,attach}=change,id=session.sessionId;
  requireCurrent(before?validateDesktopSessionTransition(before.session,session).valid&&source.installationId===before.installationId:
    validateDesktopSessionRecord('DesktopSession',session).valid&&!session.owner,'invalidRequest');
  if(before&&!type)requireCurrent(JSON.stringify(before.session)===JSON.stringify(session));
  if(command)requireCurrent(command.subject.installationId===source.installationId&&command.subject.effectiveUserId===session.effectiveUserId&&
    command.request.sessionId===id&&command.request.resourceGroupId===session.resourceGroupId,'scopeChanged');
  const sequence=(before?.sequence??0)+(type?1:0);
  const heartbeat=change.heartbeat??(before?.session.owner?.leaseId===session.owner?.leaseId?before?.heartbeat??0:0);
  const at=new Date(Math.max(this.now(),Date.parse(session.updatedAt))).toISOString();
  const event:SessionEvent|undefined=type?{schemaVersion:'1.0.0',eventId:randomUUID(),eventSequence:sequence,sessionId:id,
    sessionEpoch:session.sessionEpoch,ownershipRevision:session.ownershipRevision,controlEpoch:session.controlEpoch,type,occurredAt:at,
    operationId:command?.request.operationId??change.operationId??null,snapshot:session}:undefined;
  if(event)requireCurrent(validateDesktopSessionRecord('SessionEvent',event).valid,'invalidRequest');
  this.db.transaction(tx=>{
   const current=read(tx.get<Saved>('SELECT * FROM desktop_sessions WHERE installation_id=? AND resource_group_id=?',
    source.installationId,session.resourceGroupId));
   requireCurrent(before?current&&JSON.stringify(sourceKey(current))===JSON.stringify(sourceKey(before)):!current);
   if(!before)tx.run('INSERT INTO desktop_sessions VALUES(?,?,?,?,?,?,?,?)',id,source.installationId,session.resourceGroupId,
     JSON.stringify(session),source.processInstanceId,source.runId,sequence,heartbeat);
   else if(type)tx.run(`UPDATE desktop_sessions SET projection_json=?,process_instance_id=?,run_id=?,event_sequence=?,
    heartbeat_sequence=? WHERE session_id=?`,JSON.stringify(session),source.processInstanceId,source.runId,sequence,heartbeat,id);
   if(command)this.command(tx,command);
   if(event){
    tx.run('INSERT INTO desktop_events VALUES(?,?,?)',id,sequence,JSON.stringify(event));
    tx.run('DELETE FROM desktop_events WHERE session_id=? AND event_sequence<=?',id,sequence-256);
   }
   if(attach){
    requireCurrent(command?.request.operation==='attachViewer'&&command.request.payload.surfaceId===attach.surfaceId&&
     session.surfaces.some(s=>s.surfaceId===attach.surfaceId&&s.sourceBindingId===attach.sourceBindingId&&s.sourceRevision===attach.sourceRevision&&s.availability==='ready')&&
     attach.expiresAt>this.now()&&attach.expiresAt<=this.now()+60000,'scopeChanged');
    tx.run(`INSERT INTO desktop_viewers(viewer_id,session_id,actor_id,effective_user_id,authenticated_session_id,
     installation_id,client_instance_id,context_ref,context_generation,authority_revision,session_epoch,surface_id,
     source_binding_id,source_revision,expires_at_ms) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,attach.viewerId,id,
     ...ownerColumns(command!.subject,command!.request.clientInstanceId),session.sessionEpoch,attach.surfaceId,
     attach.sourceBindingId,attach.sourceRevision,attach.expiresAt);
   }
   if(change.detach)tx.run('UPDATE desktop_viewers SET revoked=1 WHERE session_id=? AND viewer_id=?',id,change.detach);
   if(change.retireAll)tx.run('UPDATE desktop_viewers SET revoked=1 WHERE session_id=?',id);
  });
  return structuredClone({...source,session,sequence,heartbeat});
 }
 consume(s:DesktopSubject,session:DesktopSession,viewerId:string,clientId:string):DesktopAttachment{
  return this.db.transaction(tx=>{
   const grant=tx.get<Grant>('SELECT * FROM desktop_viewers WHERE viewer_id=?',viewerId);
   if(!grant||grant.revoked||grant.consumed||grant.expires_at_ms<=this.now()||!belongs(s,grant)||
     grant.client_instance_id!==clientId||grant.session_id!==session.sessionId||grant.session_epoch!==session.sessionEpoch)
    throw Object.assign(Error('forbidden'),{code:'forbidden'});
   const active=read(tx.get<Saved>('SELECT * FROM desktop_sessions WHERE session_id=?',session.sessionId));
   requireCurrent(active?.session.sessionEpoch===session.sessionEpoch&&active?.session.surfaces.some(source=>
    source.surfaceId===grant.surface_id&&source.sourceRevision===grant.source_revision&&source.sourceBindingId===grant.source_binding_id&&
    source.availability==='ready'),'sourceUnavailable');
   tx.run('UPDATE desktop_viewers SET consumed=1 WHERE viewer_id=?',viewerId);
   return {viewerId,surfaceId:grant.surface_id,sourceBindingId:grant.source_binding_id,
    sourceRevision:grant.source_revision,expiresAt:grant.expires_at_ms};
  });
 }
 revoke(viewerId:string){this.db.connection.prepare('UPDATE desktop_viewers SET revoked=1 WHERE viewer_id=?').run(viewerId);}
 events(sessionId:string,after:number,latest:number){
  const rows=this.db.connection.prepare(`SELECT event_json FROM desktop_events WHERE session_id=? AND event_sequence>?
    ORDER BY event_sequence LIMIT 64`).all(sessionId,after) as {event_json:string}[];
  const events=rows.map(r=>JSON.parse(r.event_json) as SessionEvent);
  const gap=after>latest||after<latest&&!events.length||events.some((event,index)=>event.sessionId!==sessionId||
    event.eventSequence!==after+1+index||!validateDesktopSessionRecord('SessionEvent',event).valid);
  return {schemaVersion:'1.0.0' as const,sessionId,after,gap,events:gap?[]:events,sequence:gap?latest:after+events.length};
 }
 prune(){
  this.db.transaction(tx=>{
   tx.run(`DELETE FROM desktop_operations WHERE created_at_ms<? AND json_extract(result_json,'$.status') IN ('completed','rejected')`,
      this.now()-DESKTOP_SESSION_LIMITS.ledgerMs);
   tx.run('DELETE FROM desktop_viewers WHERE revoked=1 OR (consumed=0 AND expires_at_ms<=?)',this.now());
  });
 }
}
