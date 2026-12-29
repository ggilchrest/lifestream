import {randomUUID} from 'node:crypto';
import {TelegramPairingRepository,type Database,type TelegramBinding} from '@lifestream/storage-sqlite';
import type {TelegramBotApi,TelegramMessage} from './telegram-api.ts';
import {checkedBatch,whileCurrent} from './telegram-ownership.ts';

export type TelegramReply={text:string;current:()=>boolean;accepted?:()=>void};
export type TelegramConversation=(binding:TelegramBinding,message:TelegramMessage,signal:AbortSignal)=>Promise<TelegramReply|undefined>;
type Job={replyCurrent?:()=>boolean;binding:TelegramBinding;message:TelegramMessage;controller:AbortController;controlReply?:TelegramReply};
type State='sending'|'accepted'|'rejected'|'unknown'|'cancelled'|'ignored'|'claimed';
type Options={
  database:Database;
  api:Pick<TelegramBotApi,'verify'|'updates'|'send'>;
  botId:string;
  enabled:()=>boolean;
  conversation:TelegramConversation;
  control?:(binding:TelegramBinding,message:TelegramMessage)=>TelegramReply|undefined;
  stop?:(binding:TelegramBinding)=>void;
};

// Retire a preceding in-process owner immediately. The durable generation
// also fences workers using another connection to the same database.
const owners=new WeakMap<Database,Map<string,TelegramChannelRuntime>>();

/** Only explicitly enabled, verified private chat can reach the scoped
 * conversation port. Receiving a message cannot create a local login. */
export class TelegramChannelRuntime {
  private readonly db:Database;
  private readonly api:Options['api'];
  private readonly botId:string;
  private readonly enabled:()=>boolean;
  private readonly conversation:TelegramConversation;
  private readonly control:Options['control'];
  private readonly stop:Options['stop'];
  private readonly pairs:TelegramPairingRepository;
  private readonly jobs=new Map<string,Job>();
  private readonly pending=new Set<Promise<void>>();
  private readonly controller=new AbortController();
  private readonly generation=randomUUID();
  private verified=false;
  private poll:AbortController|undefined;
  private closed=false;
  private timer:ReturnType<typeof setInterval>|undefined;
  private guard:ReturnType<typeof setInterval>|undefined;

  constructor(options:Options){
    if(!/^[1-9][0-9]{0,15}$/.test(options.botId)||!Number.isSafeInteger(Number(options.botId)))
      throw Error('Telegram runtime configuration invalid');
    this.db=options.database;
    this.api=options.api;
    this.botId=options.botId;
    this.enabled=options.enabled;
    this.conversation=options.conversation;
    this.control=options.control;
    this.stop=options.stop;
    this.pairs=new TelegramPairingRepository(this.db);
    this.db.transaction(tx=>{
      tx.run('INSERT INTO telegram_poll_state VALUES(?,0,?) ON CONFLICT(bot_id) DO UPDATE SET generation=excluded.generation',
        this.botId,this.generation);
      tx.run("UPDATE telegram_deliveries SET state=CASE WHEN state='sending' THEN 'unknown' ELSE 'cancelled' END,updated_at=? WHERE bot_id=? AND state IN ('reserved','sending')",Date.now(),this.botId);
    });
    const active=owners.get(this.db)??new Map<string,TelegramChannelRuntime>();
    const previous=active.get(this.botId);
    active.set(this.botId,this);
    owners.set(this.db,active);
    if(previous)void previous.close();
  }

  private available(){
    try{
      return !this.closed && !this.controller.signal.aborted && this.enabled() &&
        this.db.connection.prepare('SELECT generation FROM telegram_poll_state WHERE bot_id=?')
          .get(this.botId)?.generation===this.generation;
    } catch { return false; }
  }
  get busy(){return this.jobs.size>0;}
  get ready(){return this.verified&&this.available();}
  private current(binding:TelegramBinding){
    return this.ready&&binding.conversationsEnabled&&this.pairs.current(binding);
  }
  private settle(message:TelegramMessage,state:State,receipt:number|null=null,attempted=false){
    const expected=attempted?'sending':'reserved';
    return this.db.connection.prepare(
      'UPDATE telegram_deliveries SET state=?,receipt_id=?,updated_at=? WHERE bot_id=? AND update_id=? AND state=? AND EXISTS (SELECT 1 FROM telegram_poll_state WHERE bot_id=? AND generation=?)'
    ).run(state,receipt,Date.now(),this.botId,message.updateId,expected,this.botId,this.generation).changes===1;
  }
  private reserve(message:TelegramMessage,subscriptionId:string|null){
    return this.db.connection.prepare(
      "INSERT OR IGNORE INTO telegram_deliveries(bot_id,update_id,subscription_id,state,updated_at) SELECT ?,?,?,'reserved',? WHERE EXISTS (SELECT 1 FROM telegram_poll_state WHERE bot_id=? AND generation=?)"
    ).run(this.botId,message.updateId,subscriptionId,Date.now(),this.botId,this.generation).changes===1;
  }
  private receive(message:TelegramMessage){
    if(!this.ready)return;
    const binding=this.pairs.binding(this.botId,message.chatId,message.userId);
    if(!this.reserve(message,binding?.subscriptionId??null))return;
    const start=/^\/start ([A-Za-z0-9_-]{43})$/.exec(message.text);
    if(start){
      const claimed=this.pairs.claim(this.botId,start[1]!,{...message,privateChat:true,isBot:false});
      this.settle(message,claimed?'claimed':'ignored');
      return;
    }
    if(/^\/start(?:\s|@|$)/i.test(message.text.trim())){
      // Never send invalid or misaddressed setup material into a prompt.
      this.settle(message,'ignored');return;
    }
    if(!binding || message.sentAt<binding.activatedAt-5000 || !this.current(binding)){
      this.settle(message,'ignored');return;
    }
    const id=binding.subscriptionId;
    if(message.text.trim()==='/stop'){
      this.jobs.get(id)?.controller.abort();
      try{this.stop?.(binding);}finally{this.settle(message,'cancelled');}
      return;
    }
    let controlReply:TelegramReply|undefined;
    try{controlReply=this.control?.(binding,message);}catch{this.settle(message,'cancelled');return;}
    if(controlReply)this.jobs.get(id)?.controller.abort();
    if((!controlReply&&this.jobs.has(id))||(!this.jobs.has(id)&&this.jobs.size>=4)){
      this.settle(message,'ignored');return;
    }
    const job:Job={binding,message,controller:new AbortController(),...(controlReply?{controlReply}:{})};
    this.jobs.set(id,job);
    const work=this.respond(job).catch(()=>{
      // A store failure leaves the durable reservation for restart recovery.
      // It must never authorize a second external attempt.
    }).finally(()=>{
      this.pending.delete(work);
      if(this.jobs.get(id)===job)this.jobs.delete(id);
      if(!this.jobs.size&&this.guard){clearInterval(this.guard);this.guard=undefined;}
    });
    this.pending.add(work);
    if(!this.guard){this.guard=setInterval(()=>this.reconcile(),100);this.guard.unref();}
  }

