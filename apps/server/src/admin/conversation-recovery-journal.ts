import {createHash,randomUUID} from 'node:crypto';
import {closeSync,existsSync,fsyncSync,mkdirSync,openSync,readFileSync,renameSync,writeFileSync,lstatSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {ConversationHistoryError,ConversationHistoryRepository,type Database} from '@lifestream/storage-sqlite';
type Intent=Parameters<ConversationHistoryRepository['replayPrivacyIntent']>[0];
type Journal={schemaVersion:'1.0.0';identity:string;epoch:number;intents:Intent[]};
type ReactionSafety=Parameters<ConversationHistoryRepository['bindReactionSafety']>[0];
type ReactionIdentity=Parameters<ReactionSafety['read']>[0];
type ReactionCurrency=NonNullable<ReturnType<ReactionSafety['read']>>;
type ReactionJournal={schemaVersion:'1.0.0';identity:string;epoch:number;records:ReactionCurrency[]};
export type FirstReactionAdmissionProof={kind:'empty';identity:string|null}|{kind:'existing';identity:string;epoch:number;sha256:string};
type JointCurrency={schemaVersion:'1.0.0';identity:string;conversationEpoch:number;conversationDigest:string;reactionEpoch:number;reactionDigest:string};
const uuid=(value:unknown)=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const reactionIdentity=(entry:ReactionIdentity)=>({entryId:entry.entryId,conversationId:entry.conversationId,actorId:entry.actorId,effectiveUserId:entry.effectiveUserId,assistantId:entry.assistantId,relationshipId:entry.relationshipId});
const digest=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const present=(path:string)=>{try{lstatSync(path);return true;}catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return false;throw error;}};
const read=(path:string)=>{const stat=lstatSync(path);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>8388608)throw Error('Invalid conversation safety file');return JSON.parse(readFileSync(path,'utf8')) as unknown;};
/** Independent, content-free conversation payload denial evidence. This does
 * not erase memory, derived knowledge, exported copies or encrypted backups.
 * The caller supplies current safety custody; coherent rollback of all safety
 * inputs requires an external monotonic anchor and is not proven here. */
