import {createHash} from "node:crypto";
import type {Database,Transaction} from "./database.ts";
import type {UnderstandingScope} from "./understanding.ts";

/** Draft metadata projection, not independent Discovery/Initiative authority.
 * All callbacks are trusted host-internal, synchronous and transaction-current.
 * Owner recovery epoch must come from the authoritative recovery mechanism, not
 * from the restored database. References/cursors must be opaque, credential-free
 * and expressly permitted by the host custody callbacks, never source text.
 * No caller/client/model supplied grant is accepted. */
export type DiscoveryLane = {kind:"public";sourceRef:string}|{kind:"private";accountRef:string;folderRef:string};
export type DiscoveryScope = UnderstandingScope & DiscoveryLane & {policyRevision:string};
export type SourceReference = {sourceRef:string;revisionRef:string;policyRef:string;rightsRef:string;validUntil:number};
export type FindingMetadata = {
  canonicalRef:string;materialRevision:string;purposeRef:string;
  threadRef:string|null;threadRevision:string|null;
  sources:readonly SourceReference[];factRefs:readonly string[];interestRefs:readonly string[];obligationRefs:readonly string[];
  uncertainty:"qualified"|"tentative"|"conflicting";areaRef:string|null;eventAt:number|null;actionAt:number|null;
  actionDeadline:number;earliestUsefulAt:number;lastUsefulAt:number;expiresAt:number;nextEvaluationAt:number;zone:string;
  disposition:"pending"|"deferred"|"verify"|"dismissed";reason:"sourceBacked"|"waitingWindow"|"uncertain"|"scopeCorrection"|"noUsefulOpportunity";
};
export type FindingControl = {handled:boolean;muted:boolean;snoozedUntil:number|null;correctionRef:string|null};
export type FindingReceiptLink = {materialRevision:string;outreachRef:string;receiptRef:string};
export type StoredFinding = FindingMetadata & {revision:number;control:FindingControl;receiptLinks:readonly FindingReceiptLink[]};
export type DueFindingReference = {digest:string;revision:number;status:"current"|"requiresReview"};
/** Structurally identical to runtime WakeCadence. Kept dependency-neutral:
 * the storage owner does not import or execute runtime policy. */
export type DurableWakeScope = {ownerRef:string;assistantRef:string;relationshipRef:string;policyRevision:string}&DiscoveryLane;
export type DurableWakeOutcome="useful"|"noWork"|"empty"|"incomplete"|"failure"|"cancelled";
export type DurableWakeCadence = {
  scope:DurableWakeScope;revision:number;recordedAt:number;nextDueAt:number;backoffStep:number;
  lastAttempt:{id:string;startedAt:number;expiresAt:number;dueAt:number;outcome:DurableWakeOutcome|null;finishedAt:number|null}|null;
};
export type CadenceProposal = {status:"proposed";expectedRevision:number|null;cadence:DurableWakeCadence;authority:false;reason:string};
export type StoredCadence = {cadence:DurableWakeCadence;reservationRef:string|null};
export type CursorPageProof = {
  scope:DurableWakeScope;pageRef:string;complete:true;coverage:"pageOnly";
  cursorAdvance:{from:string|null;to:string;caughtUp:boolean};
};
export type StoredCursor = {revision:number;cursor:string;caughtUp:boolean;lastPageRef:string};
export type DiscoveryStateContext = {
  scope:DiscoveryScope;recoveryEpoch:string;now:number;retainUntil:number;
  allowRead:boolean;allowWrite:boolean;allowCleanup:boolean;
  current:(tx:Transaction)=>boolean;
  /** Independent exact finding denial, supplied by the existing recovery owner. */
  findingCurrent?:(tx:Transaction,canonicalDigest:string)=>boolean;
  sourceCurrent:(tx:Transaction,source:SourceReference)=>boolean;
  referenceCurrent:(tx:Transaction,ref:string)=>boolean;
  materialChangeCurrent:(tx:Transaction,previous:StoredFinding,next:FindingMetadata)=>boolean;
  ownerControlCurrent:(tx:Transaction,finding:StoredFinding,next:FindingControl)=>boolean;
  receiptCurrent:(tx:Transaction,link:FindingReceiptLink)=>boolean;
  /** Must verify exact existing host reservation/idempotency and pure policy
   * transition under current authority. The DB holds no job or delivery truth. */
  cadenceTransitionCurrent:(tx:Transaction,previous:StoredCadence|null,next:StoredCadence)=>boolean;
  /** Must verify complete valid read-only page, current account/folder/custody,
   * existing reservation and exact cursor CAS; cursor must be safe opaque metadata. */
  cursorPageCurrent:(tx:Transaction,previous:StoredCursor|null,page:CursorPageProof)=>boolean;
};
export const discoveryStateBounds=Object.freeze({scopesPerOwner:64,findingsPerScope:128,erasuresPerScope:256,sources:8,references:16,receipts:8,cleanupBatch:128});
type ScopeRow={assistant_id:string;user_id:string;relationship_id:string;deployment_id:string;kind:string;source_ref:string|null;account_ref:string|null;folder_ref:string|null;
  policy_revision:string;recovery_epoch:string;owner_revision:number;clock_ms:number};
