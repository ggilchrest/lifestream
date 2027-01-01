import {createHash} from 'node:crypto';
import {existsSync} from 'node:fs';
import {lstat,readFile,readdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {ConversationHistoryRepository,loadMigrations,loadConversationDeliveryMigrations,loadObjectAssistanceMigrations,loadExperienceHistoryMigrations,
 type Database} from '@lifestream/storage-sqlite';
import {ConversationRecoveryJournal} from './conversation-recovery-journal.ts';
import {ConversationRetentionOwner} from '../runtime/conversation-retention-owner.ts';
import {actionHistory,deliveryCurrency,recoveryDigest,type DeliveryCurrency} from './delivery-recovery.ts';

export const extendedPlans=['conversation-delivery/1','object-assistance/1','conversation-delivery-objects/1',
 'conversation-delivery-objects/2'] as const;
export type ExtendedPlan=typeof extendedPlans[number];
export function extendedMigrations(plan:ExtendedPlan):ReturnType<typeof loadMigrations>{
 if(!extendedPlans.includes(plan))throw Error('Unregistered candidate restore plan');
 const base=loadMigrations(),selected=plan==='object-assistance/1'?base:loadConversationDeliveryMigrations(base);
 if(plan==='conversation-delivery/1')return selected;
 const objects=loadObjectAssistanceMigrations(selected);
 // The indexed plan is explicit on both sides. Do not strip migration
 // metadata or upgrade an older snapshot when the wrong reader is used.
 return plan==='conversation-delivery-objects/2'?loadExperienceHistoryMigrations(objects):objects;
}
export function recoveryLedger(db:DatabaseSync){
 const rows=db.prepare('SELECT id,name,digest,applied_at FROM schema_migrations ORDER BY id').all();
 const latest=rows.at(-1)?.id;
 if(!Number.isSafeInteger(latest)||rows.length>256)throw Error('Invalid recovery ledger');
 return {latest,sha256:recoveryDigest(rows),count:rows.length};
}
export function exactExtendedLedger(db:DatabaseSync,plan:ExtendedPlan|undefined){
 const migrations=plan?extendedMigrations(plan):loadMigrations();
 const expected=migrations.map(({id,name,digest})=>({id,name,digest}));
 const actual=db.prepare('SELECT id,name,digest FROM schema_migrations ORDER BY id').all();
 if(JSON.stringify(actual)!==JSON.stringify(expected))throw Error('Explicit matching recovery inventory required');
 if(plan==='conversation-delivery-objects/2'){
  // A copied ledger does not establish that either derived index is
  // still present. Compare SQLite's definitions with the registered DDL
  // in an empty database, without modifying the source or restored copy.
  const schema=new DatabaseSync(':memory:');
  try{
   schema.exec(migrations.find(row=>row.id===47)!.sql);
   schema.exec(migrations.find(row=>row.id===103)!.sql);
   const definitions=(source:DatabaseSync)=>source.prepare(
    "SELECT name,sql FROM sqlite_schema WHERE type='index' AND tbl_name='experience_lineage' "+
    "AND name IN ('experience_retained_summary','experience_recent_history') ORDER BY name"
   ).all();
   const required=definitions(schema);
   if(required.length!==2||JSON.stringify(definitions(db))!==JSON.stringify(required))
    throw Error('Experience history index mismatch');
  }finally{schema.close();}
 }
 return recoveryLedger(db).sha256;
}
export async function requireOriginalOwner(candidate:string){
 const names=await readdir(candidate);
 if(names.includes('migrated-primary.json'))throw Error('Candidate ownership migrated. Use the current primary.');
 if(names.includes('restore-quarantine.json'))throw Error('A quarantined copy cannot supply primary safety');
 for(const name of ['candidate.json','data.sqlite']){
  const info=await lstat(join(candidate,name));
  if(!info.isFile()||info.isSymbolicLink()||info.nlink!==1)throw Error('Invalid candidate recovery file');
 }
 const directory=await lstat(join(candidate,'safety'));
 if(!directory.isDirectory()||directory.isSymbolicLink())throw Error('Invalid independent safety directory');
}

export const recoveryFiles=new Set([
 'conversation-recovery/journal.json','conversation-recovery/head.json',
 'conversation-retention-policy/owner.json','conversation-retention-policy/head.json','conversation-retention-policy/future-default.json'
]);
export async function readCurrency(path:string){
 const info=await lstat(path);
 if(!info.isFile()||info.isSymbolicLink()||info.nlink!==1||info.size>32*1024*1024||
  (typeof process.getuid==='function'&&(info.uid!==process.getuid()||(info.mode&0o077)!==0)))
  throw Error('Private current operation snapshot required');
 return JSON.parse(await readFile(path,'utf8')) as DeliveryCurrency;
}
export function currentCurrency(candidate:string,safetySha256:string){
 const db=new DatabaseSync(join(candidate,'data.sqlite'),{readOnly:true});
 try{
  db.exec('BEGIN');
  if(db.prepare('PRAGMA integrity_check').get()?.integrity_check!=='ok')throw Error('Current operations invalid');
  const state=deliveryCurrency(db,safetySha256);
  db.exec('COMMIT');return state;
 }finally{db.close();}
}

export function replayPersonalSafety(db:Database,oldSafety:string,nextSafety:string,combined:boolean){
 const before=join(oldSafety,'conversation-recovery'),current=join(nextSafety,'conversation-recovery');
 const policy='conversation-retention-policy';
 const retained=existsSync(join(oldSafety,policy));
 if(retained!==existsSync(join(nextSafety,policy))||existsSync(before)!==existsSync(current)||
   retained&&!existsSync(before))throw Error('Current conversation custody incomplete');
 if(!retained&&!existsSync(before)){
  if(db.connection.prepare('SELECT 1 FROM conversation_timeline LIMIT 1').get())throw Error('Missing conversation safety history');
  return;
 }
 const key=db.connection.prepare('SELECT secret FROM conversation_cursor_key WHERE singleton=1').get()?.secret;
 if(typeof key!=='string')throw Error('Missing conversation identity');
 if(retained)ConversationRetentionOwner.checkRecoveryPolicy(createHash('sha256').update(key).digest('hex'),
    join(oldSafety,policy),join(nextSafety,policy));
 if(combined)return;
 const repository=new ConversationHistoryRepository(db);
 ConversationRecoveryJournal.checkOrdinaryRestore(repository,before,current);
 const owner=new ConversationRecoveryJournal(repository,current,true);
 if(!owner.current())throw Error('Current conversation safety replay incomplete');
}

function activeReferences(db:DatabaseSync){
 const pending=db.prepare(`SELECT invocation_id AS invocationId, request_digest AS requestDigest,idempotency_key
  FROM pwce_invocation_custody ORDER BY invocation_id LIMIT 4097`).all()
  .map(({idempotency_key,...item})=>({...item,operationDigest:recoveryDigest(idempotency_key)}));
 const objects=db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='object_action_receipts'").get()?
  db.prepare(`SELECT action_ref AS actionRef,request_digest AS requestDigest,state FROM object_action_receipts
   WHERE state IN ('submitted','running','outcomeUnknown') ORDER BY action_ref LIMIT 4097`).all():[];
 if(objects.length+pending.length>4096)throw Error('Too many references for a bounded generation');
 return {invocations:pending,objects};
}

export function dispatchDigest(db:DatabaseSync,format:1|2=2){
 const refs=activeReferences(db);
 const versions=['pwce_invocation_observations','canonical_dispatch_claims','canonical_dispatch_results','canonical_dispatch_observations']
   .map(table=>db.prepare('SELECT count(*) n, max(rowid) last FROM '+table).get());
 // Only existing encrypted snapshots may carry the earlier count-only
 // digest. Recovery still requires the independent current action check.
 return recoveryDigest(format===1?[refs,versions]:[refs,versions,actionHistory(db)]);
}

/** Only the encrypted payload carries opaque identities. Counters and
 * revision digests are sufficient for the public-facing job receipt. */
export function preparePairedCopy(file:string){
 const db=new DatabaseSync(file);
 try{
  db.exec('PRAGMA secure_delete=ON; BEGIN IMMEDIATE');
  db.exec('UPDATE reminder_devices SET token=NULL,revision=revision+1 WHERE token IS NOT NULL');
  db.exec('UPDATE reminder_targets SET lease=NULL,lease_until=0');
  db.exec('UPDATE desktop_viewers SET revoked=1');
  db.exec('COMMIT; VACUUM');
  const check=db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get();
  if(check?.busy!==0)throw Error('Incomplete paired snapshot checkpoint');
 }finally{db.close();}
}
export async function recordPairedBoundary(target:string,snapshotId:string,safetySha256:string,restorePlan?:string){
 const file=join(target,'data.sqlite');
 const db=new DatabaseSync(file,{readOnly:true});
 try{
  const ledger=recoveryLedger(db);
  const references=activeReferences(db);
  const value={kind:'lifestream.paired-boundary.v1',snapshotId,safetySha256,ledger,dispatchVersion:2 as const,dispatchSha256:dispatchDigest(db),restorePlan:restorePlan??'personal-lists/1',
    reminderCount:db.prepare('SELECT count(*) n FROM personal_list_items WHERE delivery IS NOT NULL').get()?.n,references,
    sessions:'requireRevocation',currentSafety:'independentRequired',
    excluded:['pushTokens','recordingMedia','emailSignal','visualAppearance','modelWeights','undeclaredResources','liveBindings']};
  await writeFile(join(target,'paired-state.json'),JSON.stringify(value)+'\n',{mode:0o600,flag:'wx'});
  return value;
 }finally{db.close();}
}
export function verifyPairedBoundary(db:DatabaseSync,boundary:Awaited<ReturnType<typeof recordPairedBoundary>>,
  snapshotId:string,safetySha256:string,restorePlan?:string){
 if(boundary.kind!=='lifestream.paired-boundary.v1'||boundary.snapshotId!==snapshotId||boundary.safetySha256!==safetySha256||
   boundary.restorePlan!==(restorePlan??'personal-lists/1')||recoveryDigest(boundary.ledger)!==recoveryDigest(recoveryLedger(db))||
   boundary.dispatchVersion!==undefined&&boundary.dispatchVersion!==2||
   boundary.dispatchSha256!==dispatchDigest(db,boundary.dispatchVersion===undefined?1:2)||recoveryDigest(boundary.references)!==recoveryDigest(activeReferences(db))||
   db.prepare('SELECT 1 FROM reminder_devices WHERE token IS NOT NULL LIMIT 1').get())throw Error('Invalid paired owner boundary');
}
