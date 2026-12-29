import {currentCurrency,exactExtendedLedger,extendedMigrations,extendedPlans,preparePairedCopy,readCurrency,
 recordPairedBoundary,recoveryFiles,replayPersonalSafety,requireOriginalOwner,verifyPairedBoundary,type ExtendedPlan} from './paired-recovery.ts';
import {reconcileDeliveries,recoveryDigest} from './delivery-recovery.ts';
import { restoreQuarantineMarkerPath } from './restore-quarantine.ts';
import {quarantineRestoredChannels} from '../channels/telegram-recovery.ts';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {backup,DatabaseSync} from 'node:sqlite';
import {existsSync} from 'node:fs';
import {mkdir,realpath,lstat,readdir,readFile,writeFile,copyFile,rm,rename} from 'node:fs/promises';
import {join,dirname,resolve,sep} from 'node:path';
import {Database,MemoryRepository,VisualMemoryRepository,quarantineGameExperience,UrgentAttentionRepository,UrgentAwayRepository,ConversationHistoryRepository,loadCalendarBasicMigrations,loadResearchMigrations,loadMessageReactionMigrations,assertCalendarMigrationInventory} from '@lifestream/storage-sqlite';
import {loadCoreMigrations,loadEmailSignalMigrations,loadVisualAppearanceMigrations} from '@lifestream/storage-sqlite';
import {isMessageReaction} from '@lifestream/contracts/conversation-history';
import {ConversationRecoveryJournal} from './conversation-recovery-journal.ts';
import {LocalAuthentication} from '../auth/local-auth.ts';
import {RelationshipRecovery} from './relationship-recovery.ts';
import {quarantineRestoredExperience} from './experience-recovery.ts';
import {PresentationPackages,mouthSettingsEndpoint} from './presentation-packages.ts';
const hash=(bytes:Buffer|string)=>createHash('sha256').update(bytes).digest('hex');
type Artifact={path:string;bytes:number;sha256:string};
const combinedPlan='message-reactions-combined/1' as const;
type RegisteredRestorePlan=typeof combinedPlan|ExtendedPlan;
type Manifest={schemaVersion:'1.0.0'|'1.1.0'|'1.2.0';restorePlan?:RegisteredRestorePlan;migrationLedgerSha256?:string;kind:'lifestream.candidate-snapshot';snapshotId:string;createdAt:string;files:Artifact[];safetyEpoch:number;packageCount:number};
const selectedMigrations=()=>loadMessageReactionMigrations(loadResearchMigrations(loadCalendarBasicMigrations(true,true,true)),true);
const validPlan=(plan:unknown)=>{if(plan!==undefined&&plan!==combinedPlan&&!extendedPlans.includes(plan as ExtendedPlan))throw Error('Unregistered candidate restore plan');return plan===combinedPlan;};
const reactionSafetyPaths=['conversation-recovery/journal.json','conversation-recovery/head.json','conversation-recovery/reaction-journal.json','conversation-recovery/reaction-head.json','conversation-recovery/joint.json'];
function requireReactionPairs(inventory:Artifact[]){const actual=inventory.filter(row=>row.path.startsWith('conversation-recovery/')).map(row=>row.path).sort();if(JSON.stringify(actual)!==JSON.stringify([...reactionSafetyPaths].sort()))throw Error('Selected conversation safety journal pairs are missing or unknown');}
function exactSelectedLedger(db:DatabaseSync){const expected=selectedMigrations().map(({id,name,digest})=>({id,name,digest}));const actual=db.prepare('SELECT id,name,digest,applied_at FROM schema_migrations ORDER BY id').all().map(row=>({...row}));if(actual.length!==87||JSON.stringify(actual.map(({id,name,digest})=>({id,name,digest})))!==JSON.stringify(expected)||actual.some(row=>typeof row.applied_at!=='string'||!Number.isFinite(Date.parse(row.applied_at))))throw Error('Exact registered combined97 snapshot inventory required; predecessor96 restore is not selected');return hash(JSON.stringify(actual));}
type ReactionRecords=ReturnType<typeof ConversationRecoveryJournal.assertSelectedRestorePairs>['current'];
/** Only a disposable, quarantined target is ever projected here. Retain the
 * unchanged component, and clear stale payload bytes without inventing currency. */
