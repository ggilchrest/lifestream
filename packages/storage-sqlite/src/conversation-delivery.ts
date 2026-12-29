import {createHash,createHmac,randomUUID} from 'node:crypto';
import type {Submission,HistoryEvent,HistoryChangesPage,UnsettledPage} from '@lifestream/contracts/conversation-history';
import {unifiedDesktopRequestDigest} from '@lifestream/contracts/unified-desktop-contracts';
import type {Database,Transaction} from './database.ts';
import {ConversationHistoryError, type ConversationHistoryRepository, type ConversationHistoryScope} from './conversation-history.ts';

export type DeliveryScope=ConversationHistoryScope & {
  assistantId:string;conversationId:string;sessionId:string;authorityCurrent:()=>boolean;
};
export type SubmissionReservation={
  requestId:string;modality:'text'|'voice';payload:unknown;retryRevision?:number;
};
type Row={
  ordinal:number;attempt:number;turn_id:string;request_id:string;authority_digest:string;request_digest:string;
  modality:'text'|'voice';revision:number;state:NonNullable<Submission['state']>;
  disposition:Submission['disposition'];effect:Submission['effect'];audio_delivery:Submission['audioDelivery'];updated_at:string;
};
type Change={entry_id:string|null;event_sequence:number;occurred_at:string};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const invalid=()=>new ConversationHistoryError('invalidRequest','Invalid submission identity or cursor.');
const stale=()=>new ConversationHistoryError('forbidden','Conversation access is no longer current.');
const restart=()=>new ConversationHistoryError('restartPage','Refresh the authorized timeline before continuing.');
const conflict=()=>new ConversationHistoryError('idempotencyConflict','This request already identifies a different submission.');
const selection='actor_id=? AND effective_user_id=? AND assistant_id=? AND conversation_id=?';
const parameters=(s:DeliveryScope)=>[s.actorId,s.effectiveUserId,s.assistantId,s.conversationId];
const bump=(tx:Transaction,id:string)=>tx.run('UPDATE conversation_catalog SET event_sequence=event_sequence+1 WHERE conversation_id=?',id);
const eventIdentity=(id:string,sequence:number)=>{
  const bytes=createHash('sha256').update('history-change/'+id+'/'+sequence).digest('hex');
  return [bytes.slice(0,8),bytes.slice(8,12),'5'+bytes.slice(13,16),'8'+bytes.slice(17,20),bytes.slice(20,32)].join('-');
};

/** A successful list write and its recovery reference share the list owner's
 * transaction. A read, an absent command or a rollback cannot settle a write. */
