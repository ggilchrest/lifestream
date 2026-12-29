import {createHash,randomUUID} from 'node:crypto';
import {closeSync,existsSync,fsyncSync,mkdirSync,openSync,readFileSync,renameSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import type {Database} from '@lifestream/storage-sqlite';
import {validateEffectiveSubjectRecord,type EffectiveSubjectContext} from '@lifestream/contracts/effective-subject';
import {AuthenticationError,invalidateCanonicalAuthenticationCustody,type LocalContext} from './local-auth.ts';
type RoleIntent={operationId:string;idempotencyKey:string;actorId:string;targetId:string;enabled:boolean;expectedRevision:number;resultRevision:number;context:EffectiveSubjectContext;occurredAt:string};
type State={schemaVersion:'1.0.0';installationId:string;enrolledOwner:string;revision:number;administrators:string[];operations:RoleIntent[]};
const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function roleState(value:unknown):State {
 const s=value as State;
 if(!s||Object.keys(s).sort().join()!=='administrators,enrolledOwner,installationId,operations,revision,schemaVersion'||s.schemaVersion!=='1.0.0'||!uuid.test(s.enrolledOwner)||!uuid.test(s.installationId)||!Number.isSafeInteger(s.revision)||s.revision<1||!Array.isArray(s.administrators)||!s.administrators.length||new Set(s.administrators).size!==s.administrators.length||s.administrators.some(id=>typeof id!=='string'||!uuid.test(id))||!Array.isArray(s.operations)||s.operations.length>10000||s.revision!==s.operations.length+1)throw new AuthenticationError(503,'administrator_safety_invalid');
 const roles=new Set([s.enrolledOwner]),ids=new Set<string>(),keys=new Set<string>();
 for(const [index,i] of s.operations.entries()){
  if(!i||Object.keys(i).sort().join()!=='actorId,context,enabled,expectedRevision,idempotencyKey,occurredAt,operationId,resultRevision,targetId'||i.resultRevision!==index+2||i.expectedRevision!==index+1||!validateEffectiveSubjectRecord('EffectiveSubjectContext',i.context).valid||i.context.actorId!==i.actorId||i.context.installationId!==s.installationId||i.context.authorityRevision!==i.expectedRevision||typeof i.enabled!=='boolean'||![i.actorId,i.targetId,i.operationId,i.idempotencyKey].every(id=>typeof id==='string'&&uuid.test(id))||typeof i.occurredAt!=='string'||!/^\d{4}-\d{2}-\d{2}T.*Z$/.test(i.occurredAt)||!Number.isFinite(Date.parse(i.occurredAt))||!roles.has(i.actorId)||ids.has(i.operationId)||keys.has(i.idempotencyKey))throw new AuthenticationError(503,'administrator_safety_invalid');
  ids.add(i.operationId);keys.add(i.idempotencyKey);if(i.enabled)roles.add(i.targetId);else roles.delete(i.targetId);if(!roles.size)throw new AuthenticationError(503,'administrator_safety_invalid');
 }
 if(JSON.stringify([...roles].sort())!==JSON.stringify([...s.administrators].sort()))throw new AuthenticationError(503,'administrator_safety_invalid');return s;
}
const auditEventId=(operationId:string,outcome:string)=>{const h=createHash('sha256').update(operationId+':'+outcome).digest('hex');return `${h.slice(0,8)}-${h.slice(8,12)}-5${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`;};
/** Versioned owner-local role migration. Enrolled-owner evidence comes from the
 * authenticated credential owner; neither account ordering nor an owner flag
 * presented by a request can authorize this migration. Independent custody is
 * replayed before role access after a database restore. */
export class SystemAdministrators {
 #journal:Readonly<{text:string;digest:string;proofs:string}>|null=null;private readonly path:string;private readonly database:Database;private readonly directory:string;private readonly enrolledOwner:()=>string|null;private readonly enabled:(id:string)=>boolean;
 constructor(database:Database,directory:string,enrolledOwner:()=>string|null,enabled:(id:string)=>boolean){this.database=database;this.directory=directory;this.enrolledOwner=enrolledOwner;this.enabled=enabled;
  mkdirSync(directory,{recursive:true,mode:0o700});this.path=join(directory,'system-administrators.json');
  database.exec("CREATE TABLE IF NOT EXISTS administration_audit(event_id TEXT PRIMARY KEY,actor_id TEXT NOT NULL,effective_user_id TEXT NOT NULL,session_id TEXT NOT NULL,authority_revision INTEGER NOT NULL,generation INTEGER NOT NULL,operation TEXT NOT NULL,target_ref TEXT,correlation_id TEXT NOT NULL,outcome TEXT NOT NULL,occurred_at TEXT NOT NULL); CREATE TABLE IF NOT EXISTS system_administrator_migration(version INTEGER PRIMARY KEY,installation_id TEXT NOT NULL,enrolled_owner TEXT NOT NULL,revision INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS system_administrators(principal_id TEXT PRIMARY KEY,role_revision INTEGER NOT NULL)");this.reconcile();
 }
 private atomic(state:State){invalidateCanonicalAuthenticationCustody(this.database);const temporary=this.path+'.'+randomUUID(),fd=openSync(temporary,'wx',0o600);try{writeFileSync(fd,JSON.stringify(state));fsyncSync(fd);}finally{closeSync(fd);}renameSync(temporary,this.path);const dir=openSync(this.directory,'r');try{fsyncSync(dir);}finally{closeSync(dir);}}
 private validate(value:unknown):State{const s=roleState(value);if(s.enrolledOwner!==this.enrolledOwner())throw new AuthenticationError(503,'administrator_safety_invalid');return s;}
 static assertAppend(previous:unknown,current:unknown){const old=roleState(previous),now=roleState(current);if(old.installationId!==now.installationId||old.enrolledOwner!==now.enrolledOwner||now.revision<old.revision||JSON.stringify(now.operations.slice(0,old.operations.length))!==JSON.stringify(old.operations))throw new AuthenticationError(503,'administrator_safety_history_changed');}
 private project(state:State){
  // Identical reconciliation/replay does not change an authority fact. Missing
  // or inconsistent projection is fenced before repair; failed SQL is fenced
  // before the original error escapes, without changing durable behavior.
  let unchanged=false;try{const migration=this.database.connection.prepare('SELECT installation_id,enrolled_owner,revision FROM system_administrator_migration WHERE version=1').get() as {installation_id:string;enrolled_owner:string;revision:number}|undefined;
   const ids=(this.database.connection.prepare('SELECT principal_id FROM system_administrators ORDER BY principal_id').all() as {principal_id:string}[]).map(r=>r.principal_id);
   unchanged=!!migration&&migration.installation_id===state.installationId&&migration.enrolled_owner===state.enrolledOwner&&migration.revision===state.revision&&JSON.stringify(ids)===JSON.stringify([...state.administrators].sort())&&state.operations.every(operation=>['admitted','succeeded'].every(outcome=>!!this.database.connection.prepare('SELECT 1 FROM administration_audit WHERE event_id=? AND actor_id=? AND effective_user_id=? AND session_id=? AND authority_revision=? AND generation=? AND operation=? AND target_ref=? AND correlation_id=? AND outcome=? AND occurred_at=?').get(auditEventId(operation.operationId,outcome),operation.actorId,operation.context.effectiveUserId,operation.context.authenticatedSessionId,operation.context.authorityRevision,operation.context.generation,'systemAdministrator.change',operation.targetId,operation.operationId,outcome,operation.occurredAt)));
  }catch{/* Original projection reports failures; missing facts fence first. */}
  if(!unchanged)invalidateCanonicalAuthenticationCustody(this.database);try{this.database.transaction(tx=>{for(const operation of state.operations){if(!this.database.connection.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='administration_audit'").get())throw new AuthenticationError(503,'administrator_audit_owner_missing');for(const outcome of ['admitted','succeeded'])tx.run('INSERT OR IGNORE INTO administration_audit VALUES(?,?,?,?,?,?,?,?,?,?,?)',auditEventId(operation.operationId,outcome),operation.actorId,operation.context.effectiveUserId,operation.context.authenticatedSessionId,operation.context.authorityRevision,operation.context.generation,'systemAdministrator.change',operation.targetId,operation.operationId,outcome,operation.occurredAt);}tx.run('DELETE FROM system_administrators');for(const id of state.administrators)tx.run('INSERT INTO system_administrators VALUES(?,?)',id,state.revision);tx.run('INSERT INTO system_administrator_migration VALUES(1,?,?,?) ON CONFLICT(version) DO UPDATE SET installation_id=excluded.installation_id,enrolled_owner=excluded.enrolled_owner,revision=excluded.revision',state.installationId,state.enrolledOwner,state.revision);});}catch(error){invalidateCanonicalAuthenticationCustody(this.database);throw error;}}
 reconcile(){const owner=this.enrolledOwner();if(!owner){if(existsSync(this.path)||this.database.connection.prepare('SELECT 1 FROM system_administrator_migration').get())throw new AuthenticationError(503,'administrator_migration_requires_enrollment');return;}
  if(!existsSync(this.path)){if(this.database.connection.prepare('SELECT 1 FROM system_administrator_migration').get())throw new AuthenticationError(503,'administrator_safety_missing');const s:State={schemaVersion:'1.0.0',installationId:randomUUID(),enrolledOwner:owner,revision:1,administrators:[owner],operations:[]};this.atomic(s);}
  const s=this.validate(JSON.parse(readFileSync(this.path,'utf8')));const projected=this.database.connection.prepare('SELECT revision FROM system_administrator_migration WHERE version=1').get() as {revision:number}|undefined;if(projected&&projected.revision>s.revision)throw new AuthenticationError(503,'administrator_safety_stale');this.project(s);this.#remember(s);
 }
 // Store only validated journal material. Never cache a grant decision,
 // enabled account, enrollment result or database response across calls.
 #remember(state:State){
  const text=JSON.stringify(state);
  const snapshot=roleState(JSON.parse(text));
  const proofs=snapshot.operations.map(i=>[auditEventId(i.operationId,'succeeded'),i.actorId,i.context.effectiveUserId,i.operationId]);
  this.#journal=Object.freeze({text,digest:hash(snapshot),proofs:JSON.stringify(proofs)});
 }
 current():State{
  if(!this.#journal)this.reconcile();
  const expected=this.#journal;
  if(!expected)throw new AuthenticationError(503,'administrator_enrollment_required');
  // Match the entire freshly read file before reusing validated syntax.
  // Revalidate any other encoding through the original parser.
  const text=readFileSync(this.path,'utf8');
  const value:State=JSON.parse(text);
  if(text===expected.text){
   if(value.enrolledOwner!==this.enrolledOwner())throw new AuthenticationError(503,'administrator_safety_invalid');
  }else{
   this.validate(value);
   if(hash(value)!==expected.digest)throw new AuthenticationError(409,'administrator_authority_changed');
  }
  if(this.#journal!==expected)throw new AuthenticationError(409,'administrator_authority_changed');
  const row=this.database.readGet<{revision:number;installation_id:string}>('SELECT revision,installation_id FROM system_administrator_migration WHERE version=1');
  if(!row||row.revision!==value.revision||row.installation_id!==value.installationId)
   throw new AuthenticationError(503,'administrator_projection_incomplete');
  const ids=this.database.readAll<{principal_id:string}>('SELECT principal_id FROM system_administrators ORDER BY principal_id').map(r=>r.principal_id);
  if(JSON.stringify(ids)!==JSON.stringify([...value.administrators].sort()))throw new AuthenticationError(503,'administrator_projection_incomplete');
  // Every recorded role change must still have its own matching success
  // in the live projection. Bind all expected tuples in one fresh read.
  if(value.operations.length&&this.database.readGet(`SELECT 1 FROM json_each(?) AS proof
   WHERE NOT EXISTS (SELECT 1 FROM administration_audit AS event
    WHERE event.event_id=json_extract(proof.value,'$[0]')
     AND event.actor_id=json_extract(proof.value,'$[1]')
     AND event.effective_user_id=json_extract(proof.value,'$[2]')
     AND event.correlation_id=json_extract(proof.value,'$[3]')
     AND event.outcome='succeeded')
   LIMIT 1`,expected.proofs))throw new AuthenticationError(503,'administrator_audit_projection_incomplete');
  // The caller receives its own fresh parse, never an alias of stored state.
  return value;
 }
 has(id:string){const s=this.current();return this.enabled(id)&&s.administrators.includes(id);}
 require(context:LocalContext){if(!this.has(context.principalId))throw new AuthenticationError(403,'system_administrator_required');}
 change(context:LocalContext,target:string,enabled:boolean,expectedRevision:number,identity?:{operationId:string;idempotencyKey:string;context:EffectiveSubjectContext}){
  // Reconcile a journal-admitted operation before retry/admission. A failed
  // projection is durable pending work, never a successful HTTP response.
  this.reconcile();this.require(context);const s=this.current();if(identity){const old=s.operations.find(i=>i.operationId===identity.operationId||i.idempotencyKey===identity.idempotencyKey);if(old){if(old.operationId!==identity.operationId||old.idempotencyKey!==identity.idempotencyKey||old.actorId!==context.principalId||old.targetId!==target||old.enabled!==enabled||old.expectedRevision!==expectedRevision)throw new AuthenticationError(409,'administrator_idempotency_conflict');return {...s,replayed:true,operationId:old.operationId,resultRevision:old.resultRevision};}}
  if(!this.enabled(target)||typeof enabled!=='boolean'||!Number.isSafeInteger(expectedRevision)||expectedRevision!==s.revision)throw new AuthenticationError(409,'administrator_revision_conflict');const ids=new Set(s.administrators);if(enabled)ids.add(target);else ids.delete(target);if(![...ids].some(id=>this.enabled(id)))throw new AuthenticationError(409,'last_administrator_protected');if(ids.size===s.administrators.length&&ids.has(target)===s.administrators.includes(target))return s;
  if(s.operations.length>=10000)throw new AuthenticationError(429,'administrator_journal_capacity');const binding=identity?.context??context.effectiveContext??{schemaVersion:'1.0.0' as const,actorId:context.principalId,effectiveUserId:context.principalId,authenticatedSessionId:context.sessionId,installationId:s.installationId,authorityRevision:s.revision,generation:0,issuedAt:new Date().toISOString()};const operation:RoleIntent={operationId:identity?.operationId??randomUUID(),idempotencyKey:identity?.idempotencyKey??randomUUID(),actorId:context.principalId,targetId:target,enabled,expectedRevision,resultRevision:s.revision+1,context:binding,occurredAt:new Date().toISOString()};const next=this.validate({...s,revision:s.revision+1,administrators:[...ids].sort(),operations:[...s.operations,operation]});this.atomic(next);this.#remember(next);this.project(next);return {...structuredClone(next),operationId:operation.operationId,resultRevision:operation.resultRevision};
 }

 protectDisable(id:string){const s=this.current();if(s.administrators.includes(id)&&!s.administrators.some(other=>other!==id&&this.enabled(other)))throw new AuthenticationError(409,'last_administrator_protected');}
}
