import {createHash,randomUUID} from 'node:crypto';
import type {ObjectReview,ObjectStatus} from '@lifestream/providers-pwce';
import type {Database} from '@lifestream/storage-sqlite';
import {AuthenticationError} from '../auth/local-auth.ts';

export type ObjectOwner={
 principalId:string;assistantId:string;relationshipId:string;
 worldRef:string;siteRef:string;profileRef:string;contextKey:string;
 current:()=>boolean;
 allowed:(content?:string,memoryId?:string)=>boolean;
};
export type ObjectAssociation='none'|'requested'|'pending'|'saved'|'withheld'|'forgotten';
export type ObjectReceipt={
 actionRef:string;requestDigest:string;reviewRef:string;approvalRef:string|null;
 capability:ObjectReview['capability'];expiresAt:number;revision:number;
 state:'review'|'declined'|'submitted'|'expired'|ObjectStatus['state'];
 association:ObjectAssociation;memoryId:string|null;policyRevision:number|null;meaningDigest:string|null;
};
export const digest=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
export const memoryScope=(o:ObjectOwner)=>digest([o.principalId,o.assistantId,o.relationshipId]);
const scope=(o:ObjectOwner)=>digest([memoryScope(o),o.profileRef,o.worldRef,o.siteRef]);
const conflict=()=>new AuthenticationError(409,'object_review_changed');
const forbidden=()=>new AuthenticationError(403,'object_scope_changed');
export function assertObjectOwner(owner:ObjectOwner){
 if(!owner.current())throw forbidden();
}
const fields=`action_ref AS actionRef,request_digest AS requestDigest,capability,review_ref AS reviewRef,
 approval_ref AS approvalRef,expires_at AS expiresAt,state,association,memory_id AS memoryId,
 policy_revision AS policyRevision,meaning_digest AS meaningDigest,revision`;
export const summary=(row:ObjectReceipt)=>({actionRef:row.actionRef,capability:row.capability,
 state:row.state,association:row.association,revision:row.revision,expiresAt:new Date(row.expiresAt).toISOString()});
const pending=['submitted','running','outcomeUnknown'];

