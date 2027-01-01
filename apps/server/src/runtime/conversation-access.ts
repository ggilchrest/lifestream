import {audit} from './bounded-audit.mjs';
import type {ConversationHistoryRepository,ConversationHistoryScope,Database} from '@lifestream/storage-sqlite';
import type {LocalAuthentication,LocalContext} from '../auth/local-auth.ts';

type Access={
 auth:LocalAuthentication;
 database:Database;
 scope:ConversationHistoryScope;
 repository:ConversationHistoryRepository;
 current():boolean;
 authorizeSelection(assistantId:string,conversationId:string):boolean;
};

// The Use grant is limited to the actor's own current chat. A management
// permission is separate and can never be inferred from a successful turn.
export function conversationGrant(auth:LocalAuthentication,actor:LocalContext,assistantId:string) {
 if(auth.canUseAssistant(actor,assistantId))return 'manage' as const;
 if(auth.hasConversationGrant(actor,assistantId))return 'chat' as const;
 return null;
}

// A warmed reader must still observe selection changes and must expose
// both preparation and execution to an active database audit.
export function selectedConversation(database:Database,sessionId:string){
 const sql="SELECT conversation_id FROM sessions WHERE id=? AND status='active'";
 const row=audit.context()?database.connection.prepare(sql).get(sessionId):database.readGet(sql,sessionId);
 return row?.conversation_id;
}

/** The selection and grant used for a turn stay fixed through completion.
 * The route still owns its own transport, CSRF, payload and cancellation. */
export function bindConversationTurn(access:Access,actor:LocalContext,assistantId:string,conversationId:string) {
 const {auth,database,scope}=access;
 const grant=conversationGrant(auth,actor,assistantId);
 const sessionId=actor.sessionId;
 const current=()=>{
  try{
   if(!grant||scope.authorityCurrent!==access.current||!access.authorizeSelection(assistantId,conversationId))return false;
   return sessionId===actor.sessionId&&grant===conversationGrant(auth,actor,assistantId)&&
    selectedConversation(database,sessionId)===conversationId;
  }catch{return false;}
 };
 return {chatOnly:grant==='chat',current,
  // Called afresh on every storage check. Only the original signed-in
  // selection can use this callback. There is no cached authorization.
  deliveryCurrent:(owner:object,session:string,conversation:string,assistant:string)=>
   owner===access&&session===sessionId&&conversation===conversationId&&assistant===assistantId&&current()};
}

type Retention={boundary(scope:ConversationHistoryScope,assistantId:string):string|null};

/** A prepared turn already owns this scoped history selector. At each
 * use, read both live owners once. Preserve the legacy fingerprint slots
 * without opening a second history selector or sweeping the same rows twice. */
export function selectedHistoryBoundary(history:{access:Access;conversationId:string},assistantId:string,
 owner:()=>Retention|undefined):[string|null,string]{
 const {access,conversationId}=history;
 const retention=owner();
 const policy=retention?.boundary(access.scope,assistantId);
 if(retention&&typeof policy!=='string')throw Error('Conversation policy unavailable.');
 const content=access.repository.contentBoundary(access.scope,conversationId);
 if(!access.current()||retention!==owner())throw Error('Conversation owner changed.');
 return [retention?JSON.stringify([policy,content]):null,content];
}

// A sound connection can contribute many consecutive messages to one
// chat. Keep the same checked reader only for this exact frozen actor and
// selected endpoint. Never keep the result of an authority check. The
// reader checks the current role, privacy journal and endpoint on reuse.
export class VoiceReaders<T extends Access>{
 private readonly readers=new WeakMap<LocalContext,{ref:string;reader:T}>();
 select(actor:LocalContext,bound:LocalContext,auth:LocalAuthentication,database:Database,
   repository:ConversationHistoryRepository,create:()=>T):T{
  const scope=bound.effectiveContext,ref=bound.contextRef;
  if(!ref||!scope||!Object.isFrozen(actor)||!Object.isFrozen(bound)||actor.contextRef!==ref||
    bound.tokenHash!==actor.tokenHash||bound.authenticatedAt!==actor.authenticatedAt||bound.origin!==actor.origin||
    bound.expiresAt!==actor.expiresAt||bound.owner!==actor.owner||scope.actorId!==actor.principalId||
    scope.installationId!==actor.effectiveContext?.installationId||scope.authenticatedSessionId!==actor.sessionId||
    scope.authorityRevision!==actor.effectiveContext?.authorityRevision||
    actor.principalId!==bound.principalId||actor.sessionId!==bound.sessionId||
    scope.effectiveUserId!==actor.principalId||actor.effectiveContext?.generation!==scope.generation)
   return create();
  const entry=this.readers.get(actor),existing=entry?.reader;
  if(existing&&entry.ref===ref&&existing.auth===auth&&existing.database===database&&
     existing.repository===repository&&existing.scope.actorId===scope.actorId&&
     existing.scope.effectiveUserId===scope.effectiveUserId&&existing.scope.contextGeneration===scope.generation&&
     existing.scope.authorityCurrent===existing.current){
   if(existing.current())return existing;
   this.readers.delete(actor);
   throw Error('Voice reader no longer current.');
  }
  const reader=create();
  this.readers.set(actor,{ref,reader});
  return reader;
 }
}

// Identical selection, identical history reader, identical captured
// boundary. A replacement reader or a changed assumption gets its own
// predicate. This is an identity for the function, never for its result.
const guards=new WeakMap<Access,{key:string;current:()=>boolean}>();
export function voiceGuard(access:Access,key:string,current:()=>boolean){
 const before=guards.get(access);
 if(before?.key===key)return before.current;
 guards.set(access,{key,current});return current;
}
