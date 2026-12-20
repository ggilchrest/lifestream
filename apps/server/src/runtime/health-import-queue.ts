import {HealthImportRecovery,type Marker} from './health-import-recovery.ts';
import {createHash} from 'node:crypto';
import {Worker} from 'node:worker_threads';
import {admitMobileContextConsumer} from '@lifestream/contracts/mobile-context';
import type {Database,MobileAccess} from '@lifestream/storage-sqlite';
import type {RecoveryJournal} from '../admin/recovery-journal.ts';
import type {HealthFiniteConfiguration} from './mobile-context-policy-owner.ts';

import type {Preference} from './phone-health-preferences.ts';
import type {HealthPolicyActor} from './mobile-context-policy-owner.ts';
type Reply = {status:number;body:Record<string,unknown>};
type Proposal = {reply:Reply; changes:Uint8Array[];markers:Marker[];journal:string;deadline:number};
const retry = {status:503,body:{code:'health_import_retry'}};
export class HealthImportQueue {
  private jobs=new Map<string,Promise<Reply>>();
  private tail:Promise<unknown> = Promise.resolve();
  private closed = false;
  private recovery:HealthImportRecovery;
  private worker:Worker|undefined;
  constructor(private db:Database, private journal:RecoveryJournal, private maximum:number,
    private production:{environmentId:string;destinationId:string;finite?:HealthFiniteConfiguration},
    private installation:()=>string,private controls:{maximumOperationsPerHuman:number;ordinaryHealthOnCalendarConsent:boolean}|undefined,
    private invalidate:()=>void, verify:(p:{principalId:string;sourceKey:string;firstImportDigest:string})=>boolean) {
    this.recovery=new HealthImportRecovery(db,journal,verify);
    try{this.recovery.recover();}catch{console.error("Health import marker recovery requires review");}
    const sql = db.connection;
    sql.exec('CREATE TEMP TABLE health_import_version (n INTEGER NOT NULL); INSERT INTO health_import_version VALUES(0)');
    for(const row of sql.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND (name GLOB 'mobile_context_*' OR name IN ('recovery_source_projection','relationship_recovery_currency','phone_health_preferences'))").all()) {
      const name=String(row.name);
      if(!/^[a-z_0-9]+$/.test(name)) throw Error('invalid_source_table');
      for(const op of ['INSERT','UPDATE','DELETE']) sql.exec(`CREATE TEMP TRIGGER health_import_${op}_${name} AFTER ${op} ON main."${name}" BEGIN UPDATE health_import_version SET n=n+1; END`);
    }
  }
  stop(){this.closed=true;void this.feedWorker?.terminate();void this.worker?.terminate();}
  run(input:unknown,access:MobileAccess,session:string):Promise<Reply>{
    if(!admitMobileContextConsumer((input as {producerPin?:unknown})?.producerPin))return Promise.resolve({status:422,body:{code:'mobile_request_invalid'}});
    if(this.closed||!access.current())return Promise.resolve(retry);
    const key=createHash('sha256').update(JSON.stringify([session,access.principalId,access.endpointId,input])).digest('hex');
    const pending=this.jobs.get(key);
    if(pending)return pending.then(reply=>access.current()?reply:retry);
    if(this.jobs.size>=4)return Promise.resolve(retry);
    const task=this.tail.then(()=>this.process(input,access)).catch(()=>retry).finally(()=>{this.jobs.delete(key);});
    this.jobs.set(key,task);
    this.tail=task;
    return task;
  }
  private feedWorker:Worker|undefined;
  private foregroundHealth=0;
  holdFeedPublication(){
    this.foregroundHealth++;
    let held=true;
    return ()=>{if(held){held=false;this.foregroundHealth--;}};
  }
  recoverPhonePolicy(){
    const sql=this.db.connection;
    if(!sql.prepare("SELECT 1 FROM sqlite_schema WHERE name='phone_health_policy_publication'").get())return;
    const row=sql.prepare('SELECT * FROM phone_health_policy_publication WHERE singleton=1').get();
    if(!row)return;
    this.db.durableTransaction(()=>{
      this.journal.publishPhonePolicy(String(row.before_hash),String(row.after_hash),String(row.added_fences),Number(row.next_epoch),String(row.principal_id));
      sql.exec('DELETE FROM phone_health_policy_publication WHERE singleton=1');
    });
  }
  async provision(actor:HealthPolicyActor,p:Preference,current:()=>boolean){
    if(this.closed||this.feedWorker||this.foregroundHealth||this.answerReads||!current())return;
    this.recoverPhonePolicy();
    const before=this.journal.importSnapshot(),version=this.version(),installation=this.installation();
    const ext=import.meta.url.endsWith('.ts')?'ts':'js';
    const worker=new Worker(new URL('./health-import-worker.'+ext,import.meta.url),{workerData:{
      kind:'preference',principal:actor.principalId,endpoint:actor.endpointId,identity:actor.identity,preference:p,
      databasePath:this.db.path,journal:before,installation,production:this.production,maximum:this.maximum,controls:this.controls
    }});
    this.feedWorker=worker;
    try{
      const step=await new Promise<{changes:Uint8Array[],journal:string}>((resolve,reject)=>{
        worker.once('message',resolve);worker.once('error',reject);worker.once('exit',()=>reject(Error('preference_worker_interrupted')));
      });
      if(this.closed||this.foregroundHealth||this.answerReads||!current()||this.installation()!==installation||this.version()!==version||this.journal.importSnapshot()!==before)return;
      const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
      const a=JSON.parse(before).sourceSafety,b=JSON.parse(step.journal).sourceSafety;
      const added=(b.policyOperations??[]).slice((a.policyOperations??[]).length);
      if(before!==step.journal&&(!added.length||added.length>8))throw Error('health_policy_publication_invalid');
      this.db.durableTransaction(()=>{
        if(!current()||this.version()!==version)throw Error('preference_changed');
        for(const change of step.changes)if(change.byteLength&&!this.db.connection.applyChangeset(change))throw Error('preference_conflict');
        if(before!==step.journal)this.db.connection.prepare('INSERT INTO phone_health_policy_publication VALUES(1,?,?,?,?,?)')
          .run(p.principal_id,hash(before),hash(step.journal),JSON.stringify(added),b.epoch);
      });
      this.recoverPhonePolicy();
    }finally{this.feedWorker=undefined;void worker.terminate();}
  }
  private answerReads=0;
  async answer(access:MobileAccess,assistant:string,question:string,signal:AbortSignal,timeZone?:string){
    if(this.closed||signal.aborted||!access.current()||access.recipientAllowed?.(assistant)!==true||this.answerReads>=2)throw Error('health_answer_unavailable');
    const installation=this.installation(),journal=this.journal.importSnapshot();
    const durable=!!this.db.connection.prepare("SELECT 1 FROM sqlite_schema WHERE name='phone_health_answer_epoch'").get();
    const epoch=()=>durable?String(this.db.connection.prepare('SELECT epoch FROM phone_health_answer_epoch WHERE singleton=1').get()!.epoch):this.version();
    const version=epoch(),journalCurrent=durable?this.journal.captureAnswerJournal():()=>this.journal.importSnapshot()===journal;
    const extension=import.meta.url.endsWith('.ts')?'ts':'js';
    const worker=new Worker(new URL('./health-import-worker.'+extension,import.meta.url),{workerData:{
      kind:'answer',healthAnswerValidation:'registered-roots-on-use/1',principal:access.principalId,endpoint:access.endpointId,assistant,question,timeZone,
      databasePath:this.db.path,journal,installation,production:this.production,maximum:this.maximum,controls:this.controls
    }});
    this.answerReads++;
    const abort=()=>{void worker.terminate();};
    signal.addEventListener('abort',abort,{once:true});
    const timer=setTimeout(abort,30000);
    try{
      const result=await new Promise<{text:string;expires:number}>((resolve,reject)=>{
        worker.once('message',resolve);worker.once('error',reject);worker.once('exit',()=>reject(Error('health_answer_interrupted')));
      });
      const current=()=>!this.closed&&!signal.aborted&&Date.now()<result.expires&&access.current()&&access.recipientAllowed?.(assistant)===true&&epoch()===version&&journalCurrent();
      if(!current())throw Error('health_answer_changed');
      return {text:result.text,current};
    }finally{clearTimeout(timer);signal.removeEventListener('abort',abort);this.answerReads--;void worker.terminate();}
  }
  private version(){
    const sql=this.db.connection;
    return [sql.prepare('SELECT n FROM health_import_version').get()!.n,sql.prepare('PRAGMA data_version').get()!.data_version].join('/');
  }
  private async process(input:unknown,access:MobileAccess):Promise<Reply>{
    if(this.closed||!access.current())return retry;
    this.recovery.recover();
    const journal=this.journal.importSnapshot(),version=this.version(),installation=this.installation();
    const extension=import.meta.url.endsWith('.ts')?'ts':'js';
    const worker=new Worker(new URL('./health-import-worker.'+extension,import.meta.url),{
      workerData:{input,journal,installation,production:this.production,maximum:this.maximum,controls:this.controls,
        databasePath:this.db.path,principal:access.principalId,endpoint:access.endpointId}
    });
    this.worker=worker;
    const result=await new Promise<Proposal>((resolve,reject)=>{
      worker.once('message',resolve);
      worker.once('error',reject);
      worker.once('exit',()=>reject(Error('health_import_worker_stopped')));
    }).finally(()=>{this.worker=undefined;});
    if(this.closed||!access.current()||this.installation()!==installation)return retry;
    if(this.version()!==version||Date.now()>=result.deadline||this.journal.importSnapshot()!==journal)return retry;
    if(result.reply.status!==200)return result.reply;
    this.recovery.stage(journal,result.journal,result.markers);
    try{return this.db.durableTransaction(()=>{
      if(this.version()!==version||Date.now()>=result.deadline||!access.current()||this.journal.importSnapshot()!==journal)return retry;
      if(result.reply.status!==200)return result.reply;
      for(const change of result.changes){
        if(change.byteLength && !this.db.connection.applyChangeset(change)) throw Error('health_import_conflict');
      }
      this.journal.publishImport(journal,result.journal);
      if(result.changes.some(change=>change.byteLength))this.invalidate();
      this.recovery.clear();
      return result.reply;
    });}finally{this.recovery.recover();}
  }
}
