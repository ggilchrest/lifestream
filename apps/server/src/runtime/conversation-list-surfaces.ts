import type {Database,ConversationHistoryRepository,ConversationHistoryScope} from '@lifestream/storage-sqlite';
import {personalListReply} from './list-surface.ts';
import {createHash} from 'node:crypto';
export type ListPresentation={intro:string;fallbackText:string};
const digest=(text:string)=>createHash('sha256').update(text,'utf8').digest('hex');

function eligible(repository:ConversationHistoryRepository,scope:ConversationHistoryScope,conversationId:string,turnId:string){
 const entry=repository.entryForTurn(scope,conversationId,turnId,'assistant');
 return entry&&entry.content.state==='retained'&&entry.state==='completed'&&entry.modality==='text'&&entry.actorId===scope.actorId&&entry.effectiveUserId===scope.effectiveUserId&&scope.actorId===scope.effectiveUserId?entry:null;
}
export function rememberListSurface(db:Database,repository:ConversationHistoryRepository,scope:ConversationHistoryScope,conversationId:string,turnId:string,list:string,presentation?:ListPresentation){
 const entry=eligible(repository,scope,conversationId,turnId);
 if(!entry)return;
 db.transaction(tx=>{const saved=tx.get<{name:string}>('SELECT name FROM personal_lists WHERE owner=? AND name=?',scope.effectiveUserId,list);if(saved){const text=entry.content.state==='retained'?entry.content.text:'';const p=presentation&&presentation.fallbackText&&text.endsWith(presentation.fallbackText)?presentation:undefined;tx.run('INSERT OR IGNORE INTO conversation_list_surfaces (entry_id,owner,list,introduction,fallback_length,retained_digest) VALUES (?,?,?,?,?,?)',entry.entryId,scope.effectiveUserId,saved.name,p?.intro??null,p?.fallbackText.length??null,p?digest(text):null);}});
}
export function restoredListSurfaces(db:Database,repository:ConversationHistoryRepository,scope:ConversationHistoryScope,conversationId:string,turnIds:string[],zone:string,now:number){
 const surfaces=[];
 for(const turnId of turnIds){
  const entry=eligible(repository,scope,conversationId,turnId);if(!entry)continue;
  const link=db.connection.prepare('SELECT list,introduction,fallback_length,retained_digest FROM conversation_list_surfaces WHERE entry_id=? AND owner=?').get(entry.entryId,scope.effectiveUserId) as {list:string;introduction:string|null;fallback_length:number|null;retained_digest:string|null}|undefined;
  if(!link)continue;
  // This is a read operation over the actual saved list, with no command receipt or model call.
  const reply=personalListReply(db,scope.effectiveUserId,{kind:'show',list:link.list},'restore:'+turnId,zone,now);
  if(entry.content.state!=='retained')continue;
  const text=entry.content.text;
  let listPresentation:ListPresentation|undefined;
  if(typeof link.introduction==='string'&&typeof link.fallback_length==='number'&&link.fallback_length>0&&link.fallback_length<=text.length&&link.retained_digest===digest(text)){
   listPresentation={intro:link.introduction,fallbackText:text.slice(-link.fallback_length)};
  }else if(link.retained_digest===null&&text===reply.text){
   // Legacy link plus exact serializer equality proves the entire retained body is the fallback.
   listPresentation={intro:"Here's your list.",fallbackText:text};
  }else if(link.retained_digest===null&&text.endsWith('\n\n'+reply.text)){
   // Legacy natural-tool path inserts exactly this separator after genuine prose.
   listPresentation={intro:'',fallbackText:'\n\n'+reply.text};
  }
  surfaces.push({turnId,messages:reply.messages,...(listPresentation?{listPresentation}:{})});
 }
 return {surfaces};
}

export function lastRetainedList(db:Database,repository:ConversationHistoryRepository,scope:ConversationHistoryScope,conversationId:string){
 const candidates=db.connection.prepare('SELECT s.list,t.turn_id AS turnId FROM conversation_list_surfaces s JOIN conversation_timeline t ON t.entry_id=s.entry_id WHERE t.conversation_id=? AND s.owner=? ORDER BY t.ordinal DESC LIMIT 20').all(conversationId,scope.effectiveUserId) as {list:string;turnId:string}[];
 return candidates.find(row=>eligible(repository,scope,conversationId,row.turnId))?.list;
}
