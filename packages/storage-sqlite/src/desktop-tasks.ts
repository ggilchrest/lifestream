import {activityRecord,type ActivityRequest,type ActivityResult} from '@lifestream/contracts/desktop-activity';
import {unifiedDesktopRequestDigest} from '@lifestream/contracts/unified-desktop-contracts';
import type {Database,Transaction} from './database.ts';
import {settleDesktopSave} from './conversation-delivery.ts';
import type {DesktopSubject} from './desktop-sessions.ts';

export type DesktopTurn={operationId:string;turnId:string;reserveSave:(tx:Transaction)=>void};
type Metadata={kind:'desktopActivity';turnId?:string;operation:ActivityRequest['operation'];conversationId:string;taskId:string;
 surfaceId:string;effectId:string|null;controlEpoch:number;sourceRevision:number};
type Row={actor_id:string;effective_user_id:string;authenticated_session_id:string;session_id:string;session_epoch:number;
 installation_id:string;context_ref:string;context_generation:number;authority_revision:number;operation_id:string;
 request_digest:string;request_json:string;result_json:string};
type State=ActivityResult['status'];
type Receipt={status:State;reason:string|null;effectId:string|null;committed:boolean};
const conflict=(code:string)=>Object.assign(Error(code),{code});
const metadata=(row:Row)=>JSON.parse(row.request_json) as Metadata;
const outcome=(row:Row)=>JSON.parse(row.result_json) as Receipt;
const authorized=(r:Row,s:DesktopSubject,session:string)=>{
 const meta=metadata(r);
 return meta.kind==='desktopActivity'&&r.session_id===session&&r.actor_id===s.actorId&&r.effective_user_id===s.effectiveUserId&&
  r.authenticated_session_id===s.authenticatedSessionId&&r.installation_id===s.installationId&&r.context_ref===s.contextRef&&
  r.context_generation===s.generation&&r.authority_revision===s.authorityRevision&&meta.conversationId===s.conversationId;
};

/** Only operation metadata survives. Text, DOM, page addresses, window
 * contents and a submitted form are never written to this ledger. */
export class DesktopTaskStore{
 private db:Database;
 constructor(database:Database){this.db=database;}
 private row(id:string){return this.db.connection.prepare('SELECT * FROM desktop_operations WHERE operation_id=?').get(id) as Row|undefined;}
 lookup(s:DesktopSubject,sessionId:string,id:string){
  const row=this.row(id);if(!row||!authorized(row,s,sessionId))return;
  return {...outcome(row),...metadata(row),operationId:id};
 }
 existing(s:DesktopSubject,r:ActivityRequest){
  const row=this.row(r.operationId);if(!row)return;
  if(!authorized(row,s,r.sessionId)||row.request_digest!==unifiedDesktopRequestDigest(r))throw conflict('idempotencyConflict');
  return outcome(row);
 }
 start(s:DesktopSubject,r:ActivityRequest,details:Pick<Metadata,'taskId'|'surfaceId'|'controlEpoch'|'sourceRevision'|'effectId'>,turn?:DesktopTurn){
  if(!activityRecord('ActivityRequest',r))throw conflict('invalidRequest');
  if(turn&&(r.operation!=='step'||turn.operationId!==r.operationId||s.actorId!==s.effectiveUserId))throw conflict('forbidden');
  const data:Metadata={kind:'desktopActivity',...(turn?{turnId:turn.turnId}:{}),operation:r.operation,conversationId:s.conversationId,
   taskId:details.taskId,surfaceId:details.surfaceId,controlEpoch:details.controlEpoch,
   sourceRevision:details.sourceRevision,effectId:details.effectId};
  const result:Receipt={status:'accepted',effectId:data.effectId,reason:null,committed:false};
  this.db.transaction(tx=>{
   if(this.existing(s,r))throw conflict('idempotencyConflict');
   if(!tx.get(`SELECT 1 FROM desktop_sessions WHERE session_id=? AND installation_id=?
     AND json_extract(projection_json,'$.sessionEpoch')=? AND json_extract(projection_json,'$.ownershipRevision')=?
     AND json_extract(projection_json,'$.effectiveUserId')=?`,
    r.sessionId,s.installationId,r.expectedSessionEpoch,r.expectedOwnershipRevision,s.effectiveUserId))throw conflict('scopeChanged');
   if(turn&&r.operation==='step'&&r.payload.action.operation==='save')turn.reserveSave(tx);
   tx.run(`INSERT INTO desktop_operations(operation_id,actor_id,effective_user_id,authenticated_session_id,
    installation_id,client_instance_id,context_ref,context_generation,authority_revision,session_id,session_epoch,
    idempotency_key,request_digest,request_json,result_json,created_at_ms) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    r.operationId,s.actorId,s.effectiveUserId,s.authenticatedSessionId,s.installationId,r.clientInstanceId,s.contextRef,
    s.generation,s.authorityRevision,r.sessionId,r.expectedSessionEpoch,r.operationId,unifiedDesktopRequestDigest(r),
    JSON.stringify(data),JSON.stringify(result),Date.now());
  });
 }
 finish(s:DesktopSubject,sessionId:string,id:string,receipt:Receipt){
  this.db.transaction(tx=>{
   const r=this.row(id);
   if(!r||!authorized(r,s,sessionId))throw conflict('forbidden');
   const old=outcome(r);
   if(!['accepted','unknown'].includes(old.status)||old.committed&&!receipt.committed||
     old.effectId&&receipt.effectId!==old.effectId)throw conflict('revisionConflict');
   const safe={status:receipt.status,reason:receipt.reason,effectId:receipt.effectId,committed:receipt.committed};
   tx.run('UPDATE desktop_operations SET result_json=?,failure_code=? WHERE operation_id=?',
    JSON.stringify(safe),safe.reason,id);
   const origin=metadata(r);
   if(origin.turnId&&origin.operation==='step'&&origin.effectId===id){
    const terminal=safe.committed?'committed':safe.status==='rejected'?'denied':'unknown';
    settleDesktopSave(tx,s,origin.turnId,id,terminal);
   }
  });
 }
 unresolved(sessionId:string){
  const rows=this.db.connection.prepare(`SELECT * FROM desktop_operations WHERE session_id=? AND
   json_extract(request_json,'$.kind')='desktopActivity' AND
   json_extract(result_json,'$.status') IN ('accepted','unknown') ORDER BY created_at_ms LIMIT 64`).all(sessionId) as Row[];
  return rows.map(r=>({...metadata(r),...outcome(r),operationId:r.operation_id}));
 }
}
