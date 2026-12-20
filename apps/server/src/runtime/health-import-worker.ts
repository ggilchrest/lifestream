import {readHealthAnswer} from './health-answer-read.ts';
import {addedPins,type Marker} from './health-import-recovery.ts';
import {createHash} from 'node:crypto';
import {parentPort, workerData} from 'node:worker_threads';
import {pathToFileURL} from 'node:url';
import {Database, MobileContextRepository, type Transaction} from '@lifestream/storage-sqlite';
import {RecoveryJournal,type SourceImportPin} from '../admin/recovery-journal.ts';
import {HealthPolicyOwner} from './mobile-context-policy-owner.ts';
import {mobileSourceGovernance} from './mobile-context-source-safety.ts';
import {mobileContextOperation} from './mobile-context-http.ts';
import {MobileContextService} from './mobile-context.ts';

// Validation can read the same immutable policy history many times per record.
// Reuse that structural check only within one private transaction and SQL version.
// Consent, record expiry and session checks still run at their normal call sites.
class ImportDatabase extends Database {
  transactionGeneration=0;
  override durableTransaction<T>(operation:(transaction:Transaction)=>T):T {
    this.transactionGeneration++;
    try { return super.durableTransaction(operation); }
    finally { this.transactionGeneration++; }
  }
}
class ImportPolicyOwner extends HealthPolicyOwner {
  private checkedAt='';
  private historicalPins?:Set<SourceImportPin>;
  private verifiedHistory=new Set<SourceImportPin>();
  private dirtyHistory=new Set<string>();
  private historySchema='';
  private historyChanged=false;
  // The detached proposal has a fixed original history. Track any mutation
  // to its proof inputs, including attempted writes subsequently rolled back.
  // Never memoize newly admitted pins or held/missing rows.
  enableHistoricalProofReuse(journal:RecoveryJournal):void {
    const db=this.database as ImportDatabase,sql=db.connection;
    if(db.path!==':memory:'||sql.prepare('PRAGMA database_list').all().some(r=>r.file))throw Error('health_import_requires_isolation');
    this.historicalPins=new Set(journal.sourceSnapshot().acceptedImports??[]);
    const key=(principal:unknown,source:unknown)=>JSON.stringify([principal,source]);
    sql.function('health_import_dirty_record',(principal,source)=>{this.dirtyHistory.add(key(principal,source));return null;});
    sql.function('health_import_dirty_policy',()=>{this.historyChanged=true;return null;});
    for(const operation of ['INSERT','UPDATE','DELETE']){
      const refs=operation==='INSERT'?['NEW']:operation==='DELETE'?['OLD']:['OLD','NEW'];
      sql.exec('CREATE TEMP TRIGGER health_import_proof_record_'+operation+' BEFORE '+operation+' ON main.mobile_context_policy_records BEGIN '+refs.map(ref=>'SELECT health_import_dirty_record('+ref+'.principal_id,'+ref+'.source_key);').join(' ')+' END');
      for(const table of ['mobile_context_policy_operations','mobile_context_policy_decisions'])
        sql.exec('CREATE TEMP TRIGGER health_import_proof_'+table+'_'+operation+' BEFORE '+operation+' ON main.'+table+' BEGIN SELECT health_import_dirty_policy(); END');
    }
    this.historySchema=this.proofSchema();
  }
  private proofSchema():string {const sql=this.database.connection;return JSON.stringify([sql.prepare('PRAGMA main.schema_version').get()!.schema_version,sql.prepare('PRAGMA temp.schema_version').get()!.schema_version]);}
  protected override historicalImportProof(pin:SourceImportPin,verify:()=>boolean):boolean {
    if(!this.historicalPins?.has(pin)||this.historyChanged||this.dirtyHistory.has(JSON.stringify([pin.principalId,pin.sourceKey])))return verify();
    if(this.verifiedHistory.has(pin))return true;
    const ok=verify();
    if(ok)this.verifiedHistory.add(pin);
    return ok;
  }
  protected override importReadPhase():boolean{return workerData.kind!=='answer'&&workerData.kind!=='preference';}
  protected override structuralMatches<T>(witness:readonly T[],key:(row:T)=>string,lookup:readonly string[]):(T|undefined)[]{
    if(workerData.kind==='answer'||workerData.kind==='preference')return super.structuralMatches(witness,key,lookup);
    if(lookup.length===0)return [];
    if(witness.length>10000||lookup.length>10000)throw Error('policy_batch_bound');
    const keys=witness.map(key);
    const index=new Map<string,T>();
    for(const [i,k] of keys.entries())if(!index.has(k))index.set(k,witness[i]!);
    return lookup.map(k=>index.get(k));
  }
  override consistent(principal:string):boolean {
    const db=this.database as ImportDatabase;
    const schema=this.historicalPins?this.proofSchema():'';if(this.historicalPins&&schema!==this.historySchema)this.historyChanged=true;
    const version=db.connection.prepare('SELECT total_changes() AS changes,epoch FROM recovery_source_projection WHERE singleton=1').get();
    const key=JSON.stringify([principal,db.transactionGeneration,version?.changes,version?.epoch,schema]);
    if(key===this.checkedAt)return true;
    const ok=super.consistent(principal);
    this.checkedAt=ok?key:'';
    return ok;
  }
}