function reactionProjection(db:Database,records:ReactionRecords,scrub:boolean,verifyScrubbed=false){
 const current=new Map(records.map(row=>[row.entryId,row]));
 const rows=db.connection.prepare('SELECT r.*,t.actor_id AS entry_actor,t.effective_user_id AS entry_user,t.conversation_id AS entry_conversation,t.speaker,t.state AS entry_state,t.content_state,c.assistant_id AS entry_assistant,c.effective_user_id AS catalog_user FROM conversation_message_reactions r LEFT JOIN conversation_timeline t ON t.entry_id=r.entry_id LEFT JOIN conversation_catalog c ON c.conversation_id=t.conversation_id LIMIT 10001').all();
 if(rows.length>10000)throw Error('Snapshot reaction projection exceeds supported bounds');
 const token=(value:unknown)=>value===null||typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
 db.transaction(tx=>{for(const row of rows){const record=current.get(String(row.entry_id));if(!record||record.actorId!==row.actor_id||record.effectiveUserId!==row.effective_user_id||record.assistantId!==row.assistant_id||record.relationshipId!==row.relationship_id||record.conversationId!==row.conversation_id||row.entry_actor!==row.actor_id||row.entry_user!==row.effective_user_id||row.catalog_user!==row.effective_user_id||row.entry_assistant!==row.assistant_id||row.entry_conversation!==row.conversation_id||row.speaker!=='assistant'||!['completed','failed','interrupted'].includes(String(row.entry_state))||row.content_state!=='retained'||!token(row.emoji_token)||!token(row.correction_token)||!Number.isSafeInteger(row.revision)||Number(row.revision)<1||Number(row.revision)>record.revision)throw Error('Snapshot reaction projection belongs to another scope or is ahead of safety');
  const emojiCurrent=row.emoji_token!==null&&row.emoji_token===record.emojiToken,correctionCurrent=row.correction_token!==null&&row.correction_token===record.correctionToken;
  if(emojiCurrent&&row.emoji!==null&&!isMessageReaction(row.emoji)||correctionCurrent&&row.correction!==null&&(typeof row.correction!=='string'||!row.correction.trim()||row.correction.length>1000))throw Error('Invalid current reaction projection');
  if(verifyScrubbed&&(!emojiCurrent&&row.emoji!==null||!correctionCurrent&&row.correction!==null))throw Error('Restored stale reaction projection remains');
  if(scrub&&(!emojiCurrent||!correctionCurrent))tx.run('UPDATE conversation_message_reactions SET emoji=?,correction=? WHERE entry_id=?',emojiCurrent?row.emoji:null,correctionCurrent?row.correction:null,row.entry_id);
 }});
}
const selectedDbLimit=192*1024*1024;
function enableSelectedSecureDelete(db:Database){const pageSize=Number(db.connection.prepare('PRAGMA page_size').get()?.page_size),pages=Number(db.connection.prepare('PRAGMA page_count').get()?.page_count);if(!Number.isSafeInteger(pageSize)||pageSize<512||!Number.isSafeInteger(pages)||pages<0||pageSize*pages>selectedDbLimit)throw Error('Selected restore database exceeds compaction bounds');const maximum=Math.floor(selectedDbLimit/pageSize);if(Number(db.connection.prepare(`PRAGMA max_page_count=${maximum}`).get()?.max_page_count)>maximum)throw Error('Selected restore capacity could not be bounded');if(db.connection.prepare('PRAGMA secure_delete=ON').get()?.secure_delete!==1)throw Error('Selected restore secure deletion unavailable');}
function checkpointSelected(db:Database){const result=db.connection.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get();if(!result||result.busy!==0||result.log!==0||result.checkpointed!==0)throw Error('Selected restore checkpoint incomplete');}
/** Compaction of only the disposable restored DB. No physical-medium erase claim. */
function compactSelected(db:Database,records:ReactionRecords,ledger:string,safetyOwner:ConversationRecoveryJournal){
 const before=hash(JSON.stringify(db.connection.prepare('SELECT * FROM conversation_message_reactions ORDER BY entry_id').all()));
 checkpointSelected(db);db.connection.exec('VACUUM');checkpointSelected(db);
 if(db.connection.prepare('PRAGMA journal_mode=DELETE').get()?.journal_mode!=='delete'||db.connection.prepare('PRAGMA integrity_check').get()?.integrity_check!=='ok'||exactSelectedLedger(db.connection)!==ledger||!safetyOwner.current()||!safetyOwner.selectedReactionCurrent()||hash(JSON.stringify(db.connection.prepare('SELECT * FROM conversation_message_reactions ORDER BY entry_id').all()))!==before)throw Error('Selected compacted restore could not be verified');
 reactionProjection(db,records,false,true);
}
async function verifyClosedSelected(target:string,ledger:string){const path=join(target,'data.sqlite'),info=await lstat(path);if(!info.isFile()||info.isSymbolicLink()||info.size>selectedDbLimit||['-wal','-shm','-journal'].some(suffix=>existsSync(path+suffix)))throw Error('Selected restored SQLite artifacts are not closed and bounded');const db=new DatabaseSync(path,{readOnly:true});try{if(db.prepare('PRAGMA integrity_check').get()?.integrity_check!=='ok'||exactSelectedLedger(db)!==ledger||db.prepare('PRAGMA journal_mode').get()?.journal_mode!=='delete')throw Error('Closed selected restore integrity differs');}finally{db.close();}if(['-wal','-shm','-journal'].some(suffix=>existsSync(path+suffix)))throw Error('Selected restored SQLite artifacts reopened unexpectedly');}