  private async respond(job:Job){
    const signal=AbortSignal.any([job.controller.signal,this.controller.signal,AbortSignal.timeout(30_000)]);
    let attempted=false;
    try{
      const reply=await whileCurrent(signal,()=>job.controlReply?Promise.resolve(job.controlReply):
        this.conversation(job.binding,job.message,signal));
      if(signal.aborted||!this.current(job.binding)||!reply||!reply.current()||
         typeof reply.text!=='string'||!reply.text.trim()||reply.text.length>4096){
        this.settle(job.message,'cancelled');return;
      }
      job.replyCurrent=reply.current;
      if(!this.settle(job.message,'sending'))return;
      if(signal.aborted||!this.current(job.binding)||!reply.current()){
        this.settle(job.message,'cancelled',null,true);return;
      }
      attempted=true;
      const sent=await whileCurrent(signal,()=>this.api.send(job.binding.chatId,reply.text,signal));
      if(sent.status==='accepted' && Number.isSafeInteger(sent.messageId) && sent.messageId>0){
        const admitted=this.settle(job.message,'accepted',sent.messageId,true);
        if(admitted&&!signal.aborted&&this.current(job.binding)&&reply.current()){
          try{reply.accepted?.();}catch{/* A recorded delivery is never resent for a bookkeeping failure. */}
        }
      }else{
        this.settle(job.message,sent.status==='notStarted'?'cancelled':
          sent.status==='rejected'?'rejected':'unknown',null,true);
      }
    }catch{
      this.settle(job.message,attempted?'unknown':'cancelled',null,attempted);
    }finally{job.controller.abort();}
  }

  reconcile(){
    if(!this.available()){this.verified=false;this.poll?.abort();}
    for(const job of this.jobs.values()){
      let current=false;
      try{current=this.current(job.binding)&&(!job.replyCurrent||job.replyCurrent());}catch{/* Withhold on guard failure. */}
      if(!current)job.controller.abort();
    }
  }
  async pollOnce():Promise<boolean>{
    if(this.poll)return false;
    if(!this.available()){this.reconcile();return false;}
    const operation=this.poll=new AbortController();
    const signal=AbortSignal.any([operation.signal,this.controller.signal,AbortSignal.timeout(36_000)]);
    try{
      if(!this.verified){
        await whileCurrent(signal,()=>this.api.verify(signal));
        if(signal.aborted||!this.available())return false;
        this.verified=true;
      }
      const offset=Number(this.db.connection.prepare('SELECT next_offset FROM telegram_poll_state WHERE bot_id=? AND generation=?')
        .get(this.botId,this.generation)?.next_offset);
      if(!Number.isSafeInteger(offset)||offset<0)return false;
      const received=await whileCurrent(signal,()=>this.api.updates(offset,signal));
      if(signal.aborted||!this.ready)return false;
      const batch=checkedBatch(received,offset);
      for(const message of batch.messages){
        if(signal.aborted||!this.ready)return false;
        this.receive(message);
      }
      if(signal.aborted||!this.ready)return false;
      return this.db.transaction(tx=>{
        tx.run('UPDATE telegram_poll_state SET next_offset=MAX(next_offset,?) WHERE bot_id=? AND generation=?',
          batch.nextOffset,this.botId,this.generation);
        if(tx.get<{n:number}>('SELECT changes() AS n')?.n!==1)return false;
        tx.run("DELETE FROM telegram_deliveries WHERE bot_id=? AND state NOT IN ('reserved','sending','unknown') AND update_id NOT IN (SELECT update_id FROM telegram_deliveries WHERE bot_id=? ORDER BY update_id DESC LIMIT 512)",this.botId,this.botId);
        return true;
      });
    }catch{return false;}finally{operation.abort();this.poll=undefined;}
  }
  start(){
    if(this.closed||this.timer)return;
    this.timer=setInterval(()=>{this.reconcile();void this.pollOnce();},1000);
    this.timer.unref();
  }
  async drain(){await Promise.allSettled([...this.pending]);}
  async close(){
    if(!this.closed){
      this.closed=true;
      this.controller.abort();
      if(this.timer)clearInterval(this.timer);
      if(this.guard)clearInterval(this.guard);
      const active=owners.get(this.db);
      if(active?.get(this.botId)===this)active.delete(this.botId);
    }
    await this.drain();
  }
}