// The worker can only publish a proposal. Its database and journal are private.
const job = workerData;
const database = new ImportDatabase({path: ':memory:', migrations: []});
const sql = database.connection;
try {
  sql.prepare('ATTACH DATABASE ? AS original').run(pathToFileURL(job.databasePath).href+'?mode=ro');
  sql.exec('PRAGMA foreign_keys=OFF; BEGIN');
  const schema = sql.prepare(`SELECT type, tbl_name, sql FROM original.sqlite_schema
    WHERE (tbl_name GLOB 'mobile_context_*' OR tbl_name IN ('relationship_recovery_currency','recovery_source_projection','phone_health_preferences'))
      AND name NOT GLOB 'phone_health_answer_*' AND sql IS NOT NULL ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 ELSE 2 END`).all();
  for (const entry of schema) {
    sql.exec(String(entry.sql));
    if (entry.type === 'table') {
      const name = String(entry.tbl_name);
      if (!/^[a-z_0-9]+$/.test(name)) throw Error('invalid_table');
      sql.exec(`INSERT INTO "${name}" SELECT * FROM original."${name}"`);
    }
  }
  sql.exec('COMMIT; DETACH DATABASE original; PRAGMA foreign_keys=ON');
  const journal = RecoveryJournal.forImport(database,job.journal);
  const owner = new ImportPolicyOwner(database,journal,job.maximum,job.production.finite,Date.now,'health',{
    environmentId:job.production.environmentId,destinationId:job.production.destinationId,
    installationId:()=>job.installation, invalidate:()=>{}, answersAllowed:(a:{principalId:string},_e:unknown,assistant:string)=>job.kind==='answer'&&a.principalId===job.principal&&assistant===job.assistant
  });
  const repository = new MobileContextRepository(database,mobileSourceGovernance(journal,database,job.maximum,owner.productionHealthGovernance()),job.maximum,Date.now,job.controls);
  owner.attach(repository);
  if(job.kind==='preference'){
    const row=job.preference;
    const access={principalId:job.principal,endpointId:job.endpoint,identity:job.identity,current:()=>true,
      recipientAllowed:(assistant:string)=>assistant===row.assistant_id,administrator:()=>false,
      assertCurrent:(admin:boolean)=>{if(admin)throw Error('phone_preference_admin_scope');}};
    const tables=['mobile_context_sources','mobile_context_enrollments','mobile_context_policy_operations','mobile_context_policy_decisions','phone_health_preferences'];
    const sessions=tables.map(table=>sql.createSession({table}));
    owner.provisionPhone(row,access);
    parentPort!.postMessage({changes:sessions.map(s=>s.changeset()),journal:journal.importSnapshot()});
  }else if(job.kind==='answer'){
    owner.freezeAnswerHistory();
    const started=Date.now();
    const cutoff=sql.prepare("SELECT MIN(ts) AS ts FROM (SELECT julianday(expires_at) ts FROM mobile_context_records WHERE principal_id=? UNION ALL SELECT julianday(json_extract(value_json,'$.validity.expiresAt')) FROM mobile_context_policy_decisions) WHERE ts>julianday(?)").get(job.principal,new Date(started).toISOString());
    const expires=cutoff?.ts==null?Infinity:Math.floor((Number(cutoff.ts)-2440587.5)*86400000);
    const access={principalId:job.principal,endpointId:job.endpoint,current:()=>Date.now()<expires,recipientAllowed:(assistant:string)=>assistant===job.assistant};
    const text=readHealthAnswer(database,repository,access,job.assistant,job.question,started,job.timeZone);
    parentPort!.postMessage({text,expires});
  }else{
  journal.freezeImportSnapshots();
  if(job.input?.operation==='ingest')owner.enableHistoricalProofReuse(journal);
  const tables = ['mobile_context_policy_records','mobile_context_records','mobile_context_deliveries'];
  const sessions = tables.map(table => sql.createSession({table}));
  const started = Date.now();
  const expirations = sql.prepare(`SELECT json_extract(value_json,'$.validity.expiresAt') AS expires FROM mobile_context_policy_decisions
    UNION ALL SELECT expires_at FROM mobile_context_records WHERE expires_at IS NOT NULL`).all();
  const reply = mobileContextOperation(new MobileContextService(repository),job.input,()=>({
    principalId:job.principal,endpointId:job.endpoint,current:()=>true,recipientAllowed:()=>false
  }));
  if (reply.status===200 && (reply.body as {result?:Array<{outcome:string}>}).result?.some(r=>r.outcome==='retryable')) throw Error('health_import_incomplete');
  // Preserve phone custody for a reviewed missing record while settling the rest of its batch.
  if(reply.status===200&&sql.prepare("SELECT 1 FROM sqlite_schema WHERE name='mobile_context_reviewed_missing_import' AND type='table'").get()){
    const receipts=(reply.body as {result:Array<{eventId:string|null;outcome:string;code:string}>}).result;
    for(const [i,receipt] of receipts.entries()){
      if(receipt.outcome!=='rejected'||receipt.code!=='scope'||!receipt.eventId)continue;
      const change=job.input.payload.changes[i];
      if(change.eventId!==receipt.eventId)continue;
      const source=change.source;
      const key=createHash('sha256').update(JSON.stringify([job.principal,source.collector,source.namespace,source.upstreamId])).digest('hex');
      if(sql.prepare('SELECT 1 FROM mobile_context_reviewed_missing_import WHERE principal_id=? AND source_key=?').get(job.principal,key)){
        receipt.outcome='retryable';receipt.code='unavailable';
      }
    }
  }
  const newExpiry = sql.prepare('SELECT expires_at AS expires FROM mobile_context_records WHERE expires_at IS NOT NULL').all();
  let deadline = Infinity;
  for(const row of [...expirations,...newExpiry]){
    const t=Date.parse(String(row.expires));
    if(t>=started) deadline=Math.min(deadline,t);
  }
  const next=journal.importSnapshot();
  const select=sql.prepare('SELECT * FROM mobile_context_policy_records WHERE principal_id=? AND source_key=?');
  const markers=addedPins(job.journal,next).map(pin=>{
    const rows=select.all(pin.principalId,pin.sourceKey);
    if(rows.length!==1)throw Error('health_marker_ambiguous');
    return rows[0] as Marker;
  });
  parentPort!.postMessage({reply,changes:sessions.map(session=>session.changeset()),journal:next,markers,deadline});
  }
} finally {
  database.close();
}
