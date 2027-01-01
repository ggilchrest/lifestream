import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtempSync,rmSync} from 'node:fs';
import {Database} from '../src/database.ts';
import {ExperienceRepository} from '../src/experience.ts';
import {defaultTopics} from '@lifestream/contracts/experience';
import {loadExperienceHistoryMigrations,loadMigrations,loadCoreMigrations,loadResearchMigrations,
 loadVisualAppearanceMigrations,loadObjectAssistanceMigrations,loadConversationDeliveryMigrations} from '../src/migrations/index.ts';
import {loadCalendarBasicMigrations,assertCalendarMigrationInventory} from '../src/mobile-calendar-migrations.ts';
import {loadHealthConsentMigrations,assertHealthConsentMigrationInventory} from '../src/mobile-health-migrations.ts';

const scope=()=>({assistantId:randomUUID(),principalId:randomUUID(),relationshipId:randomUUID()});
const policy={allowed:true,revision:1,dimensions:{}};
const config={enabled:true,frozen:false,retention:'sourceBound' as const,topicPolicies:defaultTopics};
const combined=loadObjectAssistanceMigrations(loadVisualAppearanceMigrations(
 loadConversationDeliveryMigrations(loadResearchMigrations(loadCalendarBasicMigrations(true,true,true)))));
const plans={core:loadCoreMigrations(),lists:loadMigrations(),health:loadHealthConsentMigrations(),
 calendar:loadCalendarBasicMigrations(true,true,true),combined};

for (const [name,plan] of Object.entries(plans)) {
 test('experience history upgrade keeps '+name+' records, requires explicit selection and rejects a stale reader',t=>{
  const directory=mkdtempSync(join(tmpdir(),'experience-index-'));
  const path=join(directory,'test.sqlite');
  const open=(migrations:typeof plan)=>new Database({path,migrations,strictMigrationInventory:true});
  let db=open(plan);
  t.after(()=>{db.close();rmSync(directory,{recursive:true,force:true});});
  const base=db.migrate(),owner=scope();
  assert.equal(base.some(r=>r.id===103),false);
  const state=new ExperienceRepository(db).configure(owner,0,config,policy);
  const history=()=>db.readAll('SELECT * FROM experience_lineage ORDER BY rowid');
  const before=history();
  const next=loadExperienceHistoryMigrations(plan);
  db.close();db=open(next);
  const after=db.migrate();
  assert.deepEqual(after.slice(0,-1),base);
  assert.equal(after.at(-1)?.id,103);
  assert.deepEqual(history(),before);
  assert.deepEqual(new ExperienceRepository(db).read(owner),state);
  assert.deepEqual(db.migrate(),after);
  assert.deepEqual(loadExperienceHistoryMigrations(next),next);
  const last=next.at(-1)!;
  assert.throws(()=>loadExperienceHistoryMigrations([...next,last]),/inventory/);
  assert.throws(()=>loadExperienceHistoryMigrations([...plan,{...last,sql:'SELECT 1'}]),/inventory/);
  assert.throws(()=>loadExperienceHistoryMigrations(plan.slice(1)),/predecessor/);
  if (name==='calendar'||name==='combined') {
   const extra=name==='combined';
   assert.doesNotThrow(()=>assertCalendarMigrationInventory(db,true,true,true,extra,false,false,false,extra,extra,extra,true));
   assert.throws(()=>assertCalendarMigrationInventory(db,true,true,true,extra,false,false,false,extra,extra,extra));
  }
  if (name==='health') {
   assert.doesNotThrow(()=>assertHealthConsentMigrationInventory(db,false,false,false,false,true));
   assert.throws(()=>assertHealthConsentMigrationInventory(db));
  }
  const changed=new ExperienceRepository(db).configure(owner,state.revision,{...config,frozen:true},policy);
  db.close();db=open(plan);
  assert.throws(()=>db.migrate(),/inventory mismatch/);
  db.close();db=open(next);
  assert.deepEqual(db.migrate(),after);
  assert.deepEqual(new ExperienceRepository(db).read(owner),changed);
  assert.equal(history().length,2);
  db.connection.prepare("UPDATE schema_migrations SET digest='changed' WHERE id=103").run();
  assert.throws(()=>db.migrate(),/digest mismatch/);
 });
}

for(const indexed of [false,true])test('withdrawal checks summaries outside the visible page, indexed='+indexed,t=>{
 const base=loadMigrations(),plan=indexed?loadExperienceHistoryMigrations(base):base;
 const db=new Database({path:':memory:',migrations:plan,strictMigrationInventory:true});
 t.after(()=>db.close());db.migrate();
 const user=scope(),other=scope();
 const repo=new ExperienceRepository(db,()=>1000);
 repo.configure(user,0,config,policy);
 const first=repo.lineage(user)[0]!;
 const row=db.readGet('SELECT scope_key FROM experience_lineage WHERE id=?',first.id)!;
 const archived={...first,operation:'reflection',jobId:randomUUID(),sourceRefs:['case-sensitive'],summary:'earlier retained detail'};
 db.connection.prepare('UPDATE experience_lineage SET payload_json=? WHERE id=?').run(JSON.stringify(archived),first.id);
 repo.configure(other,0,config,policy);
 const otherBefore=repo.lineage(other);
 for(let i=1;i<=140;i++)repo.configure(user,i,config,policy);
 const latest=repo.lineage(user);
 assert.equal(latest.length,128);
 assert.equal(latest[0]!.revision,141);
 assert.ok(latest.every(r=>r.id!==first.id));
 const saved=()=>JSON.parse(String(db.readGet('SELECT payload_json FROM experience_lineage WHERE scope_key=? AND id=?',row.scope_key!,first.id)!.payload_json));
 const original={id:'case-sensitive',revision:1,digest:'a'.repeat(64),family:'turn:example',content:'sample',occurredAt:new Date(1000).toISOString()};
 repo.reconcile(user,[original],policy);
 assert.equal(saved().summary,archived.summary);
 repo.reconcile(user,[{...original,id:'CASE-SENSITIVE'}],policy);
 assert.equal(saved().summary,'');
 // A source omission clears its text. It does not imply that the user
 // revoked all processing or that another contribution was undone.
 assert.deepEqual(saved(),{...archived,summary:''});
 assert.deepEqual(repo.lineage(other),otherBefore);
 assert.equal(repo.lineage(user)[0]!.operation,'invalidate');
 const after=repo.read(user);
 repo.reconcile(user,[],policy);
 assert.deepEqual(repo.read(user),after,'a cleared summary cannot trigger repeated invalidation');
 repo.reconcile(user,[],{...policy,allowed:false,revision:2});
 assert.equal(saved().reversed,true,'withdrawal of all processing also marks the reflection reversed');
 assert.equal(repo.read(user).configuration.enabled,false);
 if(indexed){
  const plans=db.connection.prepare("EXPLAIN QUERY PLAN SELECT payload_json FROM experience_lineage WHERE scope_key=? AND json_extract(payload_json,'$.summary') <> ''").all(row.scope_key!);
  assert.ok(plans.some(r=>String(r.detail).includes('experience_retained_summary')));
  const recent=db.connection.prepare('EXPLAIN QUERY PLAN SELECT payload_json FROM experience_lineage WHERE scope_key=? ORDER BY at_ms DESC,rowid DESC LIMIT 128').all(row.scope_key!);
  assert.ok(recent.some(r=>String(r.detail).includes('experience_recent_history')));
  assert.ok(recent.every(r=>!String(r.detail).includes('TEMP B-TREE')));
 }
});
