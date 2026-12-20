import {DatabaseSync} from 'node:sqlite';
import {lstatSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {ConversationRecoveryJournal,type FirstReactionAdmissionProof} from './conversation-recovery-journal.ts';
import {ConversationRetentionOwner,type HistoryRetentionConfiguration} from '../runtime/conversation-retention-owner.ts';

type Options={path:string;plan:readonly {id:number;name:string;digest:string}[];profile:string;authentication:string;authDirectory?:string;stateRoot?:string;retention:HistoryRetentionConfiguration;syntheticAllowed:boolean};
export type FirstReactionAdmission={kind:'fresh'|'predecessor';ledger:unknown[];proof:FirstReactionAdmissionProof;retentionDigest:string;sourceStamp?:string};
const present=(path:string)=>{try{return lstatSync(path);}catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return undefined;throw error;}};
const requireExisting=(options:Options)=>options.retention.mode==='localUserConsent'&&options.retention.journalInitialization==='requireExisting';
const fail=()=>{throw Error('selected_reaction_admission_inventory');};
// All selected97/98 admission, including fresh and already-selected state,
// remains fixture-only until separately qualified real cutover.
function assertSyntheticAdmission(options:Options){
 if(options.profile!=='test'||options.syntheticAllowed!==true)throw Error('selected_reaction_first_admission_requires_verified_cutover');
}
function inspect(connection:DatabaseSync|null,options:Options):FirstReactionAdmission|undefined{
 const schema=connection?!!connection.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='schema_migrations'").get():false;
 const ledger=schema?connection!.prepare('SELECT id,name,digest,applied_at FROM schema_migrations ORDER BY id').all().map(row=>({...row})):[];
 const has97=ledger.some(row=>row.id===97),reactionTable=!!connection?.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='conversation_message_reactions'").get();
 if(has97){const expected=options.plan.filter(row=>row.id<=97).map(({id,name,digest})=>({id,name,digest}));const actual=ledger.filter(row=>Number(row.id)<=97).map(({id,name,digest})=>({id,name,digest}));if(!reactionTable||JSON.stringify(actual)!==JSON.stringify(expected)||ledger.some(row=>!options.plan.some(m=>m.id===row.id&&m.name===row.name&&m.digest===row.digest)))fail();
  if(options.authentication!=='local-password'||!options.authDirectory||!connection)throw Error('selected_conversation_safety_unavailable');try{ConversationRecoveryJournal.inspectSelectedConversationSide(connection,join(options.authDirectory,'conversation-recovery'));}catch{throw Error('selected_conversation_safety_unavailable');}return undefined;
 } // Existing selected custody still replays through its original owner.
 if(connection?.prepare("SELECT 1 FROM sqlite_master WHERE name IN ('conversation_message_reactions','conversation_reaction_scope','conversation_reaction_redaction')").get())fail();
 const fresh=!ledger.length&&!connection?.prepare("SELECT 1 FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND name<>'schema_migrations'").get();
 const predecessor=options.plan.filter(row=>row.id<97).map(({id,name,digest})=>({id,name,digest}));
 if(!fresh&&(JSON.stringify(ledger.map(({id,name,digest})=>({id,name,digest})))!==JSON.stringify(predecessor)||ledger.some(row=>typeof row.applied_at!=='string'||!Number.isFinite(Date.parse(row.applied_at)))))fail();
 if(options.authentication!=='local-password'||!options.authDirectory||options.retention.mode==='syntheticOnly'&&!options.syntheticAllowed)throw Error('selected_reaction_first_admission_requires_local_custody');
 const db=fresh?null:connection,proof=ConversationRecoveryJournal.inspectFirstAdmissionDatabase(db,join(options.authDirectory,'conversation-recovery'),requireExisting(options));
 if(db&&Number(db.prepare('SELECT COUNT(*) AS n FROM local_accounts').get()!.n)>0){const key=present(join(options.authDirectory,'authentication-key'));if(!key?.isFile()||key.isSymbolicLink()||key.size!==32)throw Error('Predecessor authentication custody missing or invalid');}
 const retentionDigest=ConversationRetentionOwner.inspectFirstReactionAdmission({databasePath:options.path,connection:db,authDirectory:options.authDirectory,stateRoot:options.stateRoot,configuration:options.retention,identity:proof.identity});
 return {kind:fresh?'fresh':'predecessor',ledger,proof,retentionDigest};
}
/** No mutable SQLite owner or directories are opened for a deterministic first
 * selected97 refusal. immutable=1 is used only to inspect a closed predecessor;
 * a detected existing selected97 is handled by its normal recovery owner. */
export function preflightFirstReactionAdmission(options:Options):FirstReactionAdmission|undefined{
 assertSyntheticAdmission(options);
 if(options.path===':memory:')return inspect(null,options);
 const file=present(options.path);if(!file)return inspect(null,options);
 if(!file.isFile()||file.isSymbolicLink())fail();
 const stamp=(info:NonNullable<ReturnType<typeof lstatSync>>)=>JSON.stringify([info.dev,info.ino,info.size,info.mtimeMs,info.ctimeMs]);const sourceStamp=stamp(file);
 const db=new DatabaseSync(pathToFileURL(resolve(options.path)).href+'?immutable=1',{readOnly:true});
 try{const result=inspect(db,options);if(result){if(['-wal','-shm','-journal'].some(suffix=>present(options.path+suffix)))throw Error('First selected predecessor must be closed');const after=present(options.path);if(!after||stamp(after)!==sourceStamp)throw Error('Predecessor changed during read-only admission');return {...result,sourceStamp};}return undefined;}finally{db.close();}
}
export function assertFirstReactionAdmissionCurrent(connection:DatabaseSync,options:Options,expected:FirstReactionAdmission){
 assertSyntheticAdmission(options);
 const actual=inspect(connection,options);const {sourceStamp:_,...proof}=expected;if(JSON.stringify(actual)!==JSON.stringify(proof))throw Error('First selected reaction admission changed after preflight');
}
