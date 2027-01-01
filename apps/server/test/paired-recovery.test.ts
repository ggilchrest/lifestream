import {test} from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {copyFile,readFile,symlink,writeFile,access} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {snapshotCandidate,restoreCandidate} from '../src/admin/candidate-snapshot.ts';
import {recoveryFixture} from './fixtures/paired-owner.ts';

for(const plan of ['ordinary','delivery','combined','indexed'] as const)test('older '+plan+' pair restores with current safety and a single reminder result', {timeout:55000},async t=>{
 const f=await recoveryFixture(plan);t.after(()=>f.close());
 const restorePlan=plan==='indexed'?{restorePlan:'conversation-delivery-objects/2' as const}:plan==='combined'?{restorePlan:'message-reactions-combined/1' as const}:plan==='delivery'?{restorePlan:'conversation-delivery-objects/1' as const}:{};
 const snapshot=join(f.root,'snapshot'),destination=join(f.root,'restored'),safety=join(f.root,'independent');
 const selection={paired:true,...restorePlan};
 const delivery=plan==='delivery'||plan==='indexed';
 if(delivery){
  assert.equal((await f.activity()).authorizedControllers,1);
  const mismatch=join(f.root,'wrong-version');
  const wrong=plan==='indexed'?'conversation-delivery-objects/1':'conversation-delivery-objects/2';
  await assert.rejects(snapshotCandidate({paired:true,restorePlan:wrong,candidate:f.candidate,packages:f.packages,destination:mismatch}),/inventory/);
  await assert.rejects(access(mismatch));
 }
 const manifest=await snapshotCandidate({candidate:f.candidate,packages:f.packages,destination:snapshot,...selection});
 assert.ok(manifest.files.some(x=>x.path==='paired-state.json'));
 const original=join(snapshot,'data.sqlite');
 assert.equal((await readFile(original)).includes(Buffer.from(f.deviceToken)),false);
 assert.equal(f.db.connection.prepare('SELECT token FROM reminder_devices').get().token,f.deviceToken);
 await f.advance();
 const {exportRecoverySafety}=await import('../src/admin/candidate-snapshot.ts');
 await exportRecoverySafety({candidate:f.candidate,destination:safety});
 const recovery={snapshot,destination,currentSafety:join(safety,'safety'),currentOperations:join(safety,'current-operations.json'),...selection};
 await assert.rejects(restoreCandidate({...recovery,currentOperations:join(f.root,'missing')}));await assert.rejects(access(destination));
 await assert.rejects(restoreCandidate({...recovery,paired:false}));await assert.rejects(access(destination));
 if(plan!=='ordinary'){
  const {restorePlan:omitted,...missing}=recovery;
  await assert.rejects(restoreCandidate(missing));
 }
 if(delivery){
  const wrongPlan=plan==='indexed'?'conversation-delivery-objects/1':'conversation-delivery-objects/2';
  await assert.rejects(restoreCandidate({...recovery,restorePlan:wrongPlan}));
  await assert.rejects(access(destination));
 }
 const receipt=await restoreCandidate(recovery);
 assert.equal(receipt.authority,'quarantined');assert.equal(receipt.operations?.reminders.completed,1);
 assert.equal(receipt.operations?.automaticResend,false);
 assert.equal(receipt.operations?.pendingObjects,delivery?1:0);
 await f.stop();
 const result=await f.verify(destination);
 assert.equal(result.deliveries,0);
 await assert.rejects(restoreCandidate(recovery),/EEXIST/);
});
test('damaged current policy or independent operations cannot promote an old snapshot',async t=>{
 const f=await recoveryFixture();t.after(()=>f.close());
 const snapshot=join(f.root,'snapshot'),safety=join(f.root,'safety-export');
 await snapshotCandidate({candidate:f.candidate,packages:f.packages,destination:snapshot,paired:true});
 await f.advance();
 const {exportRecoverySafety}=await import('../src/admin/candidate-snapshot.ts');
 await exportRecoverySafety({candidate:f.candidate,destination:safety});
 const currentSafety=join(safety,'safety'),currentOperations=join(safety,'current-operations.json'),destination=join(f.root,'invalid');
 const recover=()=>restoreCandidate({snapshot,currentSafety,currentOperations,destination,paired:true});
 const original=await readFile(currentOperations);await writeFile(currentOperations,'{}');
 await assert.rejects(recover());await assert.rejects(access(destination));
 await writeFile(currentOperations,original);
 await writeFile(join(currentSafety,'conversation-retention-policy','head.json'),'{}');
 await assert.rejects(recover());await assert.rejects(access(destination));
 await symlink(join(f.root,'does-not-exist'),join(f.candidate,'migrated-primary.json'));
 await assert.rejects(exportRecoverySafety({candidate:f.candidate,destination:join(f.root,'moved')}),/migrated/);
 await assert.rejects(snapshotCandidate({candidate:f.candidate,packages:f.packages,destination:join(f.root,'again'),paired:true}),/migrated/);
});
test('unresolved reminders stay reviewable with their original identity and without delivery authority',async t=>{
 const f=await recoveryFixture();t.after(()=>f.close());
 const snapshot=join(f.root,'snapshot'),safety=join(f.root,'safety-export'),destination=join(f.root,'restored');
 await snapshotCandidate({candidate:f.candidate,packages:f.packages,destination:snapshot,paired:true});
 const {exportRecoverySafety}=await import('../src/admin/candidate-snapshot.ts');
 await exportRecoverySafety({candidate:f.candidate,destination:safety});
 const receipt=await restoreCandidate({snapshot,currentSafety:join(safety,'safety'),currentOperations:join(safety,'current-operations.json'),destination,paired:true});
 assert.equal(receipt.operations?.reminders.held,1);
 const db=new DatabaseSync(join(destination,'data.sqlite'),{readOnly:true});
 try{
  assert.equal(db.prepare('SELECT delivery FROM personal_list_items WHERE id=?').get(f.reminder.id)?.delivery,'inactive');
  assert.equal(db.prepare('SELECT attempts FROM reminder_targets WHERE item=? AND revision=1').get(f.reminder.id)?.attempts,1);
  assert.equal(db.prepare('SELECT push_state FROM reminder_targets WHERE item=? AND revision=1').get(f.reminder.id)?.push_state,'unavailable');
 }finally{db.close();}
});