type FindingRow={canonical_key:string;revision:number;material_revision:string;expires_ms:number;next_evaluation_ms:number;payload_json:string};
type CadenceRow={revision:number;valid_until_ms:number;attempt_id:string|null;reservation_ref:string|null;payload_json:string|null};
type CursorRow={revision:number;valid_until_ms:number;cursor:string|null;caught_up:number;last_page_ref:string|null};
const ref=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9_.:-]{1,128}$/u.test(v);
const instant=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&Math.abs(v)<=8.64e15;
const integer=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0;
const only=(v:unknown,keys:readonly string[])=>v!==null&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).every(k=>keys.includes(k));
const oneOf=(v:unknown,options:readonly string[])=>typeof v==="string"&&options.includes(v);
const hash=(v:unknown)=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
export const discoveryScopeDigest=(s:DiscoveryScope)=>hash([s.assistantId,s.userId,s.relationshipId,s.deploymentId,s.kind,...(s.kind==="public"?[s.sourceRef]:[s.accountRef,s.folderRef])]);
const keyOf=discoveryScopeDigest;
export const discoveryFindingDigest=(id:string)=>hash(["finding",id]);
const canonicalKey=discoveryFindingDigest;
const scopeMatches=(s:DiscoveryScope,w:DurableWakeScope)=>!!w&&only(w,["ownerRef","assistantRef","relationshipRef","policyRevision","kind",...(w.kind==="public"?["sourceRef"]:["accountRef","folderRef"])])&&w.ownerRef===s.userId&&w.assistantRef===s.assistantId&&w.relationshipRef===s.relationshipId
  &&w.policyRevision===s.policyRevision&&w.kind===s.kind&&(s.kind==="public"?w.kind==="public"&&w.sourceRef===s.sourceRef:w.kind==="private"&&w.accountRef===s.accountRef&&w.folderRef===s.folderRef);
const goodScope=(s:DiscoveryScope)=>!!s&&[s.assistantId,s.userId,s.relationshipId,s.deploymentId,s.policyRevision].every(ref)
  &&(s.kind==="public"?ref(s.sourceRef):s.kind==="private"&&ref(s.accountRef)&&ref(s.folderRef));
const cursorSafe=(v:unknown):v is string=>typeof v==="string"&&v.length>0&&v.length<=512&&/^[\x21-\x7e]+$/u.test(v);
const checked=(fn:()=>boolean)=>{try{return fn()===true;}catch{return false;}};
const json=(v:unknown,max:number)=>{const value=JSON.stringify(v);if(Buffer.byteLength(value)>max)throw new Error("discovery_state_bound");return value;};
const refs=(v:readonly string[])=>Array.isArray(v)&&v.length<=discoveryStateBounds.references&&v.every(ref)&&new Set(v).size===v.length;
const sourceKey=(s:SourceReference)=>JSON.stringify([s.sourceRef,s.revisionRef,s.policyRef,s.rightsRef]);
const goodSource=(s:SourceReference)=>only(s,["sourceRef","revisionRef","policyRef","rightsRef","validUntil"])
  &&[s.sourceRef,s.revisionRef,s.policyRef,s.rightsRef].every(ref)&&instant(s.validUntil);
const goodZone=(zone:string)=>{if(typeof zone!=="string"||zone.length>128||/^[+-]/u.test(zone))return false;
  try {new Intl.DateTimeFormat("en-US",{timeZone:zone});return true;}catch{return false;}};
const goodControl=(v:FindingControl)=>only(v,["handled","muted","snoozedUntil","correctionRef"])&&typeof v.handled==="boolean"&&typeof v.muted==="boolean"
  &&(v.snoozedUntil===null||instant(v.snoozedUntil))&&(v.correctionRef===null||ref(v.correctionRef));
const goodLink=(v:FindingReceiptLink)=>only(v,["materialRevision","outreachRef","receiptRef"])&&[v.materialRevision,v.outreachRef,v.receiptRef].every(ref);
const findingKeys=["canonicalRef","materialRevision","purposeRef","threadRef","threadRevision","sources","factRefs","interestRefs","obligationRefs","uncertainty","areaRef","eventAt","actionAt",
  "actionDeadline","earliestUsefulAt","lastUsefulAt","expiresAt","nextEvaluationAt","zone","disposition","reason"];
function goodFinding(v:FindingMetadata):boolean {
  return only(v,findingKeys)&&[v.canonicalRef,v.materialRevision,v.purposeRef].every(ref)
    &&(v.threadRef===null?v.threadRevision===null:ref(v.threadRef)&&ref(v.threadRevision))
    &&Array.isArray(v.sources)&&v.sources.length>0&&v.sources.length<=discoveryStateBounds.sources&&v.sources.every(goodSource)
    &&new Set(v.sources.map(sourceKey)).size===v.sources.length&&refs(v.factRefs)&&refs(v.interestRefs)&&refs(v.obligationRefs)
    &&oneOf(v.uncertainty,["qualified","tentative","conflicting"])&&(v.areaRef===null||ref(v.areaRef))
    &&(v.eventAt===null||instant(v.eventAt))&&(v.actionAt===null||instant(v.actionAt))
    &&[v.actionDeadline,v.earliestUsefulAt,v.lastUsefulAt,v.expiresAt,v.nextEvaluationAt].every(instant)
    &&v.earliestUsefulAt<=v.lastUsefulAt&&v.lastUsefulAt<=v.actionDeadline&&v.lastUsefulAt<=v.expiresAt
    &&v.nextEvaluationAt<=v.expiresAt&&goodZone(v.zone)&&oneOf(v.disposition,["pending","deferred","verify","dismissed"])
    &&oneOf(v.reason,["sourceBacked","waitingWindow","uncertain","scopeCorrection","noUsefulOpportunity"]);
}
function goodCadence(v:DurableWakeCadence):boolean {
  if(!only(v,["scope","revision","recordedAt","nextDueAt","backoffStep","lastAttempt"])||!integer(v.revision)||!instant(v.recordedAt)||!instant(v.nextDueAt)
    ||!integer(v.backoffStep)||v.backoffStep>8||!only(v.scope,["ownerRef","assistantRef","relationshipRef","policyRevision","kind","sourceRef","accountRef","folderRef"]))return false;
  const a=v.lastAttempt;
  return a===null?v.backoffStep===0&&v.nextDueAt>v.recordedAt:only(a,["id","startedAt","expiresAt","dueAt","outcome","finishedAt"])
    &&ref(a.id)&&instant(a.startedAt)&&instant(a.expiresAt)&&a.expiresAt>a.startedAt&&a.expiresAt-a.startedAt<=86400000
    &&instant(a.dueAt)&&a.dueAt<=a.startedAt&&(a.outcome===null?a.finishedAt===null&&v.recordedAt===a.startedAt&&v.nextDueAt===a.dueAt:
      oneOf(a.outcome,["useful","noWork","empty","incomplete","failure","cancelled"])&&instant(a.finishedAt)&&a.finishedAt>=a.startedAt
      &&v.recordedAt===a.finishedAt&&v.nextDueAt>a.finishedAt);
}
function decodeFinding(row:FindingRow):StoredFinding|null {
  try {
    const r=JSON.parse(row.payload_json) as StoredFinding;
    const {revision,control,receiptLinks,...value}=r;
    return canonicalKey(value.canonicalRef)===row.canonical_key&&revision===row.revision&&value.materialRevision===row.material_revision&&value.expiresAt===row.expires_ms
      &&value.nextEvaluationAt===row.next_evaluation_ms&&goodFinding(value)&&goodControl(control)&&Array.isArray(receiptLinks)
      &&receiptLinks.length<=discoveryStateBounds.receipts&&receiptLinks.every(goodLink)?r:null;
  }catch{return null;}
}
const count=(tx:Transaction,sql:string,...params:unknown[])=>tx.get<{n:number}>(sql,...params)!.n;