export class ConversationRecoveryJournal {
 private state:Journal;private ready=false;private reactionState:ReactionJournal|undefined;private joint:JointCurrency|undefined;private readonly selected:boolean;private readonly repository:ConversationHistoryRepository;private readonly directory:string;
 constructor(repository:ConversationHistoryRepository,directory:string,requireExisting=false,reactions=false,firstReactionAdmission?:FirstReactionAdmissionProof){
  this.repository=repository;this.directory=directory;this.selected=reactions;
  const inventory=repository.privacyInventory();this.state={schemaVersion:'1.0.0',identity:inventory.identity,epoch:0,intents:[]};
  try{
   if(reactions&&firstReactionAdmission){const current=ConversationRecoveryJournal.inspectFirstAdmission(directory,requireExisting,{fresh:inventory.fresh,owner:repository});if(firstReactionAdmission.kind==='empty'&&current.kind==='empty'&&firstReactionAdmission.identity===null){/* A genuinely empty pre-admission DB may just have received its newly owned cursor key. */}else if(digest(current)!==digest(firstReactionAdmission))throw Error('First selected custody changed after preflight');}
   const path=join(directory,'journal.json');
   if(!existsSync(path)){if(requireExisting||reactions&&!firstReactionAdmission||!inventory.fresh||(reactions?present(join(directory,'head.json')):existsSync(join(directory,'head.json'))))throw Error('Existing history requires independent current safety');mkdirSync(directory,{recursive:true,mode:0o700});this.write(this.state);}
   const state=this.validate(read(path));this.checkHead(state);
   for(const fence of inventory.fences){const intent=[...state.intents].reverse().find(i=>i.entryId===fence.entryId);if(!intent||intent.conversationId!==fence.conversationId||intent.fenceRevision<fence.revision||fence.reason==='redacted'&&intent.reason!=='redacted')throw Error('Conversation safety currency is stale');}
   this.state=state;
   // No selected conversation replay or disclosure without its independently current joint side.
   if(reactions){const jointPath=join(directory,'joint.json');if(!existsSync(jointPath)){
     if(!firstReactionAdmission||repository.reactionInventory().rows!==0||['reaction-journal.json','reaction-head.json'].some(name=>present(join(directory,name))))throw Error('Selected joint safety missing');
     const empty:ReactionJournal={schemaVersion:'1.0.0',identity:state.identity,epoch:0,records:[]};this.writeReactions(empty);this.advanceJoint(state,empty);
    }
    this.joint=this.readJoint(state);
   }
   this.ready=true;
   // Replay precedes any API binding. Failure leaves currency unknown.
   for(const intent of state.intents)repository.replayPrivacyIntent(intent);
  }catch{this.ready=false;}
  repository.bindPrivacySafety({current:()=>this.current(),admit:intent=>this.admit(intent),blocked:id=>this.blocked(id),blockedTurn:(id,turn,speaker)=>[...this.state.intents].reverse().find(i=>i.conversationId===id&&i.turnId===turn&&i.speaker===speaker)??null});
  if(reactions)this.initializeReactions();
 }
 /** Closed first-selection precondition, shared by read-only host preflight and
  * actual admission. No file or cursor creation here. Pending prior privacy replay
  * must finish under the old owner before a first selected cutover. */
 static inspectFirstAdmission(directory:string,requireExisting:boolean,inspection:{fresh:boolean;owner:Pick<ConversationHistoryRepository,'privacyInventory'|'validPrivacyIntent'|'privacyProjected'>|null}):FirstReactionAdmissionProof{
  let names:string[]=[];if(present(directory)){const info=lstatSync(directory);if(!info.isDirectory()||info.isSymbolicLink())throw Error('First selected conversation custody directory invalid');names=readdirSync(directory).sort();}
  if(names.some(name=>!['head.json','journal.json'].includes(name)))throw Error('Existing selected or unknown conversation custody cannot be newly admitted');
  const identity=inspection.owner?.privacyInventory().identity??null;
  if(!names.length){if(requireExisting||!inspection.fresh)throw Error('Current predecessor conversation safety required');return {kind:'empty',identity};}
  if(names.join()!=='head.json,journal.json'||!inspection.owner)throw Error('Current predecessor conversation safety incomplete');
  const validator=Object.create(ConversationRecoveryJournal.prototype) as ConversationRecoveryJournal;Object.assign(validator,{repository:inspection.owner,directory});
  const state=validator.validate(read(join(directory,'journal.json')));validator.checkHead(state);
  const latest=new Map(state.intents.map(intent=>[intent.entryId,intent]));
  if(!inspection.owner.privacyProjected(state.intents)||inspection.owner.privacyInventory().fences.some(fence=>{const intent=latest.get(fence.entryId);return !intent||intent.conversationId!==fence.conversationId||intent.fenceRevision<fence.revision||fence.reason==='redacted'&&intent.reason!=='redacted';}))throw Error('Predecessor conversation safety is not fully current');
  return {kind:'existing',identity:state.identity,epoch:state.epoch,sha256:digest(state)};
 }
 static inspectSelectedConversationSide(connection:Database['connection'],directory:string):void{
  const owner=ConversationHistoryRepository.inspectExistingPrivacy(connection).owner;if(!owner)throw Error('Selected conversation safety identity missing');
  const validator=Object.create(ConversationRecoveryJournal.prototype) as ConversationRecoveryJournal;Object.assign(validator,{repository:owner,directory});const conversation=validator.validate(read(join(directory,'journal.json')));validator.checkHead(conversation);validator.readJoint(conversation);
  const latest=new Map(conversation.intents.map(intent=>[intent.entryId,intent]));if(owner.privacyInventory().fences.some(fence=>{const intent=latest.get(fence.entryId);return !intent||intent.conversationId!==fence.conversationId||intent.fenceRevision<fence.revision||fence.reason==='redacted'&&intent.reason!=='redacted';}))throw Error('Selected conversation safety currency stale');
  // A valid pending erase may remain unprojected until the original selected owner replays it.
 }
 static inspectFirstAdmissionDatabase(connection:Database['connection']|null,directory:string,requireExisting:boolean){return this.inspectFirstAdmission(directory,requireExisting,connection?ConversationHistoryRepository.inspectExistingPrivacy(connection):{fresh:true,owner:null});}
 /** Minimal opaque component currency, independently current under the same owner-local custody.
  * The journal never stores feedback content or a low-entropy digest of emoji.
  * An old DB component is admitted only if its opaque token matches current custody. */
 private initializeReactions(){
  try{if(!this.current())throw Error('Conversation safety unavailable');const inventory=this.repository.reactionInventory(),path=join(this.directory,'reaction-journal.json');
   if(!existsSync(path)||inventory.identity!==this.joint?.identity)throw Error('Current reaction safety missing');
   const state=this.validateReactions(read(path));this.checkReactionHead(state);this.readJoint(this.state,state);this.reactionState=state;
  }catch{this.reactionState=undefined;}
  this.repository.bindReactionSafety({current:()=>this.reactionsCurrent(),read:identity=>this.readReaction(identity),admit:(identity,revision,component)=>this.admitReaction(identity,revision,component)});
 }
 // Content-free pair binding. It conveys no new authority: current external custody
 // of the joint record is required in addition to both independently valid sides.
 private readJoint(conversation:Journal,reaction?:ReactionJournal):JointCurrency{
  const value=read(join(this.directory,'joint.json')) as JointCurrency;
  if(!value||Object.keys(value).sort().join()!=='conversationDigest,conversationEpoch,identity,reactionDigest,reactionEpoch,schemaVersion'||value.schemaVersion!=='1.0.0'||value.identity!==conversation.identity||value.conversationEpoch!==conversation.epoch||value.conversationDigest!==digest(conversation)||!Number.isSafeInteger(value.reactionEpoch)||value.reactionEpoch<0||typeof value.reactionDigest!=='string'||!/^[a-f0-9]{64}$/.test(value.reactionDigest)||reaction&&(reaction.identity!==value.identity||reaction.epoch!==value.reactionEpoch||digest(reaction)!==value.reactionDigest))throw Error('Selected joint safety currency differs');
  return value;
 }
 private advanceJoint(conversation:Journal,reaction?:ReactionJournal){
  if(!reaction&&!this.joint)throw Error('Current reaction side unavailable');
  const value:JointCurrency={schemaVersion:'1.0.0',identity:conversation.identity,conversationEpoch:conversation.epoch,conversationDigest:digest(conversation),reactionEpoch:reaction?.epoch??this.joint!.reactionEpoch,reactionDigest:reaction?digest(reaction):this.joint!.reactionDigest};
  this.atomic('joint.json',JSON.stringify(value));this.joint=value;
 }
 private validateReactions(value:unknown):ReactionJournal{
  if(!value||typeof value!=='object')throw Error('Invalid reaction safety journal');const state=value as ReactionJournal;
  if(Object.keys(state).sort().join()!=='epoch,identity,records,schemaVersion'||state.schemaVersion!=='1.0.0'||state.identity!==this.state.identity||!Number.isSafeInteger(state.epoch)||state.epoch<0||!Array.isArray(state.records)||state.records.length>10000)throw Error('Wrong reaction safety custody');
  const ids=new Set<string>();let revisions=0;for(const row of state.records){if(!row||Object.keys(row).sort().join()!=='actorId,assistantId,conversationId,correctionToken,effectiveUserId,emojiToken,entryId,relationshipId,revision'||!Object.values(reactionIdentity(row)).every(uuid)||row.actorId!==row.effectiveUserId||ids.has(row.entryId)||!Number.isSafeInteger(row.revision)||row.revision<1||row.emojiToken!==null&&!uuid(row.emojiToken)||row.correctionToken!==null&&!uuid(row.correctionToken)||row.emojiToken===null&&row.correctionToken===null)throw Error('Invalid reaction safety record');ids.add(row.entryId);revisions+=row.revision;}
  if(revisions!==state.epoch)throw Error('Reaction safety epoch differs');return state;
 }
 private checkReactionHead(state:ReactionJournal){const head=read(join(this.directory,'reaction-head.json')) as {identity:string;epoch:number;sha256:string};if(!head||Object.keys(head).sort().join()!=='epoch,identity,sha256'||head.identity!==state.identity||head.epoch!==state.epoch||head.sha256!==digest(state))throw Error('Reaction safety head differs');}
 private writeReactions(state:ReactionJournal){const payload=JSON.stringify(state);if(Buffer.byteLength(payload)>8388608)throw Error('Reaction safety capacity reached');this.atomic('reaction-journal.json',payload);this.atomic('reaction-head.json',JSON.stringify({identity:state.identity,epoch:state.epoch,sha256:digest(state)}));}
 private reactionsCurrent(){if(!this.reactionState||!this.current())return false;try{const state=this.validateReactions(read(join(this.directory,'reaction-journal.json')));this.checkReactionHead(state);return digest(this.readJoint(this.state,state))===digest(this.joint)&&digest(state)===digest(this.reactionState);}catch{return false;}}
 private readReaction(identity:ReactionIdentity){if(!this.reactionsCurrent())throw new ConversationHistoryError('unavailable','Current reaction safety unavailable');const row=this.reactionState!.records.find(record=>record.entryId===identity.entryId);if(row&&JSON.stringify(reactionIdentity(row))!==JSON.stringify(reactionIdentity(identity)))throw new ConversationHistoryError('forbidden','Feedback belongs to another authority scope.');return row?structuredClone(row):null;}
 private admitReaction(identity:ReactionIdentity,previousRevision:number,component:'emoji'|'correction'){
  const prior=this.readReaction(identity);if((prior?.revision??0)!==previousRevision)throw new ConversationHistoryError('revisionConflict','Feedback currency changed');
  const state=this.reactionState!,record:ReactionCurrency={...reactionIdentity(identity),revision:previousRevision+1,emojiToken:component==='emoji'?randomUUID():prior?.emojiToken??null,correctionToken:component==='correction'?randomUUID():prior?.correctionToken??null};
  const next=this.validateReactions({...state,epoch:state.epoch+1,records:[...state.records.filter(row=>row.entryId!==record.entryId),record]});this.writeReactions(next);this.advanceJoint(this.state,next);this.reactionState=next;return structuredClone(record);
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
 current(){if(!this.ready)return false;try{const state=this.validate(read(join(this.directory,'journal.json')));this.checkHead(state);return digest(state)===digest(this.state)&&(!this.selected||!!this.joint&&digest(this.readJoint(state))===digest(this.joint))&&this.repository.privacyProjected(state.intents);}catch{return false;}}
 snapshot(){if(!this.current())throw Error('Current conversation safety evidence is unavailable');return structuredClone(this.state);}
 private blocked(id:string){return [...this.state.intents].reverse().find(i=>i.entryId===id)??null;}
 private admit(intent:Intent){if(!this.current()||!this.repository.validPrivacyIntent(intent))throw Error('Current valid conversation safety evidence is required');const state=this.validate({...this.state,epoch:this.state.epoch+1,intents:[...this.state.intents,structuredClone(intent)]});this.write(state);if(this.selected)this.advanceJoint(state);this.state=state;}
 /** Operator restore only: validate both closed journal pairs from disposable
  * copied custody, without creating or advancing either authoritative input. */
 static assertSelectedRestorePairs(repository:ConversationHistoryRepository,oldDirectory:string,currentDirectory:string):{previous:ReactionCurrency[];current:ReactionCurrency[]}{
  const load=(directory:string)=>{const validator=Object.create(ConversationRecoveryJournal.prototype) as ConversationRecoveryJournal;Object.assign(validator,{repository,directory});const conversation=validator.validate(read(join(directory,'journal.json')));validator.checkHead(conversation);Object.assign(validator,{state:conversation});const reactions=validator.validateReactions(read(join(directory,'reaction-journal.json')));validator.checkReactionHead(reactions);validator.readJoint(conversation,reactions);return {conversation,reactions};};
  const old=load(oldDirectory),current=load(currentDirectory);
  ConversationRecoveryJournal.assertAppend(repository,old.conversation,current.conversation);
  const latest=new Map(old.conversation.intents.map(intent=>[intent.entryId,intent]));
  if(!repository.privacyProjected(old.conversation.intents)||repository.privacyInventory().fences.some(fence=>{const intent=latest.get(fence.entryId);return !intent||intent.conversationId!==fence.conversationId||intent.fenceRevision<fence.revision||fence.reason==='redacted'&&intent.reason!=='redacted';}))throw Error('Snapshot conversation safety projection is stale');
  if(current.reactions.epoch<old.reactions.epoch)throw Error('Current reaction safety epoch is stale');
  const previous=new Map(old.reactions.records.map(row=>[row.entryId,row])),next=new Map(current.reactions.records.map(row=>[row.entryId,row]));
  const tokens=(records:ReactionCurrency[])=>{const seen=new Set<string>();for(const row of records){if(row.emojiToken&&row.correctionToken&&row.revision<2)throw Error('Reaction component revision differs');for(const token of [row.emojiToken,row.correctionToken])if(token){if(seen.has(token))throw Error('Reaction component token repeats');seen.add(token);}}return seen;};
  const oldTokens=tokens(old.reactions.records);tokens(current.reactions.records);
  for(const row of old.reactions.records){const now=next.get(row.entryId);if(!now||JSON.stringify(reactionIdentity(row))!==JSON.stringify(reactionIdentity(now))||now.revision<row.revision)throw Error('Current reaction safety identity or revision is stale');let changed=0;for(const key of ['emojiToken','correctionToken'] as const){if(now[key]!==row[key]){changed++;if(!now[key]||oldTokens.has(now[key]!))throw Error('Reaction component token reset or reused');}}const delta=now.revision-row.revision;if(changed>delta||delta>0&&changed===0)throw Error('Reaction component revision differs');}
  for(const row of current.reactions.records)if(!previous.has(row.entryId))for(const token of [row.emojiToken,row.correctionToken])if(token&&oldTokens.has(token))throw Error('Reaction component token reused');
  return {previous:old.reactions.records,current:current.reactions.records};
 }
 /** Selected restore must not initialize missing reaction custody. */
 selectedReactionCurrent(){return this.reactionsCurrent();}
 static checkOrdinaryRestore(repository:ConversationHistoryRepository,previous:string,current:string){
  this.inspectFirstAdmission(previous,true,{owner:repository,fresh:false});
  if(readdirSync(current).sort().join()!=='head.json,journal.json')throw Error('Unknown current conversation custody');
  const oldJournal=read(join(previous,'journal.json'));
  const liveJournal=read(join(current,'journal.json'));
  this.assertAppend(repository,oldJournal,liveJournal);
 }
 static assertAppend(repository:ConversationHistoryRepository,oldValue:unknown,currentValue:unknown){
  // Validation does not initialize a journal or alter either safety input.
  const validator=Object.create(ConversationRecoveryJournal.prototype) as ConversationRecoveryJournal;Object.assign(validator,{repository});const old=validator.validate(oldValue),current=validator.validate(currentValue);
  if(current.epoch<old.epoch||JSON.stringify(current.intents.slice(0,old.epoch))!==JSON.stringify(old.intents))throw Error('Current conversation safety history is stale or differs');
 }
}