test('an older but internally valid operation record cannot prove the current policy after withdrawal',async t=>{
 const f=await recoveryFixture();t.after(()=>f.close());
 const {exportRecoverySafety,currentRecoveryDigest}=await import('../src/admin/candidate-snapshot.ts');
 const old=await exportRecoverySafety({candidate:f.candidate,destination:join(f.root,'safety-export')});
 assert.equal((await currentRecoveryDigest(f.candidate)).sha256,old.sha256);
 await f.toggle();
 assert.notEqual((await currentRecoveryDigest(f.candidate)).sha256,old.sha256);
});

test('independent safety detects unseen action attempts and later results before retiring an old owner', {timeout:55000},async t=>{
 const f=await recoveryFixture('delivery');t.after(()=>f.close());
 const {exportRecoverySafety,currentRecoveryDigest}=await import('../src/admin/candidate-snapshot.ts');
 const db=f.db.connection,candidate=f.candidate,packages=f.packages;
 const selection={paired:true,restorePlan:'conversation-delivery-objects/1' as const};
 const original=join(f.root,'before-acknowledgment');
 await snapshotCandidate({candidate,packages,destination:original,...selection});
 const boundary=JSON.parse(await readFile(join(original,'paired-state.json'),'utf8'));
 const {verifyPairedBoundary,dispatchDigest}=await import('../src/admin/paired-recovery.ts');
 assert.equal(boundary.dispatchVersion,2);
 // The archived database has no push token. The live primary must
 // still be refused, even when its selected action history is identical.
 assert.throws(()=>verifyPairedBoundary(db,boundary,boundary.snapshotId,boundary.safetySha256,selection.restorePlan));
 const detached=join(f.root,'boundary-readback.sqlite');
 await copyFile(join(original,'data.sqlite'),detached);
 const copy=new DatabaseSync(detached,{readOnly:true});
 t.after(()=>copy.close());
 const verify=(item:typeof boundary)=>verifyPairedBoundary(copy,item,boundary.snapshotId,boundary.safetySha256,selection.restorePlan);
 verify(boundary);
 const legacy={...boundary,dispatchSha256:dispatchDigest(copy,1)};
 delete legacy.dispatchVersion;
 verify(legacy);
 assert.throws(()=>verify({...legacy,dispatchVersion:1}),/paired owner/);
 assert.throws(()=>verify({...legacy,dispatchVersion:2}),/paired owner/);
 assert.throws(()=>verify({...boundary,dispatchVersion:undefined}),/paired owner/);
 const first=await currentRecoveryDigest(candidate);
 const acknowledged=db.prepare("UPDATE object_action_receipts SET revision=revision+1,state='completed' WHERE action_ref=?").run(f.actionRef);
 assert.equal(acknowledged.changes,1);
 const second=await currentRecoveryDigest(candidate);
 assert.notEqual(second.sha256,first.sha256,'a later result must invalidate the earlier safety export');
 const invocation=randomUUID(),requestId=randomUUID();
 db.prepare('INSERT INTO pwce_invocation_custody VALUES(?,?,?,?,?)').run(invocation,requestId,'2'.repeat(64),'{}','1'.repeat(64));
 const third=await currentRecoveryDigest(candidate);
 assert.notEqual(third.sha256,second.sha256);
 db.prepare('INSERT INTO pwce_invocation_observations VALUES(?,0,?,?,?)').run(invocation,'2'.repeat(64),'{}','3'.repeat(64));
 const safety=join(f.root,'independent');
 const final=await exportRecoverySafety({candidate,destination:safety});
 assert.notEqual(final.sha256,third.sha256);
 const currentOperations=join(safety,'current-operations.json'),serialized=await readFile(currentOperations,'utf8');
 for(const value of [requestId,invocation,f.actionRef])assert.ok(!serialized.includes(value));
 assert.equal(final.kind,'lifestream.delivery-currency.v2');
 const material={...selection,currentSafety:join(safety,'safety'),currentOperations};
 const destination=join(f.root,'rejected');
 await assert.rejects(restoreCandidate({...material,snapshot:original,destination}),/newer.*generation/i);
 await assert.rejects(access(destination));
 const latest=join(f.root,'current-generation');
 await snapshotCandidate({candidate,packages,destination:latest,...selection});
 const receipt=await restoreCandidate({...material,snapshot:latest,destination});
 assert.equal(receipt.operations?.actionHistory,'matched');
 const restored=new DatabaseSync(join(destination,'data.sqlite'),{readOnly:true});
 try{
  assert.equal(restored.prepare('SELECT state FROM object_action_receipts WHERE action_ref=?').get(f.actionRef)?.state,'completed');
  assert.equal(restored.prepare('SELECT idempotency_key FROM pwce_invocation_custody WHERE invocation_id=?').get(invocation)?.idempotency_key,requestId);
  assert.equal(restored.prepare('SELECT count(*) n FROM pwce_invocation_observations WHERE invocation_id=?').get(invocation)?.n,1);
 }finally{restored.close();}
});

