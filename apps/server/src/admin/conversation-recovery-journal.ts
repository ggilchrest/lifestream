import {createHash,randomUUID} from 'node:crypto';
import {closeSync,existsSync,fsyncSync,mkdirSync,openSync,readFileSync,renameSync,writeFileSync,lstatSync} from 'node:fs';
import {join} from 'node:path';
import type {ConversationHistoryRepository} from '@lifestream/storage-sqlite';
type Intent=Parameters<ConversationHistoryRepository['replayPrivacyIntent']>[0];
type Journal={schemaVersion:'1.0.0';identity:string;epoch:number;intents:Intent[]};
const digest=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const read=(path:string)=>{const stat=lstatSync(path);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>8388608)throw Error('Invalid conversation safety file');return JSON.parse(readFileSync(path,'utf8')) as unknown;};
/** Independent, content-free conversation payload denial evidence. This does
 * not erase memory, derived knowledge, exported copies or encrypted backups.
 * The caller supplies current safety custody; coherent rollback of all safety
 * inputs requires an external monotonic anchor and is not proven here. */
export class ConversationRecoveryJournal {
 private state:Journal;private ready=false;private readonly repository:ConversationHistoryRepository;private readonly directory:string;
 constructor(repository:ConversationHistoryRepository,directory:string,requireExisting=false){
  this.repository=repository;this.directory=directory;
  const inventory=repository.privacyInventory();this.state={schemaVersion:'1.0.0',identity:inventory.identity,epoch:0,intents:[]};
  try{
   const path=join(directory,'journal.json');
   if(!existsSync(path)){if(requireExisting||!inventory.fresh||existsSync(join(directory,'head.json')))throw Error('Existing history requires independent current safety');mkdirSync(directory,{recursive:true,mode:0o700});this.write(this.state);}
   const state=this.validate(read(path));this.checkHead(state);
   for(const fence of inventory.fences){const intent=[...state.intents].reverse().find(i=>i.entryId===fence.entryId);if(!intent||intent.conversationId!==fence.conversationId||intent.fenceRevision<fence.revision||fence.reason==='redacted'&&intent.reason!=='redacted')throw Error('Conversation safety currency is stale');}
   this.state=state;this.ready=true;
   // Replay precedes any API binding. Failure leaves currency unknown.
   for(const intent of state.intents)repository.replayPrivacyIntent(intent);
  }catch{this.ready=false;}
  repository.bindPrivacySafety({current:()=>this.current(),admit:intent=>this.admit(intent),blocked:id=>this.blocked(id),blockedTurn:(id,turn,speaker)=>[...this.state.intents].reverse().find(i=>i.conversationId===id&&i.turnId===turn&&i.speaker===speaker)??null});
 }
 private validate(value:unknown):Journal{
  if(!value||typeof value!=='object')throw Error('Invalid conversation safety journal');const state=value as Journal;
  if(Object.keys(state).sort().join()!=='epoch,identity,intents,schemaVersion'||state.schemaVersion!=='1.0.0'||state.identity!==this.repository.privacyInventory().identity||!Number.isSafeInteger(state.epoch)||state.epoch<0||!Array.isArray(state.intents)||state.intents.length!==state.epoch||state.epoch>10000||state.intents.some(i=>!this.repository.validPrivacyIntent(i)))throw Error('Wrong or incomplete conversation safety history');
  const last=new Map<string,Intent>(),operations=new Set<string>();for(const intent of state.intents){const prior=last.get(intent.entryId);if(intent.fenceRevision!==(prior?.fenceRevision??0)+1||prior&&(intent.actorId!==prior.actorId||intent.effectiveUserId!==prior.effectiveUserId||intent.assistantId!==prior.assistantId||intent.conversationId!==prior.conversationId||intent.turnId!==prior.turnId||intent.speaker!==prior.speaker||intent.modality!==prior.modality||intent.entryRevision<=prior.entryRevision||prior.reason==='redacted'&&intent.reason!=='redacted'))throw Error('Conversation safety append history differs');if(intent.operation){for(const key of ['operation:'+intent.effectiveUserId+':'+intent.operation.operationId,'key:'+intent.effectiveUserId+':'+intent.operation.idempotencyKey]){if(operations.has(key))throw Error('Conversation safety operation repeats');operations.add(key);}}last.set(intent.entryId,intent);}
  return state;
 }
 private checkHead(state:Journal){const value=read(join(this.directory,'head.json')) as {identity:string;epoch:number;sha256:string};if(!value||Object.keys(value).sort().join()!=='epoch,identity,sha256'||value.identity!==state.identity||value.epoch!==state.epoch||value.sha256!==digest(state))throw Error('Conversation safety head is incomplete or stale');}
 private write(state:Journal){const payload=JSON.stringify(state);if(Buffer.byteLength(payload)>8388608)throw Error('Conversation safety journal capacity reached');this.atomic('journal.json',payload);this.atomic('head.json',JSON.stringify({identity:state.identity,epoch:state.epoch,sha256:digest(state)}));}
 private atomic(name:string,payload:string){const temporary=join(this.directory,'pending-'+randomUUID()),fd=openSync(temporary,'wx',0o600);try{writeFileSync(fd,payload);fsyncSync(fd);}finally{closeSync(fd);}renameSync(temporary,join(this.directory,name));const directory=openSync(this.directory,'r');try{fsyncSync(directory);}finally{closeSync(directory);}}
 current(){if(!this.ready)return false;try{const state=this.validate(read(join(this.directory,'journal.json')));this.checkHead(state);return digest(state)===digest(this.state)&&this.repository.privacyProjected(state.intents);}catch{return false;}}
 snapshot(){if(!this.current())throw Error('Current conversation safety evidence is unavailable');return structuredClone(this.state);}
 private blocked(id:string){return [...this.state.intents].reverse().find(i=>i.entryId===id)??null;}
 private admit(intent:Intent){if(!this.current()||!this.repository.validPrivacyIntent(intent))throw Error('Current valid conversation safety evidence is required');const state=this.validate({...this.state,epoch:this.state.epoch+1,intents:[...this.state.intents,structuredClone(intent)]});this.write(state);this.state=state;}
 static assertAppend(repository:ConversationHistoryRepository,oldValue:unknown,currentValue:unknown){
  // Validation does not initialize a journal or alter either safety input.
  const validator=Object.create(ConversationRecoveryJournal.prototype) as ConversationRecoveryJournal;Object.assign(validator,{repository});const old=validator.validate(oldValue),current=validator.validate(currentValue);
  if(current.epoch<old.epoch||JSON.stringify(current.intents.slice(0,old.epoch))!==JSON.stringify(old.intents))throw Error('Current conversation safety history is stale or differs');
 }
}