function selectedRepository(db:Database){if(!db.connection.prepare('SELECT 1 FROM conversation_cursor_key WHERE singleton=1').get())throw Error('Selected conversation custody identity missing');return new ConversationHistoryRepository(db);}

export async function outsideGit(path:string):Promise<string>{const canonical=await realpath(path);for(let p=canonical;;p=dirname(p)){if(existsSync(join(p,'.git')))throw Error('Private recovery paths must be outside Git');if(dirname(p)===p)break;}return canonical;}
async function fresh(path:string){await mkdir(dirname(resolve(path)),{recursive:true,mode:0o700});await outsideGit(dirname(resolve(path)));await mkdir(path,{mode:0o700});return outsideGit(path);}
async function files(directory:string,prefix=''):Promise<Artifact[]>{if(prefix.split('/').length>32)throw Error('Recovery path nesting exceeds supported bounds');const result:Artifact[]=[];for(const name of (await readdir(join(directory,prefix))).sort()){const path=prefix?prefix+'/'+name:name;if(path.split('/').some(p=>p==='..'||p==='.'||p==='.git'))throw Error('Unsafe recovery path');const full=join(directory,path),info=await lstat(full);if(info.isSymbolicLink())throw Error('Recovery paths cannot contain symbolic links');if(info.isDirectory())result.push(...await files(directory,path));else{if(!info.isFile()||info.size>192*1024*1024)throw Error('Recovery file exceeds supported bounds');const bytes=await readFile(full);result.push({path,bytes:bytes.length,sha256:hash(bytes)});}if(result.length>20000)throw Error('Recovery inventory exceeds supported bounds');}return result;}
async function copyInventory(source:string,target:string,inventory:Artifact[]){for(const file of inventory){if(!file.path||file.path.startsWith('/')||file.path.split('/').some(p=>!p||p==='..'||p==='.')||!Number.isSafeInteger(file.bytes)||file.bytes<0||file.bytes>192*1024*1024||!/^[a-f0-9]{64}$/.test(file.sha256))throw Error('Invalid recovery manifest');const input=join(source,file.path),output=join(target,file.path),info=await lstat(input);if(info.isSymbolicLink()||!info.isFile())throw Error('Recovery file changed');const canonical=await realpath(input);if(!canonical.startsWith(source+sep))throw Error('Recovery file escaped custody');await mkdir(dirname(output),{recursive:true,mode:0o700});await copyFile(input,output);const bytes=await readFile(output);if(bytes.length!==file.bytes||hash(bytes)!==file.sha256)throw Error('Recovery bytes differ from manifest');}}
async function safety(directory:string){const entries=await files(directory);if(entries.reduce((sum,f)=>sum+f.bytes,0)>32*1024*1024)throw Error('Safety state exceeds supported bounds');return entries;}
function catalog(directory:string){const packages=new PresentationPackages({directory,ownerPrincipalId:'snapshot'});if(packages.failures.length)throw Error('A presentation package failed validation');return packages.list('snapshot');}
function unavailableSelections(db:DatabaseSync,directory:string){const packages=catalog(directory);return db.prepare("SELECT package_id AS id,package_digest AS digest FROM presentation_selections WHERE scope_id='default' AND endpoint_id<>?").all(mouthSettingsEndpoint).filter(row=>!(row.id==='neutral'&&row.digest==='neutral-v1')&&!packages.some(p=>p.id===row.id&&p.digest===row.digest)).length;}

function separate(target:string,sources:string[]){if(sources.some(source=>target===source||target.startsWith(source+sep)))throw Error('Recovery destination must be separate from source');}