test('chat effects bind the turn owner, operation and terminal outcome, separately from transport progress',async()=>{
 const {actionHistory}=await import('../src/admin/delivery-recovery.ts');
 const db=new DatabaseSync(':memory:');
 try{
  db.exec(`CREATE TABLE conversation_submissions(turn_id TEXT PRIMARY KEY,actor_id TEXT,effective_user_id TEXT,
   assistant_id TEXT,conversation_id TEXT,request_id TEXT,request_digest TEXT,authority_digest TEXT,attempt INTEGER);
   CREATE TABLE conversation_delivery_effects(turn_id TEXT,kind TEXT,operation_id TEXT,owner TEXT,state TEXT);
   INSERT INTO conversation_submissions VALUES('turn','actor','owner','assistant','chat','request','digest','proof',1)`);
  const initial=actionHistory(db);
  db.exec("INSERT INTO conversation_delivery_effects VALUES('turn','activity','operation','owner','pending')");
  const pending=actionHistory(db);
  assert.notEqual(pending,initial);
  db.exec("UPDATE conversation_delivery_effects SET state='unknown'");
  assert.equal(actionHistory(db),pending);
  db.exec("UPDATE conversation_delivery_effects SET state='committed'");
  const confirmed=actionHistory(db);assert.notEqual(confirmed,pending);
  for(const column of ['operation_id','owner','kind']){
   db.exec('BEGIN');db.exec('UPDATE conversation_delivery_effects SET '+column+"='different'");
   assert.notEqual(actionHistory(db),confirmed);db.exec('ROLLBACK');
  }
  for(const column of ['actor_id','effective_user_id','assistant_id','conversation_id','request_id','request_digest','authority_digest','attempt']){
   db.exec('BEGIN');db.exec('UPDATE conversation_submissions SET '+column+"='changed'");
   assert.notEqual(actionHistory(db),confirmed);db.exec('ROLLBACK');
  }
 }finally{db.close();}
});

test('an indexed backup refuses missing or substituted history indexes despite an intact migration ledger',async t=>{
 const f=await recoveryFixture('indexed');
 t.after(()=>f.close());
 const destination=join(f.root,'damaged-history');
 const options={paired:true,restorePlan:'conversation-delivery-objects/2' as const,
  candidate:f.candidate,packages:f.packages,destination};
 f.db.connection.exec('DROP INDEX experience_retained_summary');
 await assert.rejects(snapshotCandidate(options),/history index/);
 await assert.rejects(access(destination));
 f.db.connection.exec('CREATE INDEX experience_retained_summary ON experience_lineage(scope_key)');
 await assert.rejects(snapshotCandidate(options),/history index/);
 await assert.rejects(access(destination));
});
