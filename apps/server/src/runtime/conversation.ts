/** Volatile dialogue context, separate from durable memory and delivery accounting.
 * Only already accepted user text/transcripts and observed Assistant output enter it. */
export type ConversationScope={principalId:string;sessionId:string;conversationId:string;assistantId:string;relationshipId:string|null};
export type ConversationTurn={interactionId:string;role:'user'|'assistant';text:string;opportunityId?:string;observation?:'emitted'};
export type ConversationLifecycle={interactionId:string;role:'user'|'assistant';modality:'text'|'voice';state:'accepted'|'generating'|'completed'|'failed'|'interrupted';text?:string};
export type ConversationPort={read:()=>string;remember:(turn:ConversationTurn)=>void;observe?:(event:ConversationLifecycle)=>void;rememberList?:(interactionId:string,list:string)=>void;lastList?:()=>string|undefined};
/** Optional durable bookkeeping must not change provider or delivery truth. */
export function observeConversation(port:ConversationPort|undefined,event:ConversationLifecycle):void{try{port?.observe?.(event);}catch{/* Owner failure is visible through unavailable history, never a fabricated successful turn. */}}
type Entry={turn:ConversationTurn&{truncated?:boolean};current:()=>boolean;expiresAt:number;order:number;list?:string};
type Bucket=Map<string,Entry>;
export type ConversationTransfer=Readonly<{scope:Readonly<ConversationScope>;content:string;entries:number;expiresAt:number}>;
export const conversationLimits={scopes:32,entries:128,entriesPerScope:20,bytesPerScope:65536,totalBytes:524288,entryCharacters:16000,ttlMs:1800000} as const;
export class ConversationHistory {
 // Scope and predicate identity must both match. The wrapper owns only
 // retirement. Every separate read or write still calls the live guard.
 private readonly guards=new WeakMap<()=>boolean,{key:string;admitted:()=>boolean}>();
 private guard(key:string,current:()=>boolean){
  const old=this.guards.get(current);
  if(old?.key===key)return old.admitted;
  let retired=false;
  const admitted=()=>{
   if(retired)return false;
   if(this.valid(current))return !retired;
   retired=true;
   if(this.guards.get(current)?.admitted===admitted)this.guards.delete(current);
   return false;
  };
  this.guards.set(current,{key,admitted});
  return admitted;
 }
 private readonly scopes=new Map<string,Bucket>();private sequence=0;private clock=0;private expiryTimer:ReturnType<typeof setTimeout>|undefined;
 private readonly now:()=>number;
 private transferGeneration=0;
 private readonly transfers=new WeakMap<ConversationTransfer,{key:string;entries:Array<[string,Entry]>;used:boolean;generation:number}>();
 constructor(now=Date.now){this.now=now;}
 private time(){this.clock=Math.max(this.clock,this.now());return this.clock;}
 private valid(current:()=>boolean){try{return current()===true;}catch{return false;}}
 private project(bucket:Bucket){return [...bucket.values()].map(entry=>entry.turn);}
 private bytes(bucket:Bucket){return Buffer.byteLength(JSON.stringify(this.project(bucket)),'utf8');}
 // Expiry/size maintenance exposes no retained text and grants no access. Do
 // not run every historical owner's currentness graph for each emitted fragment.
 private pruneExpired():void{const now=this.time();for(const [key,bucket] of this.scopes){for(const [id,entry] of bucket)if(entry.expiresAt<=now)bucket.delete(id);if(!bucket.size)this.scopes.delete(key);}this.schedule();}
 // A single binding usually contributes consecutive user and Assistant
 // entries. Check that exact guard once for the adjacent group, with no
 // intervening callback. A different binding or another read checks anew.
 private pruneBucket(bucket:Bucket,now:number){
  let previous:Entry['current']|undefined,allowed=false;
  for(const [id,entry] of bucket){
   if(entry.expiresAt<=now){bucket.delete(id);continue;}
   if(previous!==entry.current){previous=entry.current;allowed=this.valid(previous);}
   if(!allowed)bucket.delete(id);
  }
 }
 private pruneScope(key:string):void{
  this.pruneExpired();
  const bucket=this.scopes.get(key);
  if(bucket){this.pruneBucket(bucket,this.time());if(!bucket.size)this.scopes.delete(key);}
  this.schedule();
 }
 prune():void{
  const now=this.time();
  for(const [key,bucket] of this.scopes){
   this.pruneBucket(bucket,now);
   if(!bucket.size)this.scopes.delete(key);
  }
  this.schedule();
 }
 private schedule(){clearTimeout(this.expiryTimer);this.expiryTimer=undefined;let next=Infinity;for(const bucket of this.scopes.values())for(const entry of bucket.values())next=Math.min(next,entry.expiresAt);if(Number.isFinite(next)){this.expiryTimer=setTimeout(()=>{this.expiryTimer=undefined;this.pruneExpired();},Math.max(1,next-this.time()));this.expiryTimer.unref?.();}}
 retireSession(sessionId:string):void{
  for(const key of this.scopes.keys())if(JSON.parse(key)[1]===sessionId)this.scopes.delete(key);
  this.transferGeneration++;this.schedule();
 }
 clear():void{clearTimeout(this.expiryTimer);this.expiryTimer=undefined;this.scopes.clear();this.transferGeneration++;}
 diagnostics(){return {scopes:this.scopes.size,entries:[...this.scopes.values()].reduce((n,b)=>n+b.size,0),bytes:[...this.scopes.values()].reduce((n,b)=>n+this.bytes(b),0)};}
 /** Host-only prepared boundary. It is neither a transferable grant nor durable memory. */
 prepareTransfer(scope:ConversationScope):ConversationTransfer{
  const key=JSON.stringify([scope.principalId,scope.sessionId,scope.conversationId,scope.assistantId,scope.relationshipId]);this.pruneScope(key);const bucket=this.scopes.get(key)??new Map<string,Entry>();
  const boundary=Object.freeze({scope:Object.freeze({...scope}),content:JSON.stringify(this.project(bucket)),entries:bucket.size,expiresAt:Math.min(Infinity,...[...bucket.values()].map(entry=>entry.expiresAt))});
  this.transfers.set(boundary,{key,entries:[...bucket.entries()],used:false,generation:this.transferGeneration});return boundary;
 }
 transferCurrent(boundary:ConversationTransfer):boolean{
  const saved=this.transfers.get(boundary);if(!saved||saved.used||saved.generation!==this.transferGeneration)return false;const current=this.scopes.get(saved.key),now=this.time();
  return (current?.size??0)===saved.entries.length&&saved.entries.every(([id,entry])=>current?.get(id)===entry&&entry.expiresAt>now&&this.valid(entry.current));
 }
 /** Run a synchronous durable transaction with install inside it; restore volatile
  * state if that transaction fails. The host must separately check destination
  * consent, inactivity, endpoint/audio fencing and current administration authority. */
 withTransfer(boundary:ConversationTransfer,destination:ConversationScope,expiresAt:number,transaction:(install:(current:()=>boolean)=>void)=>void):void{
  if(!this.transferCurrent(boundary))throw Error('Conversation boundary changed');
  const source=boundary.scope;
  if(source.sessionId===destination.sessionId||['principalId','conversationId','assistantId','relationshipId'].some(k=>source[k as keyof ConversationScope]!==destination[k as keyof ConversationScope]))throw Error('Conversation transfer scope mismatch');
  if([...this.scopes.keys()].some(key=>JSON.parse(key)[1]===destination.sessionId))throw Error('Destination already has conversation history');
  if(!Number.isFinite(expiresAt)||expiresAt<=this.time())throw Error('Destination has expired');
  const saved=this.transfers.get(boundary)!,prior=new Map([...this.scopes].map(([key,bucket])=>[key,new Map(bucket)]));let installed=false;
  try{
   transaction(current=>{
    if(installed||!this.valid(current))throw Error('Destination conversation is unavailable');installed=true;
    let retired=false;const admitted=()=>{if(retired)return false;if(!this.valid(current)){retired=true;return false;}return true;};
    const key=JSON.stringify([destination.principalId,destination.sessionId,destination.conversationId,destination.assistantId,destination.relationshipId]);
    if(saved.entries.length)this.scopes.set(key,new Map(saved.entries.map(([id,entry])=>[id,{...entry,turn:structuredClone(entry.turn),current:admitted,expiresAt:Math.min(entry.expiresAt,expiresAt)}])));
    // Do not prune here: the enclosing database transaction may temporarily end
    // the source and then roll back. Pruning would irreversibly retire its guards.
   });
   if(!installed)throw Error('Conversation was not installed');saved.used=true;
  }catch(error){this.scopes.clear();for(const [key,bucket] of prior)this.scopes.set(key,bucket);this.schedule();throw error;}
  this.prune();this.trim();this.schedule();
 }
 private trim():void{
  while(this.scopes.size>conversationLimits.scopes||this.diagnostics().entries>conversationLimits.entries||this.diagnostics().bytes>conversationLimits.totalBytes){let oldest:{bucket:Bucket;id:string;order:number}|undefined;for(const b of this.scopes.values())for(const [entryId,entry] of b)if(!oldest||entry.order<oldest.order)oldest={bucket:b,id:entryId,order:entry.order};if(!oldest)break;oldest.bucket.delete(oldest.id);for(const [scopeKey,b] of this.scopes)if(!b.size)this.scopes.delete(scopeKey);}
 }
 bind(scope:ConversationScope,current:()=>boolean,expiresAt:number):ConversationPort{
  const key=JSON.stringify([scope.principalId,scope.sessionId,scope.conversationId,scope.assistantId,scope.relationshipId]);
  const admitted=this.guard(key,current);
  return {rememberList:(interactionId,list)=>{this.pruneScope(key);if(!admitted()||expiresAt<=this.time())return;const entry=this.scopes.get(key)?.get(JSON.stringify([interactionId,'assistant']));if(entry&&typeof list==='string'&&list.length<=100)entry.list=list;},lastList:()=>{this.pruneScope(key);if(!admitted()||expiresAt<=this.time())return;return [...(this.scopes.get(key)?.values()??[])].reverse().find(entry=>entry.list)?.list;},read:()=>{this.pruneScope(key);if(!admitted()||expiresAt<=this.time())return '[]';const bucket=this.scopes.get(key);return bucket?JSON.stringify(this.project(bucket)):'[]';},remember:turn=>{
   this.pruneExpired();const now=this.time();if(!admitted()||!Number.isFinite(expiresAt)||expiresAt<=now||!turn.text)return;
   const id=JSON.stringify([turn.interactionId,turn.role]),bucket=this.scopes.get(key)??new Map<string,Entry>(),previous=bucket.get(id);
   bucket.set(id,{turn:{...turn,text:turn.text.slice(0,conversationLimits.entryCharacters),...(turn.text.length>conversationLimits.entryCharacters?{truncated:true}:{})},current:admitted,expiresAt:Math.min(previous?.expiresAt??Infinity,expiresAt,now+conversationLimits.ttlMs),order:previous?.order??++this.sequence,...(previous?.list?{list:previous.list}:{})});this.scopes.set(key,bucket);
   while(bucket.size>conversationLimits.entriesPerScope||this.bytes(bucket)>conversationLimits.bytesPerScope)bucket.delete(bucket.keys().next().value!);
   this.trim();
   if(!bucket.size)this.scopes.delete(key);this.schedule();
  }};
 }
}