/** The detached Email store never travels with a candidate. Scrub its exact
 * additive migration from the disposable copy, including opaque grants. */
function omitEmailSignalFromSnapshot(path: string) {
  const database = new DatabaseSync(path);
  try {
    const email = database.prepare('SELECT name,digest FROM schema_migrations WHERE id=99').get();
    if (!email) return;
    const expected = loadEmailSignalMigrations(loadCoreMigrations()).at(-1)!;
    if (email.name !== expected.name || email.digest !== expected.digest) throw Error('Unrecognized email snapshot inventory');
    database.exec('PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON; BEGIN IMMEDIATE');
    try {
      database.exec('DROP TABLE email_signal_item; DROP TABLE email_signal_account; DELETE FROM schema_migrations WHERE id=99; COMMIT');
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
    database.exec('VACUUM');
  } finally {
    database.close();
  }
}

/** A recovery target starts without camera association or visual consent.
 * Remove the optional appearance classifications only from the new isolated
 * copy. Reopening that copy cannot reuse the original subject decisions. */
function omitVisualAppearanceFromSnapshot(path:string){
 const db=new DatabaseSync(path);
 try{
  const row=db.prepare('SELECT name,digest FROM schema_migrations WHERE id=101').get();
  const objects=db.prepare("SELECT name FROM sqlite_master WHERE name GLOB 'visual_appearance_*' ORDER BY name").all();
  if(!row&&!objects.length)return;
  const expected=loadVisualAppearanceMigrations(loadCoreMigrations()).at(-1)!;
  const triggers=['assessment_created','assessment_immutable','assessment_removed','episode_changed','episode_created','episode_removed'];
  const known=[...triggers,'assessments','revisions'].map(name=>'visual_appearance_'+name).sort();
  if(!row||row.name!==expected.name||row.digest!==expected.digest||JSON.stringify(objects.map(o=>o.name))!==JSON.stringify(known))
    throw Error('Unrecognized visual appearance snapshot inventory');
  db.exec('PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON; BEGIN IMMEDIATE');
  try{
   for(const name of triggers)db.exec('DROP TRIGGER visual_appearance_'+name);
   db.exec('DROP TABLE visual_appearance_assessments; DROP TABLE visual_appearance_revisions; DELETE FROM schema_migrations WHERE id=101; COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error;}
  db.exec('VACUUM');
 }finally{db.close();}
}

/** A current primary can reject a stale safety export before a restore is
 * opened. No record identifiers or login data cross this read-only check. */
export async function currentRecoveryDigest(candidate:string){
 const root=await outsideGit(candidate);
 await requireOriginalOwner(root);
 const directory=join(root,'safety'),before=await safety(directory);
 const operations=currentCurrency(root,recoveryDigest(before));
 if(operations.safetySha256!==recoveryDigest(await safety(directory)))
  throw Error('Safety changed during current-custody check');
 return {kind:operations.kind,sha256:operations.sha256};
}

/** Export under independent custody. Refuse a changed input rather than
 * silently pairing one safety inventory with another operation snapshot. */
export async function exportRecoverySafety(input:{candidate:string;destination:string}){
 const candidate=await outsideGit(input.candidate);
 await requireOriginalOwner(candidate);
 separate(resolve(input.destination),[candidate]);
 const target=await fresh(input.destination),directory=join(candidate,'safety');
 try{
  separate(target,[candidate]);
  const inventory=await safety(directory);
  const current=currentCurrency(candidate,recoveryDigest(inventory));
  await copyInventory(directory,join(target,'safety'),inventory);
  await writeFile(join(target,'current-operations.json'),JSON.stringify(current)+'\n',{flag:'wx',mode:0o600});
  await requireOriginalOwner(candidate);
  if(recoveryDigest(await safety(directory))!==current.safetySha256||
    currentCurrency(candidate,current.safetySha256).sha256!==current.sha256)
   throw Error('Current safety changed during export');
  return {kind:current.kind,sha256:current.sha256,reminders:current.items.length,independent:true};
 }catch(error){await rm(target,{recursive:true,force:true});throw error;}
}

/** Application-owned, consistent SQLite export. The encrypted repository is composition-owned. */
export async function snapshotCandidate(input:{candidate:string;packages:string;destination:string;restorePlan?:RegisteredRestorePlan;paired?:boolean}):Promise<Manifest>{
 const selected=validPlan(input.restorePlan),extended=selected?undefined:input.restorePlan as ExtendedPlan|undefined;
 const paired=input.paired===true;
 if(extended&&!paired)throw Error('Delivery and object recovery require paired safety');
 const candidate=await outsideGit(input.candidate),packages=await outsideGit(input.packages);
 if(paired)await requireOriginalOwner(candidate);
 separate(resolve(input.destination),[candidate,packages]);const target=await fresh(input.destination);
 try{separate(target,[candidate,packages]);}catch(error){await rm(target,{recursive:true,force:true});throw error;}
 try{
  const before=await safety(join(candidate,'safety')),database=new DatabaseSync(join(candidate,'data.sqlite'),{readOnly:true});try{await backup(database,join(target,'data.sqlite'));}finally{database.close();}
  omitEmailSignalFromSnapshot(join(target,'data.sqlite'));
  omitVisualAppearanceFromSnapshot(join(target,'data.sqlite'));
  if(paired)preparePairedCopy(join(target,'data.sqlite'));
  if(selected)requireReactionPairs(before);
  await copyInventory(join(candidate,'safety'),join(target,'safety'),before);if(JSON.stringify(before)!==JSON.stringify(await safety(join(candidate,'safety'))))throw Error('Safety state changed during snapshot; retry from a new snapshot directory');
  const entries=catalog(packages),count=entries.length,declared=new Set(['index.json',...entries.flatMap(p=>[p.id+'/manifest.json',...p.manifest.resources.map(r=>p.id+'/'+r.path)])]);
  const packageFiles:Artifact[]=[];for(const path of [...declared].sort()){const full=join(packages,path),info=await lstat(full);if(info.isSymbolicLink()||!info.isFile()||info.size>192*1024*1024)throw Error('Invalid package resource');const bytes=await readFile(full);packageFiles.push({path,bytes:bytes.length,sha256:hash(bytes)});}
  await copyInventory(packages,join(target,'packages'),packageFiles);if(catalog(join(target,'packages')).length!==count)throw Error('Presentation inventory changed');
  await copyFile(join(candidate,'candidate.json'),join(target,'candidate.json'));
  const db=new DatabaseSync(join(target,'data.sqlite'),{readOnly:true});let epoch:number,ledger:string|undefined;try{if(db.prepare('PRAGMA integrity_check').get()?.integrity_check!=='ok')throw Error('Snapshot SQLite integrity failed');epoch=Number(db.prepare('SELECT epoch FROM relationship_recovery_currency WHERE singleton=1').get()?.epoch??0);if(selected)ledger=exactSelectedLedger(db);else if(paired)ledger=exactExtendedLedger(db,extended);else if(db.prepare('SELECT 1 FROM schema_migrations WHERE id=97').get())throw Error('Explicit registered snapshot plan required');}finally{db.close();}
  if(selected){const copy=new Database({path:join(target,'data.sqlite'),migrations:selectedMigrations(),strictMigrationInventory:true});try{const owner=selectedRepository(copy),directory=join(target,'safety','conversation-recovery'),pairs=ConversationRecoveryJournal.assertSelectedRestorePairs(owner,directory,directory);reactionProjection(copy,pairs.previous,false);if(exactSelectedLedger(copy.connection)!==ledger)throw Error('Snapshot migration ledger changed');}finally{copy.close();}}
  await rm(join(target,'data.sqlite-shm'),{force:true});await rm(join(target,'data.sqlite-wal'),{force:true});
  const journal=JSON.parse(await readFile(join(target,'safety/relationship-recovery/journal.json'),'utf8'));if(journal.epoch<epoch)throw Error('Snapshot safety currency is stale');
  const snapshotId=randomUUID();
  if(paired){
   await requireOriginalOwner(candidate);
   if(recoveryDigest(before)!==recoveryDigest(await safety(join(candidate,'safety'))))throw Error('Safety changed before paired snapshot completion');
   await recordPairedBoundary(target,snapshotId,recoveryDigest(before),input.restorePlan);
   await rm(join(target,'data.sqlite-shm'),{force:true});await rm(join(target,'data.sqlite-wal'),{force:true});
  }
  const manifest:Manifest={schemaVersion:paired?'1.2.0':selected?'1.1.0':'1.0.0',
   ...(input.restorePlan?{restorePlan:input.restorePlan}:{}),...(paired||selected?{migrationLedgerSha256:ledger!}:{}),
   kind:'lifestream.candidate-snapshot',snapshotId,createdAt:new Date().toISOString(),files:await files(target),safetyEpoch:journal.epoch,packageCount:count};await writeFile(join(target,'snapshot-manifest.json'),JSON.stringify(manifest,null,2)+'\n',{mode:0o600,flag:'wx'});return manifest;
 }catch(error){await rm(target,{recursive:true,force:true});throw error;}
}
/** Restores only into a new isolated path. Current safety state is mandatory. */
export async function restoreCandidate(input:{snapshot:string;currentSafety:string;destination:string;restorePlan?:RegisteredRestorePlan;paired?:boolean;currentOperations?:string}){
 const selected=validPlan(input.restorePlan),extended=selected?undefined:input.restorePlan as ExtendedPlan|undefined;
 const paired=input.paired===true;
 if(paired!==!!input.currentOperations||extended&&!paired)throw Error('Explicit matching paired recovery and current operations required');
 const snapshot=await outsideGit(input.snapshot),currentSafety=await outsideGit(input.currentSafety),manifest=JSON.parse(await readFile(join(snapshot,'snapshot-manifest.json'),'utf8')) as Manifest;
 if(paired){
  const expected=['createdAt','files','kind','migrationLedgerSha256','packageCount','safetyEpoch','schemaVersion','snapshotId',...(input.restorePlan?['restorePlan']:[])];
  if(manifest.schemaVersion!=='1.2.0'||manifest.restorePlan!==input.restorePlan||
     !/^[a-f0-9]{64}$/.test(manifest.migrationLedgerSha256??'')||Object.keys(manifest).sort().join()!==expected.sort().join()||
     currentSafety===snapshot||currentSafety.startsWith(snapshot+sep))throw Error('Invalid paired snapshot or independent safety');
 }
 if(!paired&&(selected?(manifest.schemaVersion!=='1.1.0'||manifest.restorePlan!==combinedPlan||typeof manifest.migrationLedgerSha256!=='string'||!(/^[a-f0-9]{64}$/).test(manifest.migrationLedgerSha256)||Object.keys(manifest).sort().join()!=='createdAt,files,kind,migrationLedgerSha256,packageCount,restorePlan,safetyEpoch,schemaVersion,snapshotId'):(manifest.schemaVersion!=='1.0.0'||manifest.restorePlan!==undefined||manifest.migrationLedgerSha256!==undefined))||manifest.kind!=='lifestream.candidate-snapshot'||!Array.isArray(manifest.files)||manifest.files.length>20000||!Number.isSafeInteger(manifest.safetyEpoch)||manifest.safetyEpoch<0||!Number.isInteger(manifest.packageCount)||manifest.packageCount<0||manifest.packageCount>16||!/^[a-f0-9-]{36}$/.test(manifest.snapshotId)||manifest.files.some(f=>!['data.sqlite','candidate.json',...(paired?['paired-state.json']:[])].includes(f.path)&&!f.path.startsWith('packages/')&&!f.path.startsWith('safety/'))||new Set(manifest.files.map(f=>f.path)).size!==manifest.files.length)throw Error('Invalid candidate snapshot');
 if(paired||selected){const actual=(await files(snapshot)).filter(row=>row.path!=='snapshot-manifest.json');if(JSON.stringify(actual)!==JSON.stringify(manifest.files))throw Error('Selected snapshot inventory differs from manifest');}
 const current=await safety(currentSafety),retained=manifest.files.filter(f=>f.path.startsWith('safety/')).map(f=>({...f,path:f.path.slice(7)})),byPath=new Map(current.map(f=>[f.path,f]));
 if(selected){requireReactionPairs(current);requireReactionPairs(retained);}
 const operations=paired?await readCurrency(input.currentOperations!):undefined;
 if(paired){
  const currentFile=await outsideGit(input.currentOperations!);
  if(currentFile.startsWith(snapshot+sep)||dirname(currentFile)!==dirname(currentSafety)||
   operations!.safetySha256!==recoveryDigest(current))throw Error('Current operations and safety differ');
 }
 for(const old of retained){const now=byPath.get(old.path);if(!now)throw Error('Current safety state is incomplete');if(old.path==='relationship-recovery/journal.json'||paired&&recoveryFiles.has(old.path)||selected&&reactionSafetyPaths.includes(old.path))continue;if(old.path.startsWith('epoch-')){const oldEpoch=Number(await readFile(join(snapshot,'safety',old.path),'utf8')),currentEpoch=Number(await readFile(join(currentSafety,old.path),'utf8'));if(!Number.isSafeInteger(oldEpoch)||!Number.isSafeInteger(currentEpoch)||currentEpoch<oldEpoch)throw Error('Authentication safety epoch is stale');continue;}if(now.sha256!==old.sha256)throw Error('Safety history changed identity');}
 const journal=JSON.parse(await readFile(join(currentSafety,'relationship-recovery/journal.json'),'utf8')),oldJournal=JSON.parse(await readFile(join(snapshot,'safety/relationship-recovery/journal.json'),'utf8'));
 if(!Array.isArray(journal.intents)||!Array.isArray(oldJournal.intents)||oldJournal.epoch!==manifest.safetyEpoch||journal.epoch<manifest.safetyEpoch||JSON.stringify(journal.intents.slice(0,oldJournal.epoch))!==JSON.stringify(oldJournal.intents))throw Error('Current forgetting journal is older or belongs to another history');
 separate(resolve(input.destination),[snapshot,currentSafety]);const target=await fresh(input.destination);
 try{separate(target,[snapshot,currentSafety]);}catch(error){await rm(target,{recursive:true,force:true});throw error;}
 try{
  await copyInventory(snapshot,target,manifest.files);
  const nextSafety=join(target,'current-safety-validation');await copyInventory(currentSafety,nextSafety,current);if(JSON.stringify(current)!==JSON.stringify(await safety(currentSafety)))throw Error('Safety changed during restore; retry');
  let reactionRecords:ReactionRecords|undefined;
  if(selected){const copy=new Database({path:join(target,'data.sqlite'),migrations:selectedMigrations(),strictMigrationInventory:true});try{if(exactSelectedLedger(copy.connection)!==manifest.migrationLedgerSha256)throw Error('Selected snapshot ledger differs from manifest');const owner=selectedRepository(copy),pairs=ConversationRecoveryJournal.assertSelectedRestorePairs(owner,join(target,'safety','conversation-recovery'),join(nextSafety,'conversation-recovery'));reactionProjection(copy,pairs.previous,false);reactionRecords=pairs.current;}finally{copy.close();}}
  await rm(join(target,'safety'),{recursive:true,force:true});await rename(nextSafety,join(target,'safety'));
  let reconciled:ReturnType<typeof reconcileDeliveries>|undefined;
  let channels:ReturnType<typeof quarantineRestoredChannels>|undefined;
  let unavailableDefaultPresentations=0,experientialLearning={scopes:0,retainedScopes:0,cancelledJobs:0},urgentAttention={scopes:0,cancelledDeliveries:0},urgentAway={cancelledReservations:0,uncertainAttempts:0};let selectedSafetyOwner:ConversationRecoveryJournal|undefined;const db=new Database({path:join(target,'data.sqlite'),...(selected?{migrations:selectedMigrations(),strictMigrationInventory:true}:extended?{migrations:extendedMigrations(extended),strictMigrationInventory:true}:{})});try{
   if(paired){
    enableSelectedSecureDelete(db);
    if((selected?exactSelectedLedger(db.connection):exactExtendedLedger(db.connection,extended))!==manifest.migrationLedgerSha256)
     throw Error('Unexpected paired migration ledger');
    verifyPairedBoundary(db.connection,JSON.parse(await readFile(join(target,'paired-state.json'),'utf8')),
      manifest.snapshotId,recoveryDigest(retained),input.restorePlan);
   }
   if(selected){enableSelectedSecureDelete(db);assertCalendarMigrationInventory(db,true,true,true,true,true);}db.migrate();
   if(selected){if(exactSelectedLedger(db.connection)!==manifest.migrationLedgerSha256)throw Error('Selected restore ledger changed');const owner=selectedRepository(db),safetyOwner=new ConversationRecoveryJournal(owner,join(target,'safety','conversation-recovery'),true,true);selectedSafetyOwner=safetyOwner;if(!safetyOwner.current()||!safetyOwner.selectedReactionCurrent()||!reactionRecords)throw Error('Current conversation safety replay incomplete');reactionProjection(db,reactionRecords,true);if(!safetyOwner.selectedReactionCurrent())throw Error('Current reaction safety replay incomplete');}
   if(paired)replayPersonalSafety(db,join(snapshot,'safety'),join(target,'safety'),selected);
   new LocalAuthentication(db,{stateDirectory:join(target,'safety')});const memories=new MemoryRepository(db),recovery=new RelationshipRecovery(db,memories,join(target,'safety/relationship-recovery'));if(recovery.journal.currency!=='current')throw Error('Restored privacy state cannot prove current currency');recovery.recover();
   const epoch=Number(db.connection.prepare('SELECT epoch FROM relationship_recovery_currency WHERE singleton=1').get()?.epoch);if(epoch!==recovery.journal.revision)throw Error('Restored privacy replay is incomplete');
   new VisualMemoryRepository(db).quarantine();
   quarantineGameExperience(db);
   channels=quarantineRestoredChannels(db);
   experientialLearning=quarantineRestoredExperience(db,memories,recovery);
   urgentAttention=new UrgentAttentionRepository(db).quarantine(new Date().toISOString());
   const retiredAway=new UrgentAwayRepository(db).quarantine(new Date().toISOString());
   urgentAway={cancelledReservations:retiredAway.filter(record=>record.state==='cancelled').length,uncertainAttempts:retiredAway.filter(record=>record.state==='unknown').length};
   db.transaction(tx=>{tx.run('UPDATE local_sessions SET revoked=1');tx.run("UPDATE sessions SET status='closed',endpoint_id=NULL,revision=revision+1");tx.run('DELETE FROM session_endpoint_settings');tx.run('DELETE FROM prepared_context');tx.run("UPDATE automatic_memory_work SET state='cancelled',input_text='',prepared_json=NULL,reason='restore_quarantine' WHERE state IN ('queued','running','prepared','failed')");tx.run('UPDATE automatic_memory_policies SET enabled=0,revision=revision+1');tx.run("DELETE FROM presentation_selections WHERE scope_id<>'default'");});
   if(operations)reconciled=reconcileDeliveries(db,operations,recoveryDigest(current));
   unavailableDefaultPresentations=unavailableSelections(db.connection,join(target,'packages'));
   if(db.connection.prepare('PRAGMA integrity_check').get()?.integrity_check!=='ok')throw Error('Restored database integrity failed');
   if(selected)compactSelected(db,reactionRecords!,manifest.migrationLedgerSha256!,selectedSafetyOwner!);
   else if(paired){
    checkpointSelected(db);db.connection.exec('VACUUM');checkpointSelected(db);
    if(db.connection.prepare('PRAGMA integrity_check').get()?.integrity_check!=='ok')throw Error('Paired restore check failed');
   }
  }finally{db.close();}
  if(selected){await verifyClosedSelected(target,manifest.migrationLedgerSha256!);if(JSON.stringify(current)!==JSON.stringify(await safety(currentSafety)))throw Error('Current safety changed before selected restore verification');}
  if(catalog(join(target,'packages')).length!==manifest.packageCount)throw Error('Restored presentation package count differs');
  if(operations){
   if(recoveryDigest(await safety(currentSafety))!==operations.safetySha256||
     recoveryDigest(await readCurrency(input.currentOperations!))!==recoveryDigest(operations))
      throw Error('Current recovery state changed');
   await rm(join(target,'paired-state.json'));
  }
  const receipt={schemaVersion:'1.0.0',...(input.restorePlan?{restorePlan:input.restorePlan}:{}),
   ...(selected||paired?{migrationLedgerSha256:manifest.migrationLedgerSha256!}:{}),
   ...(reconciled?{operations:reconciled}:{}),status:'verified',snapshotId:manifest.snapshotId,restoredAt:new Date().toISOString(),safetyEpoch:journal.epoch,packageCount:manifest.packageCount,unavailableDefaultPresentations,authority:'quarantined',sessions:'revoked',audience:'unknown',automaticMemory:'requiresFreshScopeApproval',experientialLearning:{...experientialLearning,status:'disabledAndFrozen',approval:'freshMemoryAndLearningApprovalRequired'},urgentAttention:{...urgentAttention,status:'disabledAndCancelled',approval:'freshSourceClassDestinationApprovalRequired'},urgentAway:{...urgentAway,automaticResend:false,approval:'freshDestinationAuthorityRequired'},channels:{...channels,status:'disabledAndUnpaired',automaticResend:false,approval:'freshOwnerIntentSubscriberPairingAndConsentRequired'},humanAcceptance:false};
  await writeFile(restoreQuarantineMarkerPath(join(target,'data.sqlite')),JSON.stringify(receipt,null,2)+'\n',{mode:0o600,flag:'wx'});await writeFile(join(target,'installer-token.txt'),randomBytes(32).toString('hex')+'\n',{mode:0o600,flag:'wx'});return receipt;
 }catch(error){await rm(target,{recursive:true,force:true});throw error;}
}