export class ObjectApprovals {
 private readonly db:Database;
 private readonly now:()=>number;
 constructor(db:Database,now=Date.now){this.db=db;this.now=now;}
 policy(owner:ObjectOwner){
  assertObjectOwner(owner);
  const stored=this.db.readGet<{enabled:number;revision:number}>(
    'SELECT revision,enabled FROM automatic_memory_policies WHERE scope_key=? AND principal_id=? AND relationship_id=? AND assistant_id=?',
    memoryScope(owner),owner.principalId,owner.relationshipId,owner.assistantId);
  return stored?.enabled===1&&owner.allowed()?stored.revision:null;
 }
 private sweep(){
  this.db.connection.prepare(`UPDATE object_action_receipts SET state='expired',revision=revision+1,updated_at=?,
    association=CASE WHEN association='none' THEN 'none' ELSE 'withheld' END,
    memory_key=NULL,memory_id=NULL,meaning_digest=NULL,policy_revision=NULL
    WHERE state='review' AND expires_at<=?`).run(this.now(),this.now());
 }
 read(owner:ObjectOwner,actionRef:string){
  assertObjectOwner(owner);this.sweep();
  const row=this.db.readGet<ObjectReceipt>(`SELECT ${fields} FROM object_action_receipts
   WHERE scope_key=? AND context_key=? AND action_ref=?`,scope(owner),owner.contextKey,actionRef);
  if(!row)throw new AuthenticationError(404,'object_action_unavailable');
  return row;
 }
 list(owner:ObjectOwner){
  assertObjectOwner(owner);this.sweep();
  return this.db.connection.prepare(`SELECT ${fields} FROM object_action_receipts WHERE scope_key=? AND context_key=?
   ORDER BY CASE WHEN state IN ('submitted','running','outcomeUnknown') OR association='pending' THEN 0 ELSE 1 END,
   updated_at DESC,action_ref LIMIT 64`).all(scope(owner),owner.contextKey).map(row=>summary(row as ObjectReceipt));
 }
 offer(owner:ObjectOwner,review:ObjectReview,meaning?:string){
  assertObjectOwner(owner);this.sweep();
  const expiry=Date.parse(review.expiresAt);
  if(review.disposition!=='approvalRequired'||!Number.isFinite(expiry)||expiry<=this.now()||expiry>this.now()+30000)
   throw conflict();
  const link=meaning!==undefined;
  const revision=link?this.policy(owner):null;
  if(link&&(!revision||review.capability!=='world.enrollItem'||typeof meaning!=='string'||!meaning.trim()||
    meaning!==meaning.trim()||meaning.length>240||/[\u0000-\u001f]/.test(meaning)||!owner.allowed(meaning)))throw forbidden();
  const key=scope(owner);
  assertObjectOwner(owner);
  this.db.transaction(tx=>{
   const existing=tx.get<{n:number}>('SELECT count(*) AS n FROM object_action_receipts WHERE scope_key=?',key);
   if(!existing||existing.n>=2048)throw new AuthenticationError(409,'object_history_capacity');
   tx.run(`INSERT INTO object_action_receipts(action_ref,scope_key,context_key,site_ref,capability,request_digest,
    review_ref,expires_at,updated_at,state,memory_key,policy_revision,meaning_digest,memory_id,association)
    VALUES(?,?,?,?,?,?,?,?,?,'review',?,?,?,?,?)`,review.actionRef,key,owner.contextKey,owner.siteRef,review.capability,
    review.requestDigest,review.reviewRef,expiry,this.now(),link?memoryScope(owner):null,revision,
    link?digest([review.actionRef,meaning]):null,link?randomUUID():null,link?'requested':'none');
  });
  return this.read(owner,review.actionRef);
 }
 private reviewed(owner:ObjectOwner,review:ObjectReview,revision:number){
  const row=this.read(owner,review.actionRef);
  if(row.state!=='review'||row.revision!==revision||row.requestDigest!==review.requestDigest||
    row.reviewRef!==review.reviewRef||row.capability!==review.capability||row.expiresAt!==Date.parse(review.expiresAt)||
    row.expiresAt<=this.now())throw conflict();
  return row;
 }
 approve(owner:ObjectOwner,review:ObjectReview,revision:number,meaning?:string){
  const row=this.reviewed(owner,review,revision);
  if(row.association==='requested'){
   if(!meaning||row.meaningDigest!==digest([row.actionRef,meaning])||this.policy(owner)!==row.policyRevision||
    !owner.allowed(meaning))throw conflict();
  }else if(meaning!==undefined||row.association!=='none')throw conflict();
  assertObjectOwner(owner);
  const update=this.db.connection.prepare(`UPDATE object_action_receipts
    SET state='submitted',approval_ref=?,revision=revision+1,updated_at=?
    WHERE action_ref=? AND revision=? AND state='review' AND expires_at>?`)
    .run(randomUUID(),this.now(),row.actionRef,revision,this.now());
  if(update.changes!==1)throw conflict();
  return this.read(owner,row.actionRef);
 }
 decline(owner:ObjectOwner,review:ObjectReview,revision:number){
  const row=this.reviewed(owner,review,revision);
  const update=this.db.connection.prepare(`UPDATE object_action_receipts SET state='declined',revision=revision+1,
   memory_key=NULL,memory_id=NULL,meaning_digest=NULL,policy_revision=NULL,
   association=CASE WHEN association='none' THEN 'none' ELSE 'withheld' END,updated_at=?
   WHERE action_ref=? AND revision=? AND state='review'`).run(this.now(),row.actionRef,revision);
  if(update.changes!==1)throw conflict();
  return this.read(owner,row.actionRef);
 }
 rejected(owner:ObjectOwner,actionRef:string){
  const row=this.read(owner,actionRef);
  if(row.state!=='submitted')throw conflict();
  const result=this.db.connection.prepare(`UPDATE object_action_receipts SET state='unavailable',
    association=CASE WHEN association='none' THEN 'none' ELSE 'withheld' END,meaning_digest=NULL,
    memory_id=NULL,memory_key=NULL,policy_revision=NULL,revision=revision+1,updated_at=?
    WHERE action_ref=? AND revision=? AND state='submitted'`).run(this.now(),actionRef,row.revision);
  if(result.changes!==1)throw conflict();
  return this.read(owner,actionRef);
 }
 unknown(owner:ObjectOwner,actionRef:string){
  const row=this.read(owner,actionRef);
  if(pending.includes(row.state))
   this.db.connection.prepare(`UPDATE object_action_receipts SET state='outcomeUnknown',updated_at=?,revision=revision+1
    WHERE action_ref=? AND revision=?`).run(this.now(),actionRef,row.revision);
  return this.read(owner,actionRef);
 }
 observe(owner:ObjectOwner,result:ObjectStatus){
  const row=this.read(owner,result.actionRef);
  if(row.approvalRef!==result.approvalRef||row.capability!==result.capability||
    row.requestDigest!==result.requestDigest)throw conflict();
  if(row.state===result.state)return row;
  if(!pending.includes(row.state))throw conflict();
  const linked=row.association==='requested'&&result.state==='completed';
  const discard=row.association==='requested'&&!linked&&!pending.includes(result.state);
  const update=this.db.connection.prepare(`UPDATE object_action_receipts
    SET state=?,updated_at=?,revision=revision+1,association=?,
     memory_id=CASE WHEN ? THEN NULL ELSE memory_id END,
     meaning_digest=CASE WHEN ? THEN NULL ELSE meaning_digest END,
     memory_key=CASE WHEN ? THEN NULL ELSE memory_key END,
     policy_revision=CASE WHEN ? THEN NULL ELSE policy_revision END
    WHERE action_ref=? AND revision=?`).run(result.state,this.now(),linked?'pending':discard?'withheld':row.association,
     +discard,+discard,+discard,+discard,row.actionRef,row.revision);
  if(update.changes!==1)throw conflict();
  return this.read(owner,row.actionRef);
 }
 link(owner:ObjectOwner,row:ObjectReceipt,association:'saved'|'withheld',memoryId:string|null){
  assertObjectOwner(owner);
  const update=this.db.connection.prepare(`UPDATE object_action_receipts SET association=?,meaning_digest=NULL,memory_id=?,
   policy_revision=NULL,memory_key=NULL,revision=revision+1,updated_at=? WHERE action_ref=? AND scope_key=?
   AND context_key=? AND association='pending' AND revision=?`)
   .run(association,memoryId,this.now(),row.actionRef,scope(owner),owner.contextKey,row.revision);
  if(update.changes!==1)throw conflict();
  return association;
 }
}
