import {createHash} from 'node:crypto';
import type {Database} from '@lifestream/storage-sqlite';
import type {LocalContext} from '../auth/local-auth.ts';
import {readSessionEndpoint} from './session-context.ts';
import {chatCatalog,personalListReply} from './list-surface.ts';
import {ListCommandError,type Command} from './personal-lists.ts';

type Scope = {owner:string;sessionId:string;assistantId:string;conversationId:string|null;identity:string};
type Issued = {
  identity:string;
  turnId:string|null;
  permits:Set<string>;
  validUntil:number;
  consumed?:{key:string;digest:string};
};
const digest=(...values:unknown[])=>createHash('sha256').update(JSON.stringify(values)).digest('hex');
function stale():never {
  throw new ListCommandError('This card has changed. Open the saved list again.');
}

/** Call only after authorizing the personal audience, Assistant and selected
 * conversation. A card is never a credential or an alternate source of authority. */
export function listSurfaceScope(db:Database,actor:LocalContext,assistantId:unknown,conversationId?:string):Scope {
  const context=actor.effectiveContext;
  const {endpoint}=readSessionEndpoint(db,actor.sessionId);
  if (!actor.contextRef || !context || context.effectiveUserId!==actor.principalId ||
      context.actorId!==actor.principalId || typeof assistantId!=='string' ||
      endpoint?.privacyClass!=='personal') return stale();
  const identity=digest(actor.principalId,actor.sessionId,actor.contextRef,context.generation,
    context.authorityRevision,assistantId,conversationId??null,endpoint.endpointId,endpoint.configurationRevision);
  return {owner:actor.principalId,sessionId:actor.sessionId,assistantId,conversationId:conversationId??null,identity};
}

function control(command:Command) {
  if (command.kind==='done'||command.kind==='reopen'||command.kind==='snooze') {
    if (!Number.isSafeInteger(command.revision) ||
        (command.kind==='snooze' && command.value!=='10')) return stale();
    return digest(command.kind,command.target,command.revision);
  }
  if (command.kind==='remind') {
    if (command.clock && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(command.clock) && !command.cue)
      return digest('schedule','time',command.title);
    if (!command.clock && (command.cue==='shop'||command.cue==='leave home'))
      return digest('schedule',command.cue==='shop'?'shop':'departure',command.title);
  }
  if ((command.kind==='show'||command.kind==='left') && command.page) {
    const base=command.kind==='show'?'Show my '+command.list+' list':
      "What's left"+(command.list?' on my '+command.list+' list':'');
    return digest('page',base+' page '+command.page);
  }
  return stale();
}

/** Bounded in-memory index of actions produced by this server. Only fingerprints
 * of arguments are retained. Existing item revisions and the command ledger
 * supply durable exclusion and lost-response recovery across processes. */
export class ListSurfaceActions {
  private readonly grants=new Map<string,Issued>();

  issue(scope:Scope,messages:unknown,turnId:string|null,now:number) {
    // Only host-produced values reach this method. Never register caller-supplied JSON.
    type Value={literalString?:string;literalNumber?:number};
    type Button={action:{name:string;context:Array<{key:string;value:Value}>}};
    if (!Array.isArray(messages)) return;
    const update=messages[0]?.surfaceUpdate;
    if (!update || typeof update.surfaceId!=='string' || !Array.isArray(update.components) ||
        messages[1]?.beginRendering?.catalogId!==chatCatalog ||
        messages[1].beginRendering.surfaceId!==update.surfaceId) return;
    const permits=new Set<string>();
    for (const component of update.components) {
      const button:Button|undefined=component.component?.Button;
      if (!button) continue;
      const {name,context}=button.action;
      const values=new Map(context.map(field=>[field.key,field.value]));
      if (name==='schedule') permits.add(digest(name,values.get('kind')?.literalString,values.get('title')?.literalString));
      else if (name==='page') permits.add(digest(name,values.get('command')?.literalString));
      else if (['done','reopen','snooze'].includes(name))
        permits.add(digest(name,values.get('item')?.literalString,values.get('revision')?.literalNumber));
    }
    if (!permits.size) return;
    for (const [id,grant] of this.grants) if (grant.validUntil<=now) this.grants.delete(id);
    while(this.grants.size>=2048) this.grants.delete(this.grants.keys().next().value!);
    this.grants.set(update.surfaceId,{identity:scope.identity,turnId,permits,validUntil:now+30*60_000});
  }

  bind(db:Database,scope:Scope,id:string,command:Command,key:string,zone:string,now:number,refresh:boolean) {
    const operation=control(command);
    const requestDigest='surface:'+digest(scope.identity,id,command,zone);
    const grant=this.grants.get(id);
    const receipt=db.connection.prepare('SELECT list,digest FROM personal_list_commands WHERE owner=? AND request_id=?')
      .get(scope.owner,key) as {list:string;digest:string}|undefined;
    if (receipt && receipt.digest!==requestDigest) return stale();
    if (!grant && (!refresh||!receipt)) return stale();
    if (grant) {
      if (grant.identity!==scope.identity || !grant.permits.has(operation) || (!refresh && grant.validUntil<=now))
        return stale();
      if (grant.turnId && scope.conversationId) {
        const source=db.connection.prepare(
          "SELECT state,content_state,expires_at FROM conversation_timeline WHERE conversation_id=? AND turn_id=? AND speaker='assistant' AND actor_id=? AND effective_user_id=?"
        ).get(scope.conversationId,grant.turnId,scope.owner,scope.owner);
        if (!source || source.state!=='completed' || source.content_state==='redacted' ||
            (source.expires_at!==null && !(Date.parse(String(source.expires_at))>now))) return stale();
      }
      if (!refresh && grant.consumed &&
          (grant.consumed.key!==key || grant.consumed.digest!==requestDigest)) return stale();
    }
    return {
      requestDigest, confirmed:!!receipt, source:grant?.turnId??null,
      commit:()=>{if(grant)grant.consumed={key,digest:requestDigest};},
      // A refresh is strictly a read. In particular, a form whose submission
      // never arrived cannot create the missing reminder while reconciling.
      read:()=>{
        let list=receipt?.list;
        if (!list && 'target' in command) {
          const saved=db.connection.prepare('SELECT list FROM personal_list_items WHERE owner=? AND id=?')
            .get(scope.owner,command.target);
          if (!saved || typeof saved.list!=='string') return stale();
          list=saved.list;
        }
        const query:Command=list?{kind:'show',list}:
          command.kind==='left'||command.kind==='show'?command:stale();
        return personalListReply(db,scope.owner,query,'refresh:'+id,zone,now);
      },
    };
  }
}