export function commitListDelivery(tx:Transaction,owner:string,key:string) {
  if(!tx.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='conversation_delivery_effects'"))return;
  const link=tx.get<{turn_id:string;conversation_id:string}>(`SELECT s.turn_id,s.conversation_id FROM conversation_delivery_effects e
    JOIN conversation_submissions s ON e.turn_id=s.turn_id JOIN personal_list_commands c ON c.owner=e.owner AND c.request_id=e.operation_id
    WHERE e.owner=? AND e.kind='list' AND e.operation_id=? AND e.state='pending' AND s.request_id=e.operation_id
    AND s.effective_user_id=e.owner AND s.actor_id=e.owner AND s.disposition='pending'`,owner,key);
  if(!link)return;
  tx.run("UPDATE conversation_delivery_effects SET state='committed' WHERE turn_id=? AND kind='list' AND operation_id=?",link.turn_id,key);
  reflectEffect(tx,link.turn_id,link.conversation_id);
}
/** An authenticated hosted Save has its own authoritative operation. The
 * receipt and its conversation marker settle together, even when the
 * original chat connection is gone. Reviewing a form never enters here. */
export function settleDesktopSave(tx:Transaction,owner:{actorId:string;effectiveUserId:string;conversationId:string},
 turnId:string,operationId:string,outcome:'committed'|'denied'|'unknown'){
  const link=tx.get<{turn_id:string;conversation_id:string}>(`SELECT s.turn_id,s.conversation_id
    FROM conversation_delivery_effects e JOIN conversation_submissions s ON e.turn_id=s.turn_id
    WHERE e.turn_id=? AND e.owner=? AND e.kind='activity' AND e.operation_id=? AND e.state IN ('pending','unknown')
    AND s.actor_id=? AND s.effective_user_id=? AND s.conversation_id=? AND s.actor_id=s.effective_user_id`,
    turnId,owner.effectiveUserId,operationId,owner.actorId,owner.effectiveUserId,owner.conversationId);
  if(!link)return;
  if(outcome==='denied'){
    // No durable effect. Keep the failed operation and its turn link in
    // desktop_operations, retiring only the provisional write marker.
    tx.run("DELETE FROM conversation_delivery_effects WHERE turn_id=? AND kind='activity' AND operation_id=?",turnId,operationId);
  }else tx.run("UPDATE conversation_delivery_effects SET state=? WHERE turn_id=? AND kind='activity' AND operation_id=?",outcome,turnId,operationId);
  reflectEffect(tx,turnId,link.conversation_id);
  // Knowledge of the file cannot establish whether a reply finished.
  // Only a separate, already recorded terminal state can close that gap.
  if(outcome!=='unknown')tx.run(`UPDATE conversation_submissions SET disposition='settled' WHERE turn_id=?
   AND disposition='unknown' AND state IN ('failed','interrupted','completed') AND effect IN ('committed','none')`,turnId);
}

function reflectEffect(tx:Transaction,turnId:string,conversationId:string){
  tx.run(`UPDATE conversation_submissions SET effect=(
    SELECT CASE WHEN COUNT(*)=0 THEN 'none' WHEN MAX(state='unknown') THEN 'unknown' WHEN MAX(state='pending') THEN 'pending' ELSE 'committed' END
    FROM conversation_delivery_effects WHERE turn_id=?),revision=revision+1,
    updated_at=MAX(updated_at,strftime('%Y-%m-%dT%H:%M:%fZ','now')) WHERE turn_id=?`,turnId,turnId);
  bump(tx,conversationId);
}

/** Canonical metadata on the same connection and under the same privacy
 * owner as timeline entries. Never recreate a provider call from this table. */
export class ConversationDeliveryRepository {
  private readonly database:Database;
  private readonly history:ConversationHistoryRepository;
  private readonly now:()=>number;
  private readonly key:string;
  constructor(database:Database,history:ConversationHistoryRepository,now=Date.now) {
    this.database=database;this.history=history;this.now=now;
    const key=database.connection.prepare('SELECT secret FROM conversation_cursor_key WHERE singleton=1').get()?.secret;
    if(typeof key!=='string'||!/^[0-9a-f]{64}$/.test(key)||
       !database.connection.prepare("SELECT 1 FROM schema_migrations WHERE id=100 AND name='conversation_delivery'").get())
      throw new ConversationHistoryError('unavailable','Conversation delivery plan is not available.');
    this.key=key;
  }
  private digest(kind:string,value:unknown){
    return createHmac('sha256',this.key).update('delivery/'+kind+'/'+unifiedDesktopRequestDigest(value)).digest('hex');
  }
  private authority(s:DeliveryScope){return this.digest('scope',[...parameters(s),s.sessionId,s.contextGeneration]);}
  private check(s:DeliveryScope) {
    if(typeof s.authorityCurrent!=='function')throw stale();
    const cursor=this.history.deliveryCursor(s,s.conversationId);
    if(cursor.assistantId!==s.assistantId||!s.authorityCurrent())throw stale();
    return cursor.eventSequence;
  }
  private base(s:DeliveryScope){
    const eventSequence=this.check(s);
    return {schemaVersion:'1.0.0' as const,conversationId:s.conversationId,contextGeneration:s.contextGeneration,eventSequence};
  }
  private view(s:DeliveryScope,requestId:string,row:Row|undefined,base=this.base(s)):Submission{
    if(!row)return {...base,requestId,revision:0,turnId:null,state:null,updatedAt:null,modality:null,
      disposition:'unknown',retryAllowed:false,audioDelivery:'unobserved',effect:'none'};
    return {...base,requestId,turnId:row.turn_id,revision:row.revision,modality:row.modality,
      state:row.state,disposition:row.disposition,effect:row.effect,audioDelivery:row.audio_delivery,
      retryAllowed:row.disposition==='notAdmitted'&&row.authority_digest===this.authority(s)&&row.modality==='text',
      updatedAt:row.updated_at};
  }
  private row(s:DeliveryScope,id:string):Row|undefined{
    return this.database.connection.prepare('SELECT * FROM conversation_submissions WHERE '+selection+' AND request_id=?')
      .get(...parameters(s),id) as Row|undefined;
  }
  lookup(s:DeliveryScope,id:string):Submission{
    if(!uuid.test(id))throw invalid();
    this.check(s);
    const result=this.view(s,id,this.row(s,id));this.check(s);return result;
  }
  reserve(s:DeliveryScope,request:SubmissionReservation){
    if(!uuid.test(request.requestId)||!['voice','text'].includes(request.modality)||
      (request.retryRevision!==undefined&&(!Number.isSafeInteger(request.retryRevision)||request.retryRevision<1)))throw invalid();
    const payload=this.digest('request',[request.modality,request.payload]),authority=this.authority(s);
    return this.database.transaction(tx=>{
      this.check(s);
      const old=this.row(s,request.requestId),at=new Date(this.now()).toISOString();
      if(old&&old.request_digest!==payload)throw conflict();
      if(request.retryRevision!==undefined){
        if(!old||old.authority_digest!==authority||old.disposition!=='notAdmitted'||old.revision!==request.retryRevision||
          old.modality!=='text'||old.effect!=='none')throw new ConversationHistoryError('revisionConflict','Check the original submission before retrying.');
        tx.run("UPDATE conversation_submissions SET state='submitted',disposition='pending',attempt=attempt+1,revision=revision+1,updated_at=MAX(updated_at,?) WHERE ordinal=?",at,old.ordinal);
      }else if(old){
        const submission=this.view(s,request.requestId,old);this.check(s);
        return {acquired:false,submission};
      }else{
        const count=tx.get<{n:number}>('SELECT COUNT(*) AS n FROM conversation_submissions WHERE conversation_id=?',s.conversationId)!.n;
        if(count>=10000)throw new ConversationHistoryError('backpressure','This conversation has reached its submission limit.');
        const turnId=request.modality==='voice'?request.requestId:randomUUID();
        tx.run(`INSERT INTO conversation_submissions
          (actor_id,effective_user_id,assistant_id,conversation_id,request_id,turn_id,authority_digest,request_digest,
           modality,state,disposition,revision,created_at,updated_at)
          VALUES (?,?,?,?,?,?,?,?,?,'submitted','pending',1,?,?)`,...parameters(s),request.requestId,turnId,authority,payload,request.modality,at,at);
      }
      bump(tx,s.conversationId);
      const submission=this.view(s,request.requestId,this.row(s,request.requestId));this.check(s);
      return {acquired:true,submission};
    });
  }
  unsettled(s:DeliveryScope,after=0):UnsettledPage{
    if(!Number.isSafeInteger(after)||after<0)throw invalid();
    const base=this.base(s);
    const rows=this.database.connection.prepare('SELECT * FROM conversation_submissions WHERE '+selection+
      " AND disposition!='settled' AND ordinal>? ORDER BY ordinal LIMIT 51").all(...parameters(s),after) as Row[];
    const items=rows.slice(0,50).map(row=>this.view(s,row.request_id,row,base));
    this.check(s);return {...base,items,next:rows.length>50?rows[49]!.ordinal:null};
  }
  /** A pre-admission refusal is the only retryable outcome. The caller must
   * own the exact, still-unobserved reservation. */
  refuse(s:DeliveryScope,id:string,revision:number){
    return this.database.transaction(tx=>{
      this.check(s);
      const row=this.row(s,id);
      if(!row||row.disposition!=='pending'||row.state!=='submitted'||row.effect!=='none'||row.revision!==revision||
        row.authority_digest!==this.authority(s)||tx.get('SELECT 1 FROM conversation_timeline WHERE turn_id=?',row.turn_id))
        throw new ConversationHistoryError('revisionConflict','Admission can no longer be disproved.');
      tx.run("UPDATE conversation_submissions SET disposition='notAdmitted',state='failed',revision=revision+1,updated_at=MAX(updated_at,?) WHERE ordinal=?",
        new Date(this.now()).toISOString(),row.ordinal);
      bump(tx,s.conversationId);return this.lookup(s,id);
    });
  }
  /** Caller must never hand the captured denial-only callback to a client.
   * It remains safe after authority loss and cannot create rows or content. */
  stopHandle(s:DeliveryScope,id:string){
    this.check(s);
    const row=this.row(s,id);
    if(!row||row.disposition!=='pending'||row.authority_digest!==this.authority(s))throw stale();
    const turn=row.turn_id,conversation=s.conversationId,ordinal=row.ordinal;
    return (reason:'uncertain'|'interrupted'|'failed')=>this.database.transaction(tx=>{
      const fresh=tx.get<Row>('SELECT * FROM conversation_submissions WHERE ordinal=? AND turn_id=?',ordinal,turn);
      if(!fresh||fresh.attempt!==row.attempt||fresh.disposition!=='pending')return;
      const at=new Date(this.now()).toISOString();
      const effect=fresh.effect==='pending'?'unknown':fresh.effect;
      const disposition=reason==='uncertain'||effect==='unknown'?'unknown':'settled';
      tx.run("UPDATE conversation_delivery_effects SET state='unknown' WHERE turn_id=? AND state='pending'",turn);
      tx.run('UPDATE conversation_submissions SET disposition=?,state=?,effect=?,revision=revision+1,updated_at=MAX(updated_at,?) WHERE ordinal=?',
        disposition,reason==='uncertain'?fresh.state:reason,effect,at,ordinal);
      bump(tx,conversation);
    });
  }
  /** Local list effects have a single SQLite commit point. Attach the
   * reservation there so a rejected revision cannot leave an unknown effect. */
  attachList(tx:Transaction,s:DeliveryScope,id:string){
    this.recordEffect(tx,s,id,'list',id);
  }
  attachDesktop(tx:Transaction,s:DeliveryScope,id:string,operationId:string){
    this.recordEffect(tx,s,id,'activity',operationId);
  }
  beginEffect(s:DeliveryScope,id:string,kind:'list'|'activity',operationId:string){
    this.database.transaction(tx=>this.recordEffect(tx,s,id,kind,operationId));
  }
  private recordEffect(tx:Transaction,s:DeliveryScope,id:string,kind:'list'|'activity',operationId:string){
      this.check(s);
      const row=this.row(s,id);
      if(!row||row.disposition!=='pending'||row.authority_digest!==this.authority(s)||s.actorId!==s.effectiveUserId||
        (kind==='list'&&operationId!==id)||!uuid.test(operationId))throw stale();
      if(tx.get('SELECT 1 FROM conversation_delivery_effects WHERE owner=? AND kind=? AND operation_id=?',s.effectiveUserId,kind,operationId))throw conflict();
      tx.run("INSERT INTO conversation_delivery_effects VALUES(?,?,?,?,'pending')",row.turn_id,s.effectiveUserId,kind,operationId);
      reflectEffect(tx,row.turn_id,s.conversationId);this.check(s);
  }
  activityReceipt(s:DeliveryScope,id:string,operationId:string){
    this.database.transaction(tx=>{
      this.check(s);const row=this.row(s,id);
      if(!row||row.authority_digest!==this.authority(s)||row.disposition!=='pending'||
        !tx.get("SELECT 1 FROM conversation_delivery_effects WHERE turn_id=? AND operation_id=? AND kind='activity' AND state='pending'",row.turn_id,operationId))throw stale();
      tx.run("UPDATE conversation_delivery_effects SET state='committed' WHERE turn_id=? AND kind='activity' AND operation_id=?",row.turn_id,operationId);
      reflectEffect(tx,row.turn_id,s.conversationId);this.check(s);
    });
  }
  playback(s:DeliveryScope,id:string,phase:'started'|'interrupted'|'completed'){
    this.database.transaction(tx=>{
      this.check(s);
      const row=this.row(s,id);
      if(!row||row.authority_digest!==this.authority(s)||row.modality!=='voice')throw stale();
      if(row.audio_delivery===phase)return;
      if(!((row.audio_delivery==='unobserved'&&phase!=='completed')||(row.audio_delivery==='started'&&phase!=='started')))
        throw new ConversationHistoryError('revisionConflict','No matching open playback.');
      tx.run('UPDATE conversation_submissions SET audio_delivery=?,revision=revision+1,updated_at=MAX(updated_at,?) WHERE ordinal=?',
        phase,new Date(this.now()).toISOString(),row.ordinal);
      bump(tx,s.conversationId);this.check(s);
    });
  }
  changes(s:DeliveryScope,generation:number,after:number,limit=50):HistoryChangesPage{
    this.check(s);
    if(!Number.isSafeInteger(after)||after<0||!Number.isSafeInteger(limit)||limit<1||limit>100)throw invalid();
    if(generation!==s.contextGeneration)throw restart();
    const base=this.base(s);
    if(after>base.eventSequence||base.eventSequence-after>1024)throw restart();
    const rows=this.database.connection.prepare(`SELECT entry_id,event_sequence,occurred_at FROM conversation_delivery_events
      WHERE conversation_id=? AND event_sequence>? AND event_sequence<=? ORDER BY event_sequence LIMIT ?`)
      .all(s.conversationId,after,base.eventSequence,limit) as Change[];
    const events:HistoryEvent[]=[];let bytes=0,next=after;
    if(rows.length!==Math.min(limit,base.eventSequence-after))throw restart();
    if(rows.some((row,i)=>row.event_sequence!==after+i+1))throw restart();
    const projected=this.history.deliveryEntries(s,s.conversationId,rows.flatMap(row=>row.entry_id?[row.entry_id]:[]));
    for(const row of rows){
      // A bounded partial page must stop before the first unsent pointer.
      if(row.entry_id&&!projected.has(row.entry_id))break;
      const entry=row.entry_id?projected.get(row.entry_id)??null:null;
      const event:HistoryEvent={schemaVersion:'1.0.0',eventId:eventIdentity(s.conversationId,row.event_sequence),
        eventSequence:row.event_sequence,conversationId:s.conversationId,contextGeneration:generation,
        type:entry?(entry.content.state==='redacted'?'redacted':'entryReplaced'):'conversationChanged',entry,occurredAt:row.occurred_at};
      bytes+=Buffer.byteLength(JSON.stringify(event))+1;
      if(bytes>240*1024){
        if(!events.length)throw new ConversationHistoryError('backpressure','History update exceeds the page limit.');
        break;
      }
      events.push(event);next=row.event_sequence;
    }
    // A retention sweep may have just advanced a tombstone. Never publish
    // entries computed before that change, even to the same user.
    if(this.base(s).eventSequence!==base.eventSequence)throw restart();
    return {...base,events,next,hasMore:next<base.eventSequence};
  }
}