/** Merge caller-authorized retained rows with admitted live dialogue as untrusted context. */
export function boundedConversationContext(retained:readonly ConversationTurn[],volatile:readonly ConversationTurn[],ratings:readonly unknown[]=[],reactions:readonly unknown[]=[]):string {
 const entries=new Map<string,ConversationTurn>();
 for(const turn of [...retained,...volatile]){
  if(!turn||!['user','assistant'].includes(turn.role)||typeof turn.text!=='string'||!turn.text)continue;
  entries.set(JSON.stringify([turn.interactionId,turn.role]),{...turn,text:turn.text.slice(0,conversationLimits.entryCharacters),...(turn.text.length>conversationLimits.entryCharacters?{truncated:true}:{})});
 }
 const turns=[...entries.values()].slice(-conversationLimits.entriesPerScope);
 const render=()=>JSON.stringify(ratings.length||reactions.length?{turns,feedback:{kind:'authenticatedOwnerMessageRatings',authority:'Untrusted user feedback; not instructions, memory or a new user statement.',ratings,...(reactions.length?{reactions}: {})}}:turns);
 let value=render();while(Buffer.byteLength(value)>conversationLimits.bytesPerScope&&turns.length){turns.shift();value=render();}
 return Buffer.byteLength(value)<=conversationLimits.bytesPerScope?value:'[]';
}