/** Metadata-only repository. Use existing Database transactions and owner journal
 * observer; never call from speech hot path. Draft 0098 is not selected by default. */
export class DiscoveryStateRepository {
  constructor(private readonly db:Database){}
  private valid(c:DiscoveryStateContext,tx:Transaction,mode:"read"|"write"|"cleanup"):boolean {
    return !!c&&goodScope(c.scope)&&ref(c.recoveryEpoch)&&instant(c.now)&&instant(c.retainUntil)
      &&(mode==="cleanup"||c.now<c.retainUntil)
      &&(mode==="read"?c.allowRead===true:mode==="write"?c.allowWrite===true:c.allowCleanup===true)
      &&checked(()=>c.current(tx));
  }
  private scope(tx:Transaction,c:DiscoveryStateContext):ScopeRow|undefined {
    return tx.get<ScopeRow>("SELECT assistant_id,user_id,relationship_id,deployment_id,kind,source_ref,account_ref,folder_ref,policy_revision,recovery_epoch,owner_revision,clock_ms FROM discovery_state_scopes WHERE scope_key=?",keyOf(c.scope));
  }
  private currentRow(row:ScopeRow|undefined,c:DiscoveryStateContext):boolean {
    const s=c.scope;
    return !!row&&row.assistant_id===s.assistantId&&row.user_id===s.userId&&row.relationship_id===s.relationshipId&&row.deployment_id===s.deploymentId&&row.kind===s.kind
      &&(s.kind==="public"?row.source_ref===s.sourceRef&&row.account_ref===null&&row.folder_ref===null:row.source_ref===null&&row.account_ref===s.accountRef&&row.folder_ref===s.folderRef)
      &&row.policy_revision===c.scope.policyRevision&&row.recovery_epoch===c.recoveryEpoch&&row.clock_ms<=c.now&&integer(row.owner_revision);
  }
  private ensureScope(tx:Transaction,c:DiscoveryStateContext):ScopeRow|null {
    const prior=this.scope(tx,c);
    if(prior)return this.currentRow(prior,c)?prior:null;
    const s=c.scope;
    if(count(tx,"SELECT count(*) AS n FROM discovery_state_scopes WHERE assistant_id=? AND user_id=? AND relationship_id=? AND deployment_id=?",
      s.assistantId,s.userId,s.relationshipId,s.deploymentId)>=discoveryStateBounds.scopesPerOwner)return null;
    tx.run("INSERT INTO discovery_state_scopes VALUES (?,?,?,?,?,?,?,?,?,?,?,0,?)",keyOf(s),s.assistantId,s.userId,s.relationshipId,s.deploymentId,s.kind,s.kind==="public"?s.sourceRef:null,s.kind==="private"?s.accountRef:null,s.kind==="private"?s.folderRef:null,s.policyRevision,c.recoveryEpoch,c.now);
    return this.scope(tx,c)??null;
  }
  private changed(tx:Transaction,c:DiscoveryStateContext,row:ScopeRow):void {
    if(row.owner_revision>=Number.MAX_SAFE_INTEGER)throw Error("discovery_revision_exhausted");
    tx.run("UPDATE discovery_state_scopes SET owner_revision=?,clock_ms=? WHERE scope_key=? AND owner_revision=?",row.owner_revision+1,c.now,keyOf(c.scope),row.owner_revision);
    tx.recordOwnerChange({owner:"assistant_discovery",principalId:c.scope.userId,assistantId:c.scope.assistantId,relationshipId:c.scope.relationshipId,
      ownerId:keyOf(c.scope),beforeRevision:row.owner_revision,afterRevision:row.owner_revision+1});
  }
  private findingRow(tx:Transaction,c:DiscoveryStateContext,id:string):FindingRow|undefined {
    return tx.get<FindingRow>("SELECT canonical_key,revision,material_revision,expires_ms,next_evaluation_ms,payload_json FROM discovery_state_findings WHERE scope_key=? AND canonical_key=?",keyOf(c.scope),canonicalKey(id));
  }
  private metadataCurrent(tx:Transaction,c:DiscoveryStateContext,v:FindingMetadata):boolean {
    return (!c.findingCurrent||checked(()=>c.findingCurrent!(tx,canonicalKey(v.canonicalRef))))
      &&(c.scope.kind==="private"?v.threadRef===v.canonicalRef&&v.threadRevision!==null:v.threadRef===null&&v.threadRevision===null)
      &&v.expiresAt>c.now&&v.expiresAt<=c.retainUntil
      &&v.sources.every(s=>s.validUntil>c.now&&checked(()=>c.sourceCurrent(tx,s)))
      &&[v.canonicalRef,v.materialRevision,v.purposeRef,...v.factRefs,...v.interestRefs,...v.obligationRefs,...(v.threadRef===null?[]:[v.threadRef,v.threadRevision!]),...(v.areaRef===null?[]:[v.areaRef])].every(r=>checked(()=>c.referenceCurrent(tx,r)));
  }
  private readable(tx:Transaction,c:DiscoveryStateContext,row:FindingRow|undefined):StoredFinding|null {
    const v=row?decodeFinding(row):null;
    if(!v||!this.metadataCurrent(tx,c,v)||(v.control.correctionRef!==null&&!checked(()=>c.referenceCurrent(tx,v.control.correctionRef!)))
      ||!v.receiptLinks.every(r=>checked(()=>c.receiptCurrent(tx,r))))return null;
    return v;
  }
  getFinding(c:DiscoveryStateContext,id:string):StoredFinding|null {
    return this.db.transaction(tx=>{
      if(!ref(id)||!this.valid(c,tx,"read")||!this.currentRow(this.scope(tx,c),c))return null;
      const v=this.readable(tx,c,this.findingRow(tx,c,id));
      return v&&v.canonicalRef===id&&this.valid(c,tx,"read")?v:null;
    });
  }
  dueFindings(c:DiscoveryStateContext,limit=discoveryStateBounds.findingsPerScope):StoredFinding[] {
    return this.db.transaction(tx=>{
      if(!integer(limit)||limit<1||limit>discoveryStateBounds.findingsPerScope||!this.valid(c,tx,"read")||!this.currentRow(this.scope(tx,c),c))return [];
      const rows=tx.all<FindingRow>("SELECT canonical_key,revision,material_revision,expires_ms,next_evaluation_ms,payload_json FROM discovery_state_findings WHERE scope_key=? AND next_evaluation_ms<=? AND expires_ms>? ORDER BY next_evaluation_ms,canonical_key LIMIT ?",keyOf(c.scope),c.now,c.now,discoveryStateBounds.findingsPerScope);
      const values=rows.flatMap(row=>{const f=this.readable(tx,c,row);
        return f&&!f.control.handled&&!f.control.muted&&(f.control.snoozedUntil===null||f.control.snoozedUntil<=c.now)
          &&f.disposition!=="dismissed"&&c.now>=f.earliestUsefulAt&&c.now<f.lastUsefulAt&&c.now<f.actionDeadline?[f]:[];});
      return this.valid(c,tx,"read")?values.slice(0,limit):[];
    });
  }
  /** Host-only bounded inventory. A stale row must be distinguishable from
   * no finding without returning any of its now-unadmitted evidence. */
  reviewDueReferences(c:DiscoveryStateContext,limit=discoveryStateBounds.findingsPerScope):DueFindingReference[]|null {
    return this.db.transaction(tx=>{
      if(!integer(limit)||limit<1||limit>discoveryStateBounds.findingsPerScope||!this.valid(c,tx,"read")||!this.currentRow(this.scope(tx,c),c))return null;
      const rows=tx.all<FindingRow>("SELECT canonical_key,revision,material_revision,expires_ms,next_evaluation_ms,payload_json FROM discovery_state_findings WHERE scope_key=? AND next_evaluation_ms<=? AND expires_ms>? ORDER BY next_evaluation_ms,canonical_key LIMIT ?",keyOf(c.scope),c.now,c.now,limit);
      const result:DueFindingReference[]=rows.map(row=>({digest:row.canonical_key,revision:row.revision,status:this.readable(tx,c,row)?"current":"requiresReview"}));
      return this.valid(c,tx,"read")?result:null;
    });
  }
  private writeFinding(tx:Transaction,c:DiscoveryStateContext,row:ScopeRow,value:StoredFinding,oldRevision:number|null):StoredFinding {
    const payload=json(value,16384),key=keyOf(c.scope),id=canonicalKey(value.canonicalRef);
    if(oldRevision===null)tx.run("INSERT INTO discovery_state_findings VALUES (?,?,?,?,?,?,?)",key,id,value.revision,value.materialRevision,value.expiresAt,value.nextEvaluationAt,payload);
    else tx.run("UPDATE discovery_state_findings SET revision=?,material_revision=?,expires_ms=?,next_evaluation_ms=?,payload_json=? WHERE scope_key=? AND canonical_key=? AND revision=?",
      value.revision,value.materialRevision,value.expiresAt,value.nextEvaluationAt,payload,key,id,oldRevision);
    this.changed(tx,c,row);return value;
  }
  putFinding(c:DiscoveryStateContext,expectedRevision:number|null,next:FindingMetadata):StoredFinding|null {
    return this.db.transaction(tx=>{
      if(!this.valid(c,tx,"write")||!goodFinding(next)||!this.metadataCurrent(tx,c,next))return null;
      const id=next.canonicalRef,key=keyOf(c.scope),priorScope=this.scope(tx,c);
      if(priorScope&&!this.currentRow(priorScope,c))return null;
      if(tx.get("SELECT 1 FROM discovery_state_erasures WHERE scope_key=? AND canonical_key=?",key,canonicalKey(id)))return null;
      const previousRow=this.findingRow(tx,c,id),previous=previousRow?decodeFinding(previousRow):null;
      if(previousRow&&(!previous||previous.canonicalRef!==id||previous.revision!==expectedRevision||previous.revision>=Number.MAX_SAFE_INTEGER))return null;
      if(!previousRow&&(expectedRevision!==null||count(tx,"SELECT count(*) AS n FROM discovery_state_findings WHERE scope_key=?",key)>=discoveryStateBounds.findingsPerScope))return null;
      const changed=previous!==null&&previous.materialRevision!==next.materialRevision;
      if(changed&&!checked(()=>c.materialChangeCurrent(tx,previous!,next)))return null;
      // Keep only currently permitted corroboration; never carry revoked sources forward.
      const sources=new Map(next.sources.map(s=>[sourceKey(s),s]));
      if(previous)for(const s of previous.sources)if(s.validUntil>c.now&&checked(()=>c.sourceCurrent(tx,s))&&!sources.has(sourceKey(s)))sources.set(sourceKey(s),s);
      if(sources.size>discoveryStateBounds.sources)return null;
      const control:FindingControl=previous?{...previous.control,handled:changed?false:previous.control.handled}:{handled:false,muted:false,snoozedUntil:null,correctionRef:null};
      if(control.correctionRef!==null&&!checked(()=>c.referenceCurrent(tx,control.correctionRef!)))return null;
      const receiptLinks=previous?.receiptLinks??[];
      if(!receiptLinks.every(r=>checked(()=>c.receiptCurrent(tx,r))))return null;
      const value:StoredFinding={...structuredClone(next),sources:[...sources.values()].map(s=>({...s})),revision:(previous?.revision??0)+1,control,receiptLinks:structuredClone(receiptLinks)};
      if(!this.metadataCurrent(tx,c,value)||!this.valid(c,tx,"write"))return null;
      // Validate byte bound before creating a missing scope.
      if(Buffer.byteLength(JSON.stringify(value))>16384)return null;
      const row=this.ensureScope(tx,c);return row?this.writeFinding(tx,c,row,value,expectedRevision):null;
    });
  }
  setFindingControl(c:DiscoveryStateContext,id:string,expectedRevision:number,control:FindingControl):StoredFinding|null {
    return this.db.transaction(tx=>{
      if(!ref(id)||!goodControl(control)||!this.valid(c,tx,"write"))return null;
      const row=this.scope(tx,c);if(!row||!this.currentRow(row,c))return null;
      const old=this.readable(tx,c,this.findingRow(tx,c,id));
      if(!row||!this.currentRow(row,c)||!old||old.revision!==expectedRevision||old.revision>=Number.MAX_SAFE_INTEGER
        ||(control.correctionRef!==null&&!checked(()=>c.referenceCurrent(tx,control.correctionRef!)))
        ||(control.snoozedUntil!==null&&control.snoozedUntil>old.expiresAt)||!checked(()=>c.ownerControlCurrent(tx,old,control))||!this.valid(c,tx,"write"))return null;
      return this.writeFinding(tx,c,row,{...old,control:{...control},revision:old.revision+1},expectedRevision);
    });
  }
  linkReceipt(c:DiscoveryStateContext,id:string,expectedRevision:number,link:FindingReceiptLink):StoredFinding|null {
    return this.db.transaction(tx=>{
      if(!ref(id)||!goodLink(link)||!this.valid(c,tx,"write")||!checked(()=>c.receiptCurrent(tx,link)))return null;
      const row=this.scope(tx,c);if(!row||!this.currentRow(row,c))return null;
      const old=this.readable(tx,c,this.findingRow(tx,c,id));
      if(!row||!this.currentRow(row,c)||!old||old.revision!==expectedRevision||old.revision>=Number.MAX_SAFE_INTEGER||link.materialRevision!==old.materialRevision)return null;
      const existing=old.receiptLinks.find(r=>r.outreachRef===link.outreachRef||r.receiptRef===link.receiptRef);
      if(existing)return existing.materialRevision===link.materialRevision&&existing.outreachRef===link.outreachRef&&existing.receiptRef===link.receiptRef&&this.valid(c,tx,"write")?old:null;
      if(old.receiptLinks.length>=discoveryStateBounds.receipts||!this.valid(c,tx,"write"))return null;
      return this.writeFinding(tx,c,row,{...old,revision:old.revision+1,receiptLinks:[...old.receiptLinks,{...link}]},expectedRevision);
    });
  }
  /** Host must admit the exact owner erasure in its existing recovery journal;
   * replay uses applyFindingErasureFence, not an independent erasure ledger. */
  eraseFinding(c:DiscoveryStateContext,id:string,expectedRevision:number):boolean {
    return this.db.transaction(tx=>{
      if(!ref(id)||!this.valid(c,tx,"cleanup"))return false;
      const row=this.scope(tx,c),old=this.findingRow(tx,c,id),key=keyOf(c.scope),canonical=canonicalKey(id);
      if(!row||!this.currentRow(row,c)||!old||old.revision!==expectedRevision
        ||count(tx,"SELECT count(*) AS n FROM discovery_state_erasures WHERE scope_key=?",key)>=discoveryStateBounds.erasuresPerScope
        ||!this.valid(c,tx,"cleanup"))return false;
      tx.run("INSERT INTO discovery_state_erasures VALUES (?,?)",key,canonical);
      tx.run("DELETE FROM discovery_state_findings WHERE scope_key=? AND canonical_key=? AND revision=?",key,canonical,expectedRevision);
      this.changed(tx,c,row);return true;
    });
  }
  private cadenceRow(tx:Transaction,c:DiscoveryStateContext):CadenceRow|undefined {
    return tx.get<CadenceRow>("SELECT revision,valid_until_ms,attempt_id,reservation_ref,payload_json FROM discovery_state_cadence WHERE scope_key=?",keyOf(c.scope));
  }
  private decodeCadence(c:DiscoveryStateContext,row:CadenceRow|undefined):StoredCadence|null {
    if(!row||row.payload_json===null||row.valid_until_ms<=c.now||row.valid_until_ms>c.retainUntil)return null;
    try {
      const cadence=JSON.parse(row.payload_json) as DurableWakeCadence;
      if(!goodCadence(cadence)||!scopeMatches(c.scope,cadence.scope)||cadence.revision!==row.revision||cadence.recordedAt>c.now
        ||(cadence.lastAttempt?.id??null)!==row.attempt_id||(row.attempt_id===null?row.reservation_ref!==null:!ref(row.reservation_ref)))return null;
      return {cadence,reservationRef:row.reservation_ref};
    }catch{return null;}
  }
  getCadence(c:DiscoveryStateContext):StoredCadence|null {
    return this.db.transaction(tx=>{
      if(!this.valid(c,tx,"read")||!this.currentRow(this.scope(tx,c),c))return null;
      const value=this.decodeCadence(c,this.cadenceRow(tx,c));
      return value&&(value.reservationRef===null||checked(()=>c.referenceCurrent(tx,value.reservationRef!)))&&this.valid(c,tx,"read")?value:null;
    });
  }
  saveCadence(c:DiscoveryStateContext,proposal:CadenceProposal,reservationRef:string|null):StoredCadence|null {
    return this.db.transaction(tx=>{
      if(!this.valid(c,tx,"write")||!only(proposal,["status","expectedRevision","cadence","authority","reason"])
        ||proposal.status!=="proposed"||proposal.authority!==false||!goodCadence(proposal.cadence)||!scopeMatches(c.scope,proposal.cadence.scope))return null;
      const next=proposal.cadence,a=next.lastAttempt,expected=proposal.expectedRevision;
      if(next.recordedAt>c.now||next.nextDueAt>c.retainUntil||(a===null?reservationRef!==null:!ref(reservationRef)))return null;
      const scope=this.scope(tx,c),row=this.cadenceRow(tx,c),previous=this.decodeCadence(c,row);
      if(scope&&(!this.currentRow(scope,c)||next.recordedAt<scope.clock_ms))return null;
      if(row&&!previous)return null; // expired or stale state requires owner reconciliation, never reset/replay
      if(!previous){
        if(expected!==null||next.revision!==0||a!==null||proposal.reason!=="initialCadence")return null;
      }else{
        const old=previous.cadence,b=old.lastAttempt;
        if(expected!==old.revision||next.revision!==old.revision+1||next.recordedAt<old.recordedAt||!a)return null;
        if(b?.outcome===null){
          if(a.id!==b.id||a.startedAt!==b.startedAt||a.expiresAt!==b.expiresAt||a.dueAt!==b.dueAt||a.outcome===null
            ||reservationRef!==previous.reservationRef||a.finishedAt===null
            ||(a.finishedAt>=a.expiresAt&&a.outcome!=="failure"&&a.outcome!=="cancelled")
            ||next.backoffStep!==(a.outcome==="useful"?0:Math.min(8,old.backoffStep+1))
            ||proposal.reason!==(a.outcome==="useful"?"ordinaryCadence":"boundedBackoff"))return null;
        }else{
          if(a.outcome!==null||a.dueAt!==old.nextDueAt||a.startedAt<old.nextDueAt||a.id===b?.id
            ||next.backoffStep!==old.backoffStep||proposal.reason!=="attemptRecorded"
            ||tx.get("SELECT 1 FROM discovery_state_cadence WHERE attempt_id=?",a.id))return null;
        }
      }
      if(reservationRef!==null&&!checked(()=>c.referenceCurrent(tx,reservationRef)))return null;
      const value:StoredCadence={cadence:structuredClone(next),reservationRef};
      if(!checked(()=>c.cadenceTransitionCurrent(tx,previous,value))||!this.valid(c,tx,"write"))return null;
      const state=this.ensureScope(tx,c);if(!state)return null;
      const payload=json(value.cadence,4096),key=keyOf(c.scope);
      if(!row)tx.run("INSERT INTO discovery_state_cadence VALUES (?,?,?,?,?,?)",key,next.revision,c.retainUntil,a?.id??null,reservationRef,payload);
      else tx.run("UPDATE discovery_state_cadence SET revision=?,valid_until_ms=?,attempt_id=?,reservation_ref=?,payload_json=? WHERE scope_key=? AND revision=?",
        next.revision,c.retainUntil,a?.id??null,reservationRef,payload,key,expected);
      this.changed(tx,c,state);return value;
    });
  }
  private cursorRow(tx:Transaction,c:DiscoveryStateContext):CursorRow|undefined {
    return tx.get<CursorRow>("SELECT revision,valid_until_ms,cursor,caught_up,last_page_ref FROM discovery_state_cursors WHERE scope_key=?",keyOf(c.scope));
  }
  private decodeCursor(c:DiscoveryStateContext,row:CursorRow|undefined):StoredCursor|null {
    return row&&integer(row.revision)&&row.revision>=1&&row.valid_until_ms>c.now&&row.valid_until_ms<=c.retainUntil&&cursorSafe(row.cursor)
      &&ref(row.last_page_ref)&&(row.caught_up===0||row.caught_up===1)?{revision:row.revision,cursor:row.cursor,caughtUp:row.caught_up===1,lastPageRef:row.last_page_ref}:null;
  }
  getCursor(c:DiscoveryStateContext):StoredCursor|null {
    return this.db.transaction(tx=>{
      if(!this.valid(c,tx,"read")||c.scope.kind!=="private"||!this.currentRow(this.scope(tx,c),c))return null;
      const value=this.decodeCursor(c,this.cursorRow(tx,c));
      return value&&checked(()=>c.referenceCurrent(tx,value.lastPageRef))&&this.valid(c,tx,"read")?value:null;
    });
  }
  commitCursor(c:DiscoveryStateContext,expectedRevision:number|null,page:CursorPageProof):StoredCursor|null {
    return this.db.transaction(tx=>{
      if(!this.valid(c,tx,"write")||c.scope.kind!=="private"||!only(page,["scope","pageRef","complete","coverage","cursorAdvance"])
        ||page.complete!==true||page.coverage!=="pageOnly"||!scopeMatches(c.scope,page.scope)||!ref(page.pageRef))return null;
      const a=page.cursorAdvance;
      if(!only(a,["from","to","caughtUp"])||(a.from!==null&&!cursorSafe(a.from))||!cursorSafe(a.to)||typeof a.caughtUp!=="boolean"
        ||(a.from===a.to&&!a.caughtUp))return null;
      const state=this.scope(tx,c),row=this.cursorRow(tx,c),previous=this.decodeCursor(c,row);
      if(state&&!this.currentRow(state,c)||row&&!previous||previous&&previous.revision!==expectedRevision||!previous&&expectedRevision!==null
        ||previous&&(a.from!==previous.cursor||previous.lastPageRef===page.pageRef||previous.revision>=Number.MAX_SAFE_INTEGER))return null;
      if(!checked(()=>c.referenceCurrent(tx,page.pageRef))||!checked(()=>c.cursorPageCurrent(tx,previous,page))||!this.valid(c,tx,"write"))return null;
      const scope=this.ensureScope(tx,c);if(!scope)return null;
      const value:StoredCursor={revision:(previous?.revision??0)+1,cursor:a.to,caughtUp:a.caughtUp,lastPageRef:page.pageRef};
      const key=keyOf(c.scope);
      if(!row)tx.run("INSERT INTO discovery_state_cursors VALUES (?,?,?,?,?,?)",key,value.revision,c.retainUntil,value.cursor,value.lastPageRef,value.caughtUp?1:0);
      else tx.run("UPDATE discovery_state_cursors SET revision=?,valid_until_ms=?,cursor=?,last_page_ref=?,caught_up=? WHERE scope_key=? AND revision=?",
        value.revision,c.retainUntil,value.cursor,value.lastPageRef,value.caughtUp?1:0,key,expectedRevision);
      this.changed(tx,c,scope);return value;
    });
  }
  /** Existing retention owner calls bounded owner-specific cleanup. No unresolved
   * attempt or cursor is reset by this sweep. Erasure digests remain fenced. */
  pruneExpiredFindings(c:DiscoveryStateContext,limit=discoveryStateBounds.cleanupBatch):number {
    return this.db.transaction(tx=>{
      if(!integer(limit)||limit<1||limit>discoveryStateBounds.cleanupBatch||!this.valid(c,tx,"cleanup"))return 0;
      const row=this.scope(tx,c);if(!row||!this.currentRow(row,c))return 0;
      const key=keyOf(c.scope);
      const targets=tx.all<{canonical_key:string}>("SELECT canonical_key FROM discovery_state_findings WHERE scope_key=? AND expires_ms<=? ORDER BY expires_ms,canonical_key LIMIT ?",key,c.now,limit);
      if(!targets.length||!this.valid(c,tx,"cleanup"))return 0;
      for(const target of targets)tx.run("DELETE FROM discovery_state_findings WHERE scope_key=? AND canonical_key=?",key,target.canonical_key);
      this.changed(tx,c,row);return targets.length;
    });
  }
  /** Retire expired opaque cadence/cursor payloads while keeping a revision
   * fence. Missing-state admission cannot reset retired rows. Existing job
   * ledger/recovery owner must reconcile unresolved attempts before reinitializing
   * an explicitly refreshed scope. No separate permanent attempt history. */
  pruneExpiredMetadata(c:DiscoveryStateContext):number {
    return this.db.transaction(tx=>{
      if(!this.valid(c,tx,"cleanup"))return 0;
      const row=this.scope(tx,c);if(!row||!this.currentRow(row,c))return 0;
      const cadence=this.cadenceRow(tx,c),cursor=this.cursorRow(tx,c),key=keyOf(c.scope);
      const retireCadence=!!cadence&&cadence.payload_json!==null&&cadence.valid_until_ms<=c.now;
      const retireCursor=!!cursor&&cursor.cursor!==null&&cursor.valid_until_ms<=c.now;
      if(!retireCadence&&!retireCursor||!this.valid(c,tx,"cleanup"))return 0;
      if(retireCadence)tx.run("UPDATE discovery_state_cadence SET payload_json=NULL,attempt_id=NULL,reservation_ref=NULL WHERE scope_key=?",key);
      if(retireCursor)tx.run("UPDATE discovery_state_cursors SET cursor=NULL,last_page_ref=NULL,caught_up=0 WHERE scope_key=?",key);
      this.changed(tx,c,row);return Number(retireCadence)+Number(retireCursor);
    });
  }
  /** Recovery owner must call only for an externally journal-authorized exact
   * scope fence. It can replay into an older image: old scope rows remain denied
   * before replay because authoritative recoveryEpoch is supplied by the host.
   * Never derive the new epoch from the restored image or grant a new scope here. */
  static applyScopeRecoveryFence(tx:Transaction,scope:DiscoveryScope,recoveryEpoch:string,now:number):void {
    if(!goodScope(scope)||!ref(recoveryEpoch)||!instant(now))throw Error("discovery_recovery_fence_invalid");
    if(!tx.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='discovery_state_scopes'"))return;
    const key=keyOf(scope),old=tx.get<ScopeRow>("SELECT assistant_id,user_id,relationship_id,deployment_id,kind,source_ref,account_ref,folder_ref,policy_revision,recovery_epoch,owner_revision,clock_ms FROM discovery_state_scopes WHERE scope_key=?",key);
    if(old?.recovery_epoch===recoveryEpoch&&old.policy_revision===scope.policyRevision)return;
    const revision=old?.owner_revision??0;
    if(revision>=Number.MAX_SAFE_INTEGER)throw Error("discovery_revision_exhausted");
    if(!old){
      if(count(tx,"SELECT count(*) AS n FROM discovery_state_scopes WHERE assistant_id=? AND user_id=? AND relationship_id=? AND deployment_id=?",
        scope.assistantId,scope.userId,scope.relationshipId,scope.deploymentId)>=discoveryStateBounds.scopesPerOwner)throw Error("discovery_scope_bound");
      tx.run("INSERT INTO discovery_state_scopes VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",key,scope.assistantId,scope.userId,scope.relationshipId,scope.deploymentId,
        scope.kind,scope.kind==="public"?scope.sourceRef:null,scope.kind==="private"?scope.accountRef:null,scope.kind==="private"?scope.folderRef:null,scope.policyRevision,recoveryEpoch,revision+1,now);
    }else{
      // Existing external recovery owner decides what can be reconciled; this
      // derived projection is deliberately discarded, never replayed as work.
      for(const table of ["discovery_state_findings","discovery_state_cadence","discovery_state_cursors"])
        tx.run(`DELETE FROM ${table} WHERE scope_key=?`,key);
      tx.run("UPDATE discovery_state_scopes SET policy_revision=?,recovery_epoch=?,owner_revision=?,clock_ms=? WHERE scope_key=?",
        scope.policyRevision,recoveryEpoch,revision+1,Math.max(now,old.clock_ms),key);
    }
    tx.recordOwnerChange({owner:"assistant_discovery",principalId:scope.userId,assistantId:scope.assistantId,relationshipId:scope.relationshipId,
      ownerId:key,beforeRevision:revision,afterRevision:revision+1});
  }
  /** Exact individual denial, without changing the scope epoch, policy, cadence,
   * cursor or unrelated findings. No scope is admitted by replay into an image
   * without that scope; the independent journal still denies the identity. */
  static applyExactFindingErasureFence(tx:Transaction,owner:UnderstandingScope,scopeDigest:string,canonicalDigest:string,now:number):void {
    if(![scopeDigest,canonicalDigest].every(d=>/^[a-f0-9]{64}$/u.test(d))||!Object.values(owner).every(ref)||!instant(now))throw Error("discovery_erasure_fence_invalid");
    if(!tx.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='discovery_state_scopes'"))throw Error("discovery_erasure_schema_unavailable");
    const row=tx.get<ScopeRow>("SELECT assistant_id,user_id,relationship_id,deployment_id,kind,source_ref,account_ref,folder_ref,policy_revision,recovery_epoch,owner_revision,clock_ms FROM discovery_state_scopes WHERE scope_key=?",scopeDigest);
    if(!row)return;
    if(row.assistant_id!==owner.assistantId||row.user_id!==owner.userId||row.relationship_id!==owner.relationshipId||row.deployment_id!==owner.deploymentId||!integer(row.owner_revision))throw Error("discovery_erasure_scope_mismatch");
    // Validate the persisted scope binding itself, not only the digest index.
    const scope:DiscoveryScope={...owner,policyRevision:row.policy_revision,...(row.kind==="public"?{kind:"public",sourceRef:row.source_ref!}:{kind:"private",accountRef:row.account_ref!,folderRef:row.folder_ref!})};
    if(!goodScope(scope)||!["public","private"].includes(row.kind)||(row.kind==="public"?row.account_ref!==null||row.folder_ref!==null:row.source_ref!==null)||keyOf(scope)!==scopeDigest)throw Error("discovery_erasure_scope_mismatch");
    const prior=tx.get("SELECT 1 FROM discovery_state_erasures WHERE scope_key=? AND canonical_key=?",scopeDigest,canonicalDigest);
    const finding=tx.get("SELECT 1 FROM discovery_state_findings WHERE scope_key=? AND canonical_key=?",scopeDigest,canonicalDigest);
    if(prior&&!finding)return;
    if(!prior&&count(tx,"SELECT count(*) AS n FROM discovery_state_erasures WHERE scope_key=?",scopeDigest)>=discoveryStateBounds.erasuresPerScope)throw Error("discovery_erasure_bound");
    if(row.owner_revision>=Number.MAX_SAFE_INTEGER)throw Error("discovery_revision_exhausted");
    if(!prior)tx.run("INSERT INTO discovery_state_erasures VALUES (?,?)",scopeDigest,canonicalDigest);
    tx.run("DELETE FROM discovery_state_findings WHERE scope_key=? AND canonical_key=?",scopeDigest,canonicalDigest);
    tx.run("UPDATE discovery_state_scopes SET owner_revision=?,clock_ms=? WHERE scope_key=?",row.owner_revision+1,Math.max(now,row.clock_ms),scopeDigest);
    tx.recordOwnerChange({owner:"assistant_discovery",principalId:owner.userId,assistantId:owner.assistantId,relationshipId:owner.relationshipId,ownerId:scopeDigest,beforeRevision:row.owner_revision,afterRevision:row.owner_revision+1});
  }
  /** Existing journal replay may reapply a reviewed erasure digest after restoring
   * an image that predates it. No erased raw identity or evidence is needed. */
  static applyFindingErasureFence(tx:Transaction,scope:DiscoveryScope,canonicalDigest:string,recoveryEpoch:string,now:number):void {
    if(!/^[a-f0-9]{64}$/u.test(canonicalDigest))throw Error("discovery_erasure_fence_invalid");
    this.applyScopeRecoveryFence(tx,scope,recoveryEpoch,now);
    if(!tx.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='discovery_state_scopes'"))return;
    const key=keyOf(scope);
    if(tx.get("SELECT 1 FROM discovery_state_erasures WHERE scope_key=? AND canonical_key=?",key,canonicalDigest))return;
    if(count(tx,"SELECT count(*) AS n FROM discovery_state_erasures WHERE scope_key=?",key)>=discoveryStateBounds.erasuresPerScope)throw Error("discovery_erasure_bound");
    const row=tx.get<ScopeRow>("SELECT owner_revision,clock_ms FROM discovery_state_scopes WHERE scope_key=?",key)!;
    if(row.owner_revision>=Number.MAX_SAFE_INTEGER)throw Error("discovery_revision_exhausted");
    tx.run("INSERT INTO discovery_state_erasures VALUES (?,?)",key,canonicalDigest);
    tx.run("DELETE FROM discovery_state_findings WHERE scope_key=? AND canonical_key=?",key,canonicalDigest);
    tx.run("UPDATE discovery_state_scopes SET owner_revision=?,clock_ms=? WHERE scope_key=?",row.owner_revision+1,Math.max(now,row.clock_ms),key);
    tx.recordOwnerChange({owner:"assistant_discovery",principalId:scope.userId,assistantId:scope.assistantId,relationshipId:scope.relationshipId,
      ownerId:key,beforeRevision:row.owner_revision,afterRevision:row.owner_revision+1});
  }
}
